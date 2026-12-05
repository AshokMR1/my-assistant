# My Personal AI Assistant

React + Tailwind chat app with a FastAPI backend (API key stays in `.env`), powered by the Anthropic Python SDK.

```
ai-chatbot/
├── .env.example
├── README.md
├── backend/
│   ├── main.py            # FastAPI: /api/chat (stream), /api/profile, /api/memory
│   ├── requirements.txt
│   └── profile.json       # created automatically on first save
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js     # proxies /api -> localhost:8000
    ├── tailwind.config.js
    ├── postcss.config.js
    └── src/
        ├── main.jsx
        ├── index.css
        └── App.jsx
```

## Setup (about 5 minutes)

**1. API key**
```bash
cp .env.example .env        # then paste your ANTHROPIC_API_KEY
```

**2. Backend** (terminal 1)
```bash
cd backend
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

**3. Frontend** (terminal 2)
```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. **Demo mode is on by default**, so the whole UI works with no key. Toggle it off in the header for real Claude replies.

## Use it on your phone
`npm run dev` already exposes the app on your network (`--host`). Open the "Network" URL Vite prints (same Wi-Fi). On iOS/Android, use "Add to Home Screen" for a full-screen feel.

## How it works
- **Profile drawer** (user icon): name, role, tone, rules, goals, quick chips. Saved to `localStorage` and synced to `backend/profile.json` (newest copy wins on load).
- **System prompt**: built server-side from your profile on every turn and sent in the Messages API `system` parameter.
- **Save to Memory**: under any reply, `claude-haiku-5-5` extracts one durable preference and appends it to your Rules.
- **Models**: `claude-sonnet-5-5` (default) and `claude-haiku-5-5`. No `temperature`, `top_p`, or `top_k` are sent.

## Troubleshooting
- "ANTHROPIC_API_KEY is not set": check `.env` is in the project root and restart uvicorn.
- Network errors in chat: confirm the backend is running on port 8000.
- Model not found: set `DEFAULT_MODEL` / `FAST_MODEL` in `.env` to the IDs shown in your Anthropic console.

## Build the Android APK (Capacitor)

Prereqs: Android Studio (or JDK 17 + Android SDK) installed.

```bash
# 1. Start backend reachable from your phone
cd backend && uvicorn main:app --host 0.0.0.0 --port 8000

# 2. Point the app at your PC's LAN IP
cd frontend
cp .env.production.example .env.production   # edit the IP
npm install
npx cap add android                          # first time only
npm run android:apk
```

The APK lands at `frontend/android/app/build/outputs/apk/debug/app-debug.apk`.
Copy it to your phone and install (allow "install unknown apps"). Phone and PC must be on the same Wi-Fi, and your firewall must allow port 8000.
Demo mode works inside the APK with no backend at all.

## Run and share from a phone only (Android + Termux)

1. Install **Termux** from F-Droid. In Termux: `pkg update && pkg install python nodejs`
2. Unzip `ai-chatbot.zip` into Termux home (`termux-setup-storage`, then copy from Downloads).
3. Build the UI once:
   `cd ~/ai-chatbot/frontend && npm install && npm run build`
4. Backend: `cd ~/ai-chatbot && cp .env.example .env && nano .env` (add key), then
   `pip install fastapi uvicorn anthropic python-dotenv`
   `termux-wake-lock`
   `cd backend && uvicorn main:app --host 0.0.0.0 --port 8000`
5. Find your IP: `ifconfig` (wlan0, or your hotspot address). Others on the same Wi-Fi/hotspot open `http://<that-ip>:8000`, then "Add to Home Screen".

If `pip` fails building pydantic-core: `pkg install rust binutils` and retry.

## Get the APK from your phone only (GitHub builds it for free)
1. On github.com create a **private** empty repo (e.g. `my-assistant`) and a Personal Access Token (Settings > Developer settings > Tokens, scope `repo` + `workflow`).
2. In Termux: `pkg install git`, then
   ```
   cd ~/ai-chatbot
   git init && git add . && git commit -m "init"
   git branch -M main
   git remote add origin https://github.com/YOUR_USER/my-assistant.git
   git push -u origin main      # username = GitHub user, password = the token
   ```
   (`.env` is git-ignored, so your API key is not uploaded.)
3. On GitHub open **Actions > Build APK** (it also runs on push). After ~5-8 min open the run and download **my-assistant-apk**, unzip, install `app-debug.apk`.
4. In the app: profile drawer > Backend URL. On the phone running Termux use `http://127.0.0.1:8000`.
