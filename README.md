# Stillroom · AI Image Studio

> **Live:** https://stillroom-nmdn.onrender.com  
> **Firebase project:** `samvaad-ai-db3a1`  
> **Node:** 22.22+ | **npm:** 10+ | **License:** MIT

Stillroom is a conversational AI image studio — describe a scene or upload a photo, then iterate with **Edit this**. Supports 6 curated models (4 generation, 2 editing) via fal.ai, with Firebase Auth, Firestore, and Storage for per-user chat history and permanent image persistence.

---

## ✨ Features

- **Landing page** — Hero slideshow, interactive mug walkthrough, 6-model gallery, sample prompt cards.
- **Studio** — Searchable chat history, aspect-ratio controls, animated waiting frame, elapsed timer, cancel, download, **Edit this** workflow.
- **6 Models** — `fal-ai/flux/schnell` (Auto create), `fal-ai/flux/dev`, `google/nano-banana-2.1`, `openai/gpt-image-2`, plus `google/nano-banana-2.1/edit` and `openai/gpt-image-2/edit` (Auto edit).
- **Agent mode** — Optional fal Agent SDK for clarification dialogs, plan review, and structured briefs before queue submission.
- **Firebase integration** — Google Sign-In + Email/Password, per-user Firestore chats (`users/{uid}/chats/{chatId}`), Firebase Storage for generated images (survives fal CDN expiry).
- **Offline tests** — 23 contract tests (`npm test`) mocking `@fal-ai/client` transport, validation, auth, and queue lifecycle.

---

## 🚀 Quick Start (Local)

```bash
# 1. Clone & install
git clone https://github.com/Cdbrain108/stillroom.git
cd stillroom
npm ci

# 2. Configure .env (see .env.example)
#    Required for live mode: FAL_KEY, FIREBASE_*, SESSION_SECRET
#    Optional for reviewer auth: APP_USERNAME, APP_PASSWORD

# 3. Run tests (no credits used)
npm test

# 4. Start locally
npm start          # http://127.0.0.1:3000  (Auth ON if APP_* set)
npm run dry-run    # Offline simulation, no key needed
```

---

## 🔧 Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `FAL_KEY` | Live only | fal.ai API key (server-only, never exposed to client) |
| `FIREBASE_PROJECT_ID` | Yes | `samvaad-ai-db3a1` |
| `FIREBASE_API_KEY` | Yes | Web API key from Firebase Console |
| `FIREBASE_AUTH_DOMAIN` | Yes | `samvaad-ai-db3a1.firebaseapp.com` |
| `FIREBASE_STORAGE_BUCKET` | Yes | `samvaad-ai-db3a1.firebasestorage.app` |
| `FIREBASE_APP_ID` | Yes | `1:293750023914:web:753705201ae0bfd07e9993` |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Live only | Service account JSON (single-line) for Admin SDK |
| `SESSION_SECRET` | Live only | 32+ char random string for HMAC session cookies |
| `APP_USERNAME` / `APP_PASSWORD` | Optional | Reviewer credentials (local preview auth) |
| `STILLROOM_ENGINE` | Optional | `agent` (default) or `queue` |
| `HOST` / `PORT` | Optional | Defaults: `127.0.0.1` / `3000` (auto `0.0.0.0` on Render) |

---

## 🏗️ Architecture

```
┌─────────────┐     ┌──────────────┐     ┌─────────────┐
│   Browser   │────▶│  Node Server │────▶│   fal.ai    │
│  (Studio)   │     │  (server.js) │     │  (queue)    │
└─────────────┘     └──────┬───────┘     └─────────────┘
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
        ┌──────────┐ ┌──────────┐ ┌──────────┐
        │Firebase  │ │ Firestore│ │ Storage  │
        │  Auth    │ │  Chats   │ │  Images  │
        └──────────┘ └──────────┘ └──────────┘
```

- **Server** (`server.js`): Validates uploads (magic bytes), reviewer sessions, model allowlist, queues fal requests, persists images to Firebase Storage.
- **Client** (`public/app.js`): Stores chats locally, syncs to Firestore when signed in, renders results with action buttons.
- **Auth**: Firebase Auth (Google + Email/Password) → exchanges ID token for HttpOnly `__session` cookie → server verifies via Admin SDK.

---

## 📦 Deploy to Render (Free Tier)

1. Push to GitHub → connect repo in **Render → New → Web Service**.
2. Build: `npm ci` | Start: `npm start` | Instance: Free.
3. Add all **Environment Variables** above in Render dashboard.
4. Deploy → get `https://your-app.onrender.com`.
5. Add that domain to **Firebase Console → Auth → Settings → Authorized domains**.

---

## 🧪 Test Modes

| Mode | Command | Credits | Behavior |
|------|---------|---------|----------|
| **Offline samples** | `npm start` (no `FAL_KEY`) | ❌ | 3 local preset images, no upload/generation |
| **Dry run** | `npm run dry-run` | ❌ | Full SDK simulation, in-memory transport |
| **Live · Agent** | `npm start` + `FAL_KEY` + `STILLROOM_ENGINE=agent` | ✅ | Agent clarifications, plan review, queue |
| **Live · Queue** | `npm start` + `FAL_KEY` + `STILLROOM_ENGINE=queue` | ✅ | Direct endpoint validation, no Agent |

---

## 📁 Project Structure

```
stillroom/
├── public/                 # Static assets served by server
│   ├── app.js             # Studio SPA
│   ├── welcome.html/.js/.css  # Landing page
│   ├── index.html         # Studio entry (protected)
│   ├── firebase-client.js # Firebase Auth SDK wrapper
│   └── *.css, *.html, *.png, *.svg
├── server.js              # Node HTTP server + API routes
├── agent.js               # Direct fal queue adapter
├── creative-agent.js      # fal Agent SDK adapter
├── firebase-store.js      # Admin SDK: Auth verify, Firestore, Storage
├── auth.js                # HMAC session cookie auth
├── firestore.rules        # Per-user chat isolation
├── storage.rules          # Per-user image isolation
├── firebase.json          # Firestore/Storage rules config
├── render.yaml            # Render.com deployment config
├── package.json
├── .env.example           # Template (no secrets)
└── *.test.js              # 23 offline contract tests
```

---

## 🔐 Security Notes

- `FAL_KEY` and `FIREBASE_SERVICE_ACCOUNT_JSON` **never leave the server**.
- Uploads validated by **magic bytes** (PNG/JPEG/WebP ≤ 5 MB).
- HTTPS references must be public `https://` URLs (no localhost, no credentials).
- CSP, `Referrer-Policy: same-origin`, `HttpOnly` session cookies.
- Firestore/Storage rules enforce `request.auth.uid == uid` on all reads/writes.

---

## 📄 License

MIT — see [LICENSE](LICENSE) if present.

---

## 🙏 Acknowledgements

- [fal.ai](https://fal.ai) for the inference platform and `@fal-ai/client`.
- [Firebase](https://firebase.google.com) for Auth, Firestore, and Storage.
- [Render](https://render.com) for free Node.js hosting.
