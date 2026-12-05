import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import "highlight.js/styles/github-dark.css";
import {
  Menu, Plus, Trash2, Pencil, Send, Square, Sun, Moon, User, X,
  BookmarkPlus, Copy, Check, Sparkles, MessageSquare, Save,
} from "lucide-react";

/* ---------------- constants & helpers ---------------- */
// Empty in browser dev (Vite proxy). For the APK, set VITE_API_BASE=http://YOUR_PC_IP:8000
const getApi = () => localStorage.getItem("apiBase") || import.meta.env.VITE_API_BASE || "";
const MODELS = [
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5 (fast)" },
];
const TONES = ["Concise & Direct", "Step-by-Step Tutor", "Thought Partner", "Friendly & Casual"];
const DEFAULT_PROFILE = {
  name: "",
  role: "",
  tone: "Concise & Direct",
  rules: "",
  goals: "",
  chips: [
    { label: "Plan my day", prompt: "Help me plan my day based on my goals and routines." },
    { label: "Explain simply", prompt: "Explain this simply: " },
    { label: "Brainstorm", prompt: "Brainstorm 5 ideas for: " },
  ],
  updatedAt: 0,
};

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const load = (k, fallback) => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
};
const store = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ }
};
const newChat = () => ({ id: uid(), title: "New chat", messages: [], createdAt: Date.now() });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pushProfile(p) {
  try {
    await fetch(`${getApi()}/api/profile`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p),
    });
  } catch { /* backend offline: localStorage still has it */ }
}

function mockReply(text, profile) {
  const who = profile.name ? `, ${profile.name}` : "";
  return `Hi${who}! This is **Demo mode** — no API key needed.\n\nYou said: *"${text.slice(0, 80)}"*\n\nTone: **${profile.tone}**. Here's a sample with a code block and a list:\n\n\`\`\`python\ndef greet(name: str) -> str:\n    return f"Hello, {name}!"\n\nprint(greet("${profile.name || "world"}"))\n\`\`\`\n\n- Markdown renders live\n- Code is syntax-highlighted\n- Add your key to \`.env\` and turn Demo off for real replies`;
}

/* ---------------- small components ---------------- */
function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      title="Copy"
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1200); } catch { /* ignore */ }
      }}
      className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
    >
      {done ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

function Message({ m, streaming, onSaveMemory }) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] md:max-w-[70%] rounded-2xl rounded-br-md bg-indigo-600 text-white px-4 py-2.5 text-[15px] whitespace-pre-wrap break-words">
          {m.content}
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <div className="shrink-0 h-8 w-8 rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-white grid place-items-center">
        <Sparkles size={16} />
      </div>
      <div className="min-w-0 flex-1">
        {m.content ? (
          <div className="md">
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
              {m.content}
            </ReactMarkdown>
          </div>
        ) : (
          <div className="dots flex gap-1 py-2 text-slate-400"><span>●</span><span>●</span><span>●</span></div>
        )}
        {!streaming && m.content && (
          <div className="mt-1 flex items-center gap-1">
            <CopyButton text={m.content} />
            <button
              title="Save to Memory"
              onClick={() => onSaveMemory(m)}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <BookmarkPlus size={15} /> Save to Memory
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500";

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      {hint && <span className="block text-xs text-slate-500 mb-1">{hint}</span>}
      <div className="mt-1">{children}</div>
    </label>
  );
}

