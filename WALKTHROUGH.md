# How Stillroom works

Stillroom is an image creation and editing chat studio built with Node.js (zero extra backend frameworks) and `@fal-ai/client`.

## Agent flow

Run `npm run dry-run` to rehearse with the SDK and local responses. See [README](README.md) for engine selection. In Agent mode, `creative-agent.js` creates a response, retrieves progress, pauses for pending questions, and sends clarification answers against the same response ID. The default path requires provider review and never approves Agent media operations. Studio reviews the written prompt locally when requested, then uses the same validated queue adapter as direct mode. The browser retains the conversation ID and uses explicit image references for edits. The following queue details apply to direct mode.

## Direct queue request flow

1. **`public/index.html` & `public/style.css`** — Editorial chat UI with sidebar history, starter prompt cards, model & aspect-ratio pickers, optional HTTPS image reference input, and an image-edit chip.
2. **`public/login.html`** — Styled sign-in page served only when `APP_USERNAME` and `APP_PASSWORD` are configured. Error states are rendered server-side (no inline JS required, keeping CSP strict).
3. **`auth.js`** — Timing-safe credential comparison (`crypto.timingSafeEqual` on SHA-256 digests), HMAC-SHA256 signed `HttpOnly; SameSite=Lax` cookies (with `Secure` over HTTPS), and per-IP failed-login rate limiting.
4. **`server.js`** — Serves static files, enforces authentication & same-origin checks (proxy-aware via `x-forwarded-host`), exposes `/health` for cloud health checks, refuses to expose a live `FAL_KEY` on a public host without auth, and forwards `/api` calls to `agent.js`. `FAL_KEY` never leaves the server.
5. **`agent.js`** — Enforces a strict allowlist of **only the six approved models**:
   - Create: `fal-ai/flux/schnell` (Auto default), `fal-ai/flux/dev`, `google/nano-banana-2.1`, `openai/gpt-image-2`
   - Edit: `google/nano-banana-2.1/edit` (Auto default), `openai/gpt-image-2/edit`
   - Uses `falClient.queue.submit`, `queue.status`, `queue.result`, and `queue.cancel`.
   - Builds each model's exact input schema (`image_size` for FLUX/GPT Image, `aspect_ratio` + `resolution: "1K"` for Nano Banana, `image_urls` for both edit endpoints).
6. **`public/app.js`** — Saves every turn and its active `{ model, id }` (`request_id`) in `localStorage` so a page refresh resumes checking the same queued job without double-submitting or wasting credits. Clicking **Edit this** attaches the generated image's HTTPS URL and switches automatically to `google/nano-banana-2.1/edit` if a text-to-image model was selected.
7. **`agent.test.js`** — Strictly offline tests (`node --test`) mocking `globalThis.fetch`. Verifies allowlist enforcement, all six model payload schemas, URL validation, full mocked queue lifecycle, session auth tampering/rate limits, and HTTP route protection without ever calling fal.ai or spending credits.

## Key identifiers

| Field | Purpose |
| --- | --- |
| `model` | Which of the 6 approved endpoints runs (saved with each job so status/result/cancel hit the exact same endpoint). |
| `request_id` (`id`) | Unique fal queue job ID returned by `submit`; reused across polling and browser refreshes once the browser has received the job ID. |
| `sourceUrl` (`url`) | Public HTTPS image URL (from `+` or clicking **Edit this** on an earlier result) passed as `image_urls: [sourceUrl]` to edit models. |

## Explaining your trade-offs in review

- **Why queue polling (`submit` + `status` + `result`) instead of blocking `subscribe`?** Easy recovery across browser refreshes, clear queue position updates, and an explicit **Cancel** button — without double-charging if a tab reloads.
- **Why strict model allowlisting server-side?** Guarantees the browser can never trigger disallowed/expensive endpoints even if a request body is tampered with.
- **Why server-side login gate?** Required so a hosted live link can safely wrap a personal paid `FAL_KEY` without exposing credentials to the browser or public crawlers.
- **Why image-only V1?** Matches the enabled model scope cleanly; video, cost previews, cloud storage, and reusable recipes are clearly ordered in V2.
