"""FastAPI backend: keeps API keys server-side, streams chat, stores profile.json,
extracts memories. Works with an Anthropic key OR a Google Gemini key."""
import json
import os
import re
import time
from pathlib import Path
from typing import List

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

try:
    from anthropic import AsyncAnthropic
except ImportError:  # only needed when using an Anthropic key
    AsyncAnthropic = None

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
load_dotenv(Path(__file__).parent / ".env")

DEFAULT_MODEL = os.getenv("DEFAULT_MODEL", "claude-sonnet-5-5")
FAST_MODEL = os.getenv("FAST_MODEL", "claude-haiku-5-5")
ALLOWED_MODELS = {DEFAULT_MODEL, FAST_MODEL, "claude-sonnet-5-5", "claude-haiku-5-5"}
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
GEMINI_FAST_MODEL = os.getenv("GEMINI_FAST_MODEL", "gemini-2.5-flash-lite")
PROFILE_PATH = Path(__file__).parent / "profile.json"


def real(key: str) -> str:
    return "" if (not key or "your-api-key" in key or "PASTE" in key) else key.strip()


ANTHROPIC_KEY = real(os.getenv("ANTHROPIC_API_KEY", ""))
GEMINI_KEY = real(os.getenv("GEMINI_API_KEY", "AQ.Ab8RN6Khm-9Pl1YCfQWbEHH_1R2aM6PrNfc1S-d9-WNCP0R7Ww"))
client = AsyncAnthropic(api_key=ANTHROPIC_KEY) if ANTHROPIC_KEY and AsyncAnthropic else None
PROVIDER = "anthropic" if client else ("gemini" if GEMINI_KEY else "none")

app = FastAPI(title="Personal Chatbot API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # personal/local use; tighten if you deploy publicly
    allow_methods=["*"],
    allow_headers=["*"],
)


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


def read_profile() -> Profile:
    if PROFILE_PATH.exists():
        try:
            return Profile(**json.loads(PROFILE_PATH.read_text(encoding="utf-8")))
        except Exception:
            pass
    return Profile()


def write_profile(p: Profile) -> None:
    PROFILE_PATH.write_text(p.model_dump_json(indent=2), encoding="utf-8")


def build_system(p: Profile) -> str:
    parts = ["You are a personal AI assistant. Tailor every reply to the person below."]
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


MEMORY_SYSTEM = (
    "Extract ONE durable user preference, rule, or fact worth remembering from the text. "
    "Write it as a short imperative or statement (max 20 words), e.g. "
    "'Always show TypeScript examples' or 'Never suggest paid tools'. "
    'Respond with ONLY JSON: {"memory": "..."} or {"memory": ""} if nothing is worth saving.'
)


def need_provider():
    if PROVIDER == "none":
        raise HTTPException(
            503,
            "No API key found. Put ANTHROPIC_API_KEY or GEMINI_API_KEY in .env, restart the backend, "
            "or switch on Demo mode.",
        )


# ---------- Gemini (REST, no extra SDK needed) ----------
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:{method}"


def gemini_model(requested: str) -> str:
    return GEMINI_FAST_MODEL if "haiku" in requested else GEMINI_MODEL


def gemini_contents(messages):
    return [
        {"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
        for m in messages
    ]


async def gemini_stream(requested: str, messages, system: str):
    body = {"systemInstruction": {"parts": [{"text": system}]}, "contents": gemini_contents(messages)}
    url = GEMINI_URL.format(model=gemini_model(requested), method="streamGenerateContent") + "?alt=sse"
    try:
        async with httpx.AsyncClient(timeout=120) as http:
            async with http.stream("POST", url, json=body, headers={"x-goog-api-key": GEMINI_KEY}) as r:
                if r.status_code != 200:
                    detail = (await r.aread()).decode("utf-8", "ignore")[:400]
                    yield f"⚠️ **Gemini error {r.status_code}:** {detail}"
                    return
                async for line in r.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    try:
                        data = json.loads(line[5:].strip())
                    except json.JSONDecodeError:
                        continue
                    for cand in data.get("candidates", []):
                        for part in cand.get("content", {}).get("parts", []):
                            if part.get("text"):
                                yield part["text"]
    except Exception as e:
        yield f"\n\n⚠️ **Error:** {e}"


async def gemini_memory(text: str) -> str:
    body = {
        "systemInstruction": {"parts": [{"text": MEMORY_SYSTEM}]},
        "contents": [{"role": "user", "parts": [{"text": text[:6000]}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    url = GEMINI_URL.format(model=GEMINI_FAST_MODEL, method="generateContent")
    async with httpx.AsyncClient(timeout=60) as http:
        r = await http.post(url, json=body, headers={"x-goog-api-key": GEMINI_KEY})
    if r.status_code != 200:
        raise HTTPException(502, f"Gemini error {r.status_code}: {r.text[:300]}")
    parts = r.json().get("candidates", [{}])[0].get("content", {}).get("parts", [])
    return "".join(p.get("text", "") for p in parts)


# ---------- Routes ----------
@app.get("/api/health")
def health():
    return {"ok": True, "has_key": PROVIDER != "none", "provider": PROVIDER}


@app.get("/api/profile")
def get_profile():
    return read_profile()


@app.put("/api/profile")
def put_profile(p: Profile):
    write_profile(p)
    return p


@app.post("/api/chat")
async def chat(req: ChatReq):
    need_provider()
    profile = req.profile or read_profile()
    messages = [{"role": m.role, "content": m.content} for m in req.messages if m.content.strip()]
    if not messages:
        raise HTTPException(400, "No messages")
    system = build_system(profile)

    if PROVIDER == "gemini":
        return StreamingResponse(
            gemini_stream(req.model, messages, system), media_type="text/plain; charset=utf-8"
        )

    if req.model not in ALLOWED_MODELS:
        raise HTTPException(400, f"Unsupported model: {req.model}")

    async def gen():
        try:
            # No temperature / top_p / top_k (rejected on API version 2026-10-21)
            async with client.messages.stream(
                model=req.model, max_tokens=4096, system=system, messages=messages
            ) as stream:
                async for text in stream.text_stream:
                    yield text
        except Exception as e:
            yield f"\n\n⚠️ **API error:** {e}"

    return StreamingResponse(gen(), media_type="text/plain; charset=utf-8")


@app.post("/api/memory")
async def save_memory(req: MemoryReq):
    need_provider()
    if PROVIDER == "gemini":
        raw = await gemini_memory(req.text)
    else:
        resp = await client.messages.create(
            model=FAST_MODEL,
            max_tokens=200,
            system=MEMORY_SYSTEM,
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
        profile.updatedAt = int(time.time() * 1000)
        write_profile(profile)
    return {"memory": memory, "profile": profile}


# ---------- Serve the built frontend (must stay last) ----------
DIST = ROOT / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="web")