function ProfileDrawer({ open, profile, onSave, onClose }) {
  const [d, setD] = useState(profile);
  useEffect(() => { if (open) setD(profile); }, [open, profile]);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const setChip = (i, k, v) =>
    setD((x) => ({ ...x, chips: x.chips.map((c, j) => (j === i ? { ...c, [k]: v } : c)) }));

  return (
    <>
      <div
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-black/50 transition-opacity ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />
      <aside
        className={`fixed right-0 top-0 z-50 h-full w-full max-w-md bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col transition-transform duration-300 ${open ? "translate-x-0" : "translate-x-full"}`}
      >
        <div className="safe-top flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-semibold flex items-center gap-2"><User size={18} /> My Profile & Memory</h2>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <Field label="Name">
            <input className={inputCls} value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="Alex" />
          </Field>
          <Field label="Role / Background">
            <textarea rows={2} className={inputCls} value={d.role} onChange={(e) => set("role", e.target.value)} placeholder="Product designer, 5 yrs experience, learning Python" />
          </Field>
          <Field label="Tone / Style">
            <select className={inputCls} value={TONES.includes(d.tone) ? d.tone : "custom"} onChange={(e) => e.target.value !== "custom" && set("tone", e.target.value)}>
              {TONES.map((t) => <option key={t}>{t}</option>)}
              {!TONES.includes(d.tone) && <option value="custom">{d.tone}</option>}
            </select>
            <input className={`${inputCls} mt-2`} value={d.tone} onChange={(e) => set("tone", e.target.value)} placeholder="…or type your own style" />
          </Field>
          <Field label="Strict Rules & Exclusions" hint="Things to always follow or never suggest. “Save to Memory” appends here.">
            <textarea rows={6} className={`${inputCls} font-mono`} value={d.rules} onChange={(e) => set("rules", e.target.value)} placeholder={"- Never suggest paid tools\n- Always include a TL;DR"} />
          </Field>
          <Field label="Current Goals & Daily Routines">
            <textarea rows={4} className={inputCls} value={d.goals} onChange={(e) => set("goals", e.target.value)} placeholder="Ship side project by March; gym at 7am; deep work 9–12" />
          </Field>

          <Field label="Backend URL (APK only)" hint="Leave empty in the browser. In the APK use http://127.0.0.1:8000 (same phone) or http://PHONE_IP:8000. Restart app after changing.">
            <input className={inputCls} defaultValue={localStorage.getItem("apiBase") || ""} onChange={(e) => localStorage.setItem("apiBase", e.target.value.trim().replace(/\/$/, ""))} placeholder="http://127.0.0.1:8000" />
          </Field>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium">Quick-reply chips</span>
              <button
                onClick={() => setD((x) => ({ ...x, chips: [...x.chips, { label: "", prompt: "" }] }))}
                className="text-xs flex items-center gap-1 text-indigo-600 hover:underline"
              ><Plus size={14} /> Add</button>
            </div>
            <div className="space-y-2">
              {d.chips.map((c, i) => (
                <div key={i} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 space-y-2">
                  <div className="flex gap-2">
                    <input className={inputCls} value={c.label} onChange={(e) => setChip(i, "label", e.target.value)} placeholder="Chip label" />
                    <button onClick={() => setD((x) => ({ ...x, chips: x.chips.filter((_, j) => j !== i) }))} className="p-2 text-slate-400 hover:text-red-500"><Trash2 size={16} /></button>
                  </div>
                  <input className={inputCls} value={c.prompt} onChange={(e) => setChip(i, "prompt", e.target.value)} placeholder="Prompt text inserted when tapped" />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 safe-bottom">
          <button
            onClick={() => { onSave({ ...d, chips: d.chips.filter((c) => c.label.trim()), updatedAt: Date.now() }); onClose(); }}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white py-2.5 font-medium"
          ><Save size={16} /> Save profile</button>
        </div>
      </aside>
    </>
  );
}

/* ---------------- main app ---------------- */
export default function App() {
  const [profile, setProfile] = useState(() => ({ ...DEFAULT_PROFILE, ...load("profile", {}) }));
  const [chats, setChats] = useState(() => {
    const saved = load("chats", []);
    return saved.length ? saved : [newChat()];
  });
  const [activeId, setActiveId] = useState(() => load("activeId", null));
  const [model, setModel] = useState(() => load("model", MODELS[0].id));
  const [demo, setDemo] = useState(() => load("demo", true));
  const [dark, setDark] = useState(() => load("dark", window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false));
  const [sidebar, setSidebar] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [toast, setToast] = useState("");
  const abortRef = useRef(null);
  const bottomRef = useRef(null);
  const taRef = useRef(null);

  const active = useMemo(
    () => chats.find((c) => c.id === activeId) || chats[0],
    [chats, activeId]
  );

  /* persistence */
  useEffect(() => store("profile", profile), [profile]);
  useEffect(() => store("chats", chats), [chats]);
  useEffect(() => store("activeId", active?.id), [active?.id]);
  useEffect(() => store("model", model), [model]);
  useEffect(() => store("demo", demo), [demo]);
  useEffect(() => {
    store("dark", dark);
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [active?.messages]);

  /* sync profile with backend profile.json on load (newest wins) */
  useEffect(() => {
    fetch(`${getApi()}/api/profile`)
      .then((r) => r.json())
      .then((remote) => {
        if ((remote.updatedAt || 0) > (profile.updatedAt || 0)) setProfile({ ...DEFAULT_PROFILE, ...remote });
        else if (profile.updatedAt) pushProfile(profile);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showToast = (t) => { setToast(t); setTimeout(() => setToast(""), 2800); };
  const updateChat = (id, fn) => setChats((cs) => cs.map((c) => (c.id === id ? fn(c) : c)));

  const saveProfile = (p) => { setProfile(p); pushProfile(p); showToast("Profile saved"); };

  /* chat management */
  const createChat = () => {
    const c = newChat();
    setChats((cs) => [c, ...cs]);
    setActiveId(c.id);
    setSidebar(false);
  };
  const deleteChat = (id) => {
    if (!window.confirm("Delete this conversation?")) return;
    setChats((cs) => {
      const rest = cs.filter((c) => c.id !== id);
      const next = rest.length ? rest : [newChat()];
      if (id === active.id) setActiveId(next[0].id);
      return next;
    });
  };
  const renameChat = (c) => {
    const t = window.prompt("Rename conversation", c.title);
    if (t && t.trim()) updateChat(c.id, (x) => ({ ...x, title: t.trim() }));
  };

  /* sending */
  const send = async (raw) => {
    const text = (raw ?? input).trim();
    if (!text || streaming) return;
    const chatId = active.id;
    const userMsg = { id: uid(), role: "user", content: text };
    const botMsg = { id: uid(), role: "assistant", content: "" };
    const history = [...active.messages, userMsg].map(({ role, content }) => ({ role, content }));

    updateChat(chatId, (c) => ({
      ...c,
      title: c.messages.length === 0 ? text.slice(0, 40) : c.title,
      messages: [...c.messages, userMsg, botMsg],
    }));
    setInput("");
    if (taRef.current) taRef.current.style.height = "auto";
    setStreaming(true);

    const append = (chunk) =>
      updateChat(chatId, (c) => ({
        ...c,
        messages: c.messages.map((m) => (m.id === botMsg.id ? { ...m, content: m.content + chunk } : m)),
      }));

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      if (demo) {
        for (const word of mockReply(text, profile).split(/(\s+)/)) {
          if (ctrl.signal.aborted) break;
          append(word);
          await sleep(18);
        }
      } else {
        const res = await fetch(`${getApi()}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages: history, profile }),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          let detail = res.statusText;
          try { detail = (await res.json()).detail || detail; } catch { /* not json */ }
          throw new Error(detail);
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          append(dec.decode(value, { stream: true }));
        }
      }
    } catch (e) {
      if (e.name !== "AbortError") append(`⚠️ **${e.message}**\n\nIs the backend running on port 8000? Try Demo mode to test the UI.`);
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  /* Save to Memory */
  const saveMemory = async (m) => {
    showToast("Extracting memory…");
    try {
      if (demo) {
        await sleep(500);
        const mem = "Prefers concise answers with examples (demo)";
        const p = { ...profile, rules: (profile.rules.trim() + `\n- ${mem}`).trim(), updatedAt: Date.now() };
        setProfile(p); pushProfile(p);
        return showToast(`Saved: ${mem}`);
      }
      const res = await fetch(`${getApi()}/api/memory`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: m.content }),
      });
      if (!res.ok) throw new Error((await res.json()).detail || res.statusText);
      const data = await res.json();
      if (!data.memory) return showToast("Nothing worth saving found");
      setProfile({ ...DEFAULT_PROFILE, ...data.profile });
      showToast(`Saved: ${data.memory}`);
    } catch (e) {
      showToast(`Couldn't save: ${e.message}`);
    }
  };

  const onKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey && window.innerWidth >= 768) {
      e.preventDefault();
      send();
    }
  };

  const useChip = (c) => {
    setInput(c.prompt);
    taRef.current?.focus();
    if (c.prompt.trim().endsWith("?") || c.prompt.trim().endsWith(".")) send(c.prompt);
  };

  return (
    <div className="h-[100dvh] flex overflow-hidden">
      {/* sidebar */}
      <div
        onClick={() => setSidebar(false)}
        className={`fixed inset-0 z-30 bg-black/50 md:hidden ${sidebar ? "" : "hidden"}`}
      />
      <aside
        className={`fixed md:static z-40 inset-y-0 left-0 w-72 flex flex-col bg-slate-50 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-transform md:translate-x-0 ${sidebar ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="safe-top p-3">
          <button onClick={createChat} className="w-full flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white py-2.5 text-sm font-medium">
            <Plus size={16} /> New chat
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
          {chats.map((c) => (
            <div
              key={c.id}
              onClick={() => { setActiveId(c.id); setSidebar(false); }}
              className={`group flex items-center gap-2 rounded-lg px-3 py-2 cursor-pointer text-sm ${c.id === active.id ? "bg-slate-200 dark:bg-slate-800" : "hover:bg-slate-100 dark:hover:bg-slate-800/60"}`}
            >
              <MessageSquare size={15} className="shrink-0 text-slate-400" />
              <span className="flex-1 truncate">{c.title}</span>
              <button onClick={(e) => { e.stopPropagation(); renameChat(c); }} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 md:opacity-0 group-hover:opacity-100"><Pencil size={14} /></button>
              <button onClick={(e) => { e.stopPropagation(); deleteChat(c.id); }} className="p-1 text-slate-400 hover:text-red-500 md:opacity-0 group-hover:opacity-100"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      </aside>

      {/* main column */}
      <main className="flex-1 min-w-0 flex flex-col">
        <header className="safe-top flex items-center gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800">
          <button onClick={() => setSidebar(true)} className="md:hidden p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"><Menu size={20} /></button>
          <h1 className="hidden sm:block font-semibold truncate max-w-[30%]">{active.title}</h1>
          <div className="flex-1" />
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-sm max-w-[9.5rem]"
          >
            {MODELS.map((m) => <option key={m.id} value={m.id} className="text-slate-900">{m.label}</option>)}
          </select>
          <button
            onClick={() => setDemo((d) => !d)}
            title="Toggle demo mode"
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${demo ? "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700" : "border-slate-300 dark:border-slate-700 text-slate-500"}`}
          >{demo ? "Demo ON" : "Demo off"}</button>
          <button onClick={() => setDark((d) => !d)} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button onClick={() => setDrawer(true)} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"><User size={18} /></button>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-4 py-6 space-y-6">
            {active.messages.length === 0 ? (
              <div className="text-center pt-16 text-slate-500">
                <div className="mx-auto mb-4 h-14 w-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white grid place-items-center"><Sparkles /></div>
                <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-100">
                  {profile.name ? `Hi ${profile.name}, what's on your mind?` : "How can I help today?"}
                </h2>
                <p className="mt-1 text-sm">
                  {demo ? "Demo mode is on — try the UI without an API key." : "Replies are tailored to your profile."}
                </p>
                {!profile.updatedAt && (
                  <button onClick={() => setDrawer(true)} className="mt-4 text-sm text-indigo-600 hover:underline">Set up your profile →</button>
                )}
              </div>
            ) : (
              active.messages.map((m, i) => (
                <Message key={m.id} m={m} streaming={streaming && i === active.messages.length - 1} onSaveMemory={saveMemory} />
              ))
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* composer */}
        <div className="border-t border-slate-200 dark:border-slate-800 safe-bottom pt-2">
          <div className="mx-auto max-w-3xl px-3">
            {profile.chips.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none]">
                {profile.chips.map((c, i) => (
                  <button
                    key={i}
                    onClick={() => useChip(c)}
                    className="shrink-0 rounded-full border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                  >{c.label}</button>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 focus-within:ring-2 focus-within:ring-indigo-500">
              <textarea
                ref={taRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
                }}
                onKeyDown={onKey}
                placeholder="Message your assistant…"
                className="flex-1 resize-none bg-transparent px-2 py-1.5 outline-none text-[15px] max-h-40"
              />
              {streaming ? (
                <button onClick={() => abortRef.current?.abort()} className="h-9 w-9 grid place-items-center rounded-xl bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900"><Square size={14} fill="currentColor" /></button>
              ) : (
                <button onClick={() => send()} disabled={!input.trim()} className="h-9 w-9 grid place-items-center rounded-xl bg-indigo-600 text-white disabled:opacity-40"><Send size={16} /></button>
              )}
            </div>
          </div>
        </div>
      </main>

      <ProfileDrawer open={drawer} profile={profile} onSave={saveProfile} onClose={() => setDrawer(false)} />

      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[60] max-w-[90%] rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-sm shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
