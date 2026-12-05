"""FastAPI backend: keeps the Anthropic API key server-side, streams chat,
stores profile.json, and extracts memories with Claude Haiku."""
import json
import os
import re
from pathlib import Path
from typing import List

from anthropic import AsyncAnthropic
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
load_dotenv(Path(__file__).parent / ".env")

DEFAULT_MODEL = os.getenv("DEFAULT_MODEL", "claude-sonnet-5-5")
FAST_MODEL = os.getenv("FAST_MODEL", "claude-haiku-5-5")
ALLOWED_MODELS = {DEFAULT_MODEL, FAST_MODEL, "claude-sonnet-5-5", "claude-haiku-5-5"}
PROFILE_PATH = Path(__file__).parent / "profile.json"

API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
client = AsyncAnthropic(api_key=API_KEY) if API_KEY and "your-api-key" not in API_KEY else None

app = FastAPI(title="Personal Chatbot API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # personal/local use; tighten if you deploy publicly
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- Models ----------
class Chip(BaseModel):
    label: str = ""
    prompt: str = ""


class Profile(BaseModel):
    name: str = ""
    role: str = ""
    tone: str = "Concise & Direct"
    rules: str = ""
    goals: str = ""
    chips: List[Chip] = Field(default_factory=list)
    updatedAt: int = 0


class Msg(BaseModel):
    role: str
    content: str


class ChatReq(BaseModel):
    model: str = DEFAULT_MODEL
    messages: List[Msg]
    profile: Profile | None = None


class MemoryReq(BaseModel):
    text: str


# ---------- Profile storage ----------
def read_profile() -> Profile:
    if PROFILE_PATH.exists():
        try:
            return Profile(**json.loads(PROFILE_PATH.read_text(encoding="utf-8")))
        except Exception:
            pass
    return Profile()


def write_profile(p: Profile) -> None:
    PROFILE_PATH.write_text(p.model_dump_json(indent=2), encoding="utf-8")


# ---------- Dynamic system prompt ----------
def build_system(p: Profile) -> str:
    parts = ["You are a personal AI assistant. Tailor every reply to the person described below."]
    if p.name:
        parts.append(f"Their name is {p.name}.")
    if p.role:
        parts.append(f"Role / background: {p.role}")
    if p.tone:
        parts.append(f"Preferred tone and style: {p.tone}.")
    if p.rules.strip():
        parts.append(
            "STRICT RULES AND EXCLUSIONS (always follow; never suggest anything that violates them):\n"
            + p.rules.strip()
        )
    if p.goals.strip():
        parts.append("Current goals and daily routines (use for relevance):\n" + p.goals.strip())
    parts.append("Use Markdown. Put code in fenced blocks with a language tag.")
    return "\n\n".join(parts)


def check_model(model: str) -> str:
    if model not in ALLOWED_MODELS:
        raise HTTPException(400, f"Unsupported model: {model}")
    return model


def need_client() -> AsyncAnthropic:
    if client is None:
        raise HTTPException(
            503, "ANTHROPIC_API_KEY is not set. Add it to .env or switch on Demo mode."
        )
    return client


# ---------- Routes ----------
@app.get("/api/health")
def health():
    return {"ok": True, "has_key": client is not None}


@app.get("/api/profile")
def get_profile():
    return read_profile()


@app.put("/api/profile")
def put_profile(p: Profile):
    write_profile(p)
    return p


@app.post("/api/chat")
async def chat(req: ChatReq):
    c = need_client()
    model = check_model(req.model)
    profile = req.profile or read_profile()
    messages = [{"role": m.role, "content": m.content} for m in req.messages if m.content.strip()]
    if not messages:
        raise HTTPException(400, "No messages")

    async def gen():
        try:
            # NOTE: no temperature / top_p / top_k (rejected on API version 2026-10-21)
            async with c.messages.stream(
                model=model,
                max_tokens=4096,
                system=build_system(profile),
                messages=messages,
            ) as stream:
                async for text in stream.text_stream:
                    yield text
        except Exception as e:  # surface errors in the chat bubble
            yield f"\n\n⚠️ **API error:** {e}"

    return StreamingResponse(gen(), media_type="text/plain; charset=utf-8")


@app.post("/api/memory")
async def save_memory(req: MemoryReq):
    c = need_client()
    resp = await c.messages.create(
        model=FAST_MODEL,
        max_tokens=200,
        system=(
            "Extract ONE durable user preference, rule, or fact worth remembering from the text. "
            "Write it as a short imperative or statement (max 20 words), e.g. "
            "'Always show TypeScript examples' or 'Never suggest paid tools'. "
            'Respond with ONLY JSON: {"memory": "..."} or {"memory": ""} if nothing is worth saving.'
        ),
        messages=[{"role": "user", "content": req.text[:6000]}],
    )
    raw = "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")
    match = re.search(r"\{.*\}", raw, re.S)
    memory = ""
    if match:
        try:
            memory = str(json.loads(match.group(0)).get("memory", "")).strip()
        except json.JSONDecodeError:
            pass
    profile = read_profile()
    if memory and memory.lower() not in profile.rules.lower():
        profile.rules = (profile.rules.rstrip() + f"\n- {memory}").strip()
        profile.updatedAt = int(__import__("time").time() * 1000)
        write_profile(profile)
    return {"memory": memory, "profile": profile}


# ---------- Serve the built frontend (one process serves everything) ----------
from fastapi.staticfiles import StaticFiles  # noqa: E402

DIST = ROOT / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="web")
