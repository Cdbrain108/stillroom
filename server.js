import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createFalClient } from "@fal-ai/client";
import {
  BadRequestError,
  MAX_UPLOAD_BYTES,
  PUBLIC_MODELS,
  runAction,
  validateHttpsUrl,
  validateImageBuffer,
} from "./agent.js";
import { createAgentRunner } from "./creative-agent.js";
import { createAuth } from "./auth.js";
import { createFirebaseStore, getPublicFirebaseConfig } from "./firebase-store.js";

const PUBLIC_FILES = Object.freeze({
  "/": { file: "welcome.html", type: "text/html; charset=utf-8" },
  "/pip.svg": { file: "pip.svg", type: "image/svg+xml" },
  "/studio.css": { file: "studio.css", type: "text/css; charset=utf-8" },
  "/info.css": { file: "info.css", type: "text/css; charset=utf-8" },
  "/mark.svg": { file: "mark.svg", type: "image/svg+xml" },
  "/plain.png": { file: "plain.png", type: "image/png" },
  "/mist-chrome.png": { file: "mist-chrome.png", type: "image/png" },
  "/horizons.png": { file: "horizons.png", type: "image/png" },
  "/scenes.png": { file: "scenes.png", type: "image/png" },
  "/sun.png": { file: "sun.png", type: "image/png" },
  "/plates.png": { file: "plates.png", type: "image/png" },
  "/welcome.css": { file: "welcome.css", type: "text/css; charset=utf-8" },
  "/welcome.js": { file: "welcome.js", type: "text/javascript; charset=utf-8" },
  "/firebase-client.js": { file: "firebase-client.js", type: "text/javascript; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
  "/ideas.webp": { file: "ideas.webp", type: "image/webp" },
  "/models": { file: "models.html", type: "text/html; charset=utf-8" },
  "/how": { file: "how.html", type: "text/html; charset=utf-8" },
  "/roadmap": { file: "roadmap.html", type: "text/html; charset=utf-8" },
});

const PROTECTED_FILES = Object.freeze({
  "/studio": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
});

const SECURITY_HEADERS = Object.freeze({
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' https://www.gstatic.com https://apis.google.com; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://*.firebasestorage.app https://*.fal.media; frame-src 'self' https://*.firebaseapp.com https://accounts.google.com; img-src 'self' https: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  // Native form POSTs need a same-site Origin. Never send referrers to other origins.
  "Referrer-Policy": "same-origin",
});

function isLoopbackHost(host) {
  return ["127.0.0.1", "localhost", "::1"].includes(host);
}

function isHttpsRequest(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return proto === "https" || Boolean(req.socket?.encrypted);
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const forwardedHost = String(req.headers["x-forwarded-host"] || "")
    .split(",")[0]
    .trim();
  const host = (forwardedHost || req.headers.host || "").trim();
  return Boolean(host) && parsed.host === host;
}

function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  return forwarded || req.socket?.remoteAddress || "unknown";
}

async function readBody(req, limit = 64000) {
  let raw = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) {
      const err = new Error("Request too large.");
      err.status = 413;
      throw err;
    }
  }
  return raw;
}

async function readJson(req, limit = 512000) {
  const raw = await readBody(req, limit);
  return JSON.parse(raw || "{}");
}

async function readBinaryBody(req, limit = MAX_UPLOAD_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      const err = new Error("Image must be 5 MB or smaller.");
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseLoginPayload(raw, contentType) {
  if (String(contentType || "").includes("application/json")) {
    return JSON.parse(raw || "{}");
  }
  const params = new URLSearchParams(raw);
  return {
    username: params.get("username") || "",
    password: params.get("password") || "",
  };
}

function mapFalError(err) {
  if (err instanceof BadRequestError) {
    return { status: err.status, message: err.message };
  }
  const code = err?.status ?? err?.statusCode ?? err?.cause?.status;
  if (code === 413) {
    return { status: 413, message: "Request too large." };
  }
  const mapped = {
    401: "Invalid FAL_KEY. Check the server environment variable and restart.",
    402: "Insufficient fal credit balance for this request.",
    403: "This key does not permit the selected model. Use only the six approved image models.",
    429: "Rate limit reached. Wait a moment and retry.",
    400: "Check your prompt and any public HTTPS image URL.",
    422: "Input rejected by the model. Check the reference image URL or prompt.",
  }[code];
  return {
    status: code && code >= 400 && code < 500 ? code : 502,
    message:
      mapped ||
      "Could not reach fal right now. Check the existing job before sending a new one.",
  };
}

export function createAppServer({ env = process.env, falClient, dryRun = false } = {}) {
  const host = env.HOST || "127.0.0.1";
  const auth = createAuth(env);
  const useAgent = env.STILLROOM_ENGINE !== "queue";
  if (env.STILLROOM_ENGINE && !["agent", "queue"].includes(env.STILLROOM_ENGINE)) {
    throw new Error("Choose agent or queue for STILLROOM_ENGINE.");
  }
  if (dryRun && (!falClient || env.FAL_KEY || !isLoopbackHost(host))) {
    throw new Error("Dry run requires a local mock client without a key.");
  }
  const client =
    falClient !== undefined
      ? falClient
      : env.FAL_KEY
        ? createFalClient({ credentials: env.FAL_KEY, retry: {maxRetries:0} })
        : null;

  if (!isLoopbackHost(host) && client && !auth.enabled) {
    throw new Error(
      "Refusing to expose a live FAL_KEY on a non-loopback host without APP_USERNAME and APP_PASSWORD.",
    );
  }

  const runAgent = useAgent && client ? createAgentRunner(client) : null;
  const firebaseStore = createFirebaseStore(env);
  const publicFirebaseConfig = getPublicFirebaseConfig(env);

  async function resolveUser(req) {
    if (auth.enabled && auth.isAuthenticated(req)) {
      const safeName = (auth.username || "reviewer").replace(/[^a-zA-Z0-9._-]/g, "_");
      return { uid: `reviewer_${safeName}`, name: auth.username || "reviewer", isFirebase: false };
    }
    if (firebaseStore.enabled) {
      const authHeader = String(req.headers.authorization || "");
      const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
      const cookieMatch = String(req.headers.cookie || "").match(/(?:^|;\s*)__session=([^;]+)/);
      const token = bearer || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : null);
      if (token) {
        const fbUser = await firebaseStore.verifyToken(token);
        if (fbUser) return { ...fbUser, isFirebase: true };
      }
    }
    return null;
  }

  return createServer(async (req, res) => {
    const pathname = (req.url || "/").split("?")[0];
    const secure = isHttpsRequest(req);

    function send(status, body, type = "application/json; charset=utf-8", extra = {}) {
      res.writeHead(status, {
        ...SECURITY_HEADERS,
        "Content-Type": type,
        ...extra,
      });
      res.end(type.startsWith("application/json") ? JSON.stringify(body) : body);
    }

    function redirect(location, extra = {}) {
      res.writeHead(302, {
        ...SECURITY_HEADERS,
        Location: location,
        ...extra,
      });
      res.end();
    }

    // Strict Host header check only when bound to loopback.
    if (!env.RENDER && isLoopbackHost(host)) {
      const reqHost = String(req.headers.host || "").split(":")[0];
      if (!["localhost", "127.0.0.1", "::1"].includes(reqHost)) {
        return send(403, { message: "Forbidden host." });
      }
    }

    if (req.method === "GET" && pathname === "/health") {
      return send(200, { ok: true });
    }

    if (req.method === "GET" && pathname === "/firebase-config.json") {
      return send(200, { config: publicFirebaseConfig });
    }

    if (req.method === "POST" && pathname === "/api/firebase-session") {
      if (!firebaseStore.enabled) {
        return send(400, { message: "Firebase is not configured on this server." });
      }
      const body = await readJson(req);
      const fbUser = await firebaseStore.verifyToken(body?.idToken);
      if (!fbUser) {
        return send(401, { message: "Invalid Firebase ID token." });
      }
      const cookieFlags = `Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 5}${secure ? "; Secure" : ""}`;
      return send(200, { ok: true, uid: fbUser.uid, name: fbUser.name, email: fbUser.email }, "application/json; charset=utf-8", {
        "Set-Cookie": `__session=${encodeURIComponent(body.idToken)}; ${cookieFlags}`,
      });
    }

    if (req.method === "GET" && pathname === "/auth-status") {
      const user = await resolveUser(req);
      const anyAuthEnabled = auth.enabled || firebaseStore.enabled;
      const authenticated = Boolean(user);
      return send(200, {
        authEnabled: anyAuthEnabled,
        firebaseEnabled: Boolean(publicFirebaseConfig && firebaseStore.enabled),
        authenticated,
        username: user ? user.name : null,
      });
    }

    if (req.method === "GET" && Object.hasOwn(PUBLIC_FILES, pathname)) {
      const entry = PUBLIC_FILES[pathname];
      try {
        const content = await readFile(new URL("./public/" + entry.file, import.meta.url));
        return send(200, content, entry.type);
      } catch {
        return send(404, { message: "Not found." });
      }
    }

    if (pathname === "/login") {
      if (req.method === "GET") {
        if (firebaseStore.enabled) return redirect("/?signin=1");
        if (auth.enabled && auth.isAuthenticated(req)) return redirect("/");
        try {
          const rawHtml = await readFile(
            new URL("./public/login.html", import.meta.url),
            "utf8",
          );
          const hasError = new URL(req.url || "/login", "http://localhost").searchParams.has("error");
          const notice = !auth.enabled
            ? '<p class="local-note">Local preview mode — sign-in is disabled until <code>APP_USERNAME</code> and <code>APP_PASSWORD</code> are set in <code>.env</code>. <a href="/studio">Open studio directly →</a></p>'
            : hasError
              ? '<p class="error auth-error">Invalid username or password. Please try again.</p>'
              : "";
          return send(
            200,
            rawHtml
              .replace("<!--AUTH_ERROR-->", notice)
              .replace("<!--AUTH_DISABLED-->", auth.enabled ? "" : "disabled"),
            "text/html; charset=utf-8",
          );
        } catch {
          return send(404, { message: "Login page missing." });
        }
      }
      if (!auth.enabled) return redirect("/");
      if (req.method === "POST") {
        if (!isSameOrigin(req)) {
          return send(403, { message: "Cross-origin login blocked." });
        }
        const ip = clientIp(req);
        if (auth.isRateLimited(ip)) {
          return send(429, {
            message: "Too many failed attempts. Try again in 15 minutes.",
          });
        }
        try {
          const raw = await readBody(req, 8000);
          const creds = parseLoginPayload(raw, req.headers["content-type"]);
          const wantsJson = String(req.headers.accept || "").includes("application/json");
          if (auth.verifyCredentials(creds.username, creds.password)) {
            auth.clearFailures(ip);
            const token = auth.createSessionToken(creds.username);
            const cookie = auth.sessionCookieHeader(token, { secure });
            if (wantsJson) {
              return send(200, { ok: true }, undefined, { "Set-Cookie": cookie });
            }
            return redirect("/", { "Set-Cookie": cookie });
          }
          auth.recordFailure(ip);
          if (wantsJson) {
            return send(401, { message: "Invalid username or password." });
          }
          return redirect("/login?error=1");
        } catch {
          return send(400, { message: "Invalid login request." });
        }
      }
      return send(405, { message: "Method not allowed." });
    }

    if (pathname === "/logout" && req.method === "POST") {
      if (!isSameOrigin(req)) {
        return send(403, { message: "Cross-origin logout blocked." });
      }
      const clearFirebase = `__session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
      return redirect("/", {
        "Set-Cookie": [auth.clearCookieHeader({ secure }), clearFirebase],
      });
    }

    const currentUser = await resolveUser(req);
    const anyAuthEnabled = auth.enabled || firebaseStore.enabled;
    if (anyAuthEnabled && !currentUser) {
      if (req.method === "GET" && pathname === "/studio") {
        return redirect("/login");
      }
      return send(401, { message: "Authentication required." });
    }

    if (req.method === "GET" && pathname === "/api/chats") {
      if (!firebaseStore.enabled || !currentUser?.uid) {
        return send(200, { chats: [], cloud: false });
      }
      try {
        const chats = await firebaseStore.listChats(currentUser.uid);
        return send(200, { chats, cloud: true });
      } catch (err) {
        console.warn("Firestore listChats failed:", err?.message);
        return send(200, { chats: [], cloud: false });
      }
    }

    if (req.method === "POST" && pathname === "/api/chats") {
      if (!firebaseStore.enabled || !currentUser?.uid) {
        return send(200, { ok: true, cloud: false });
      }
      try {
        const body = await readJson(req, 1024000);
        if (!body?.chat?.id) return send(400, { message: "Missing chat.id" });
        await firebaseStore.saveChat(currentUser.uid, body.chat);
        return send(200, { ok: true, cloud: true });
      } catch (err) {
        console.warn("Firestore saveChat failed:", err?.message);
        return send(200, { ok: false, cloud: false });
      }
    }

    if (req.method === "DELETE" && pathname.startsWith("/api/chats/")) {
      const chatId = decodeURIComponent(pathname.slice("/api/chats/".length));
      if (!firebaseStore.enabled || !currentUser?.uid) {
        return send(200, { ok: true, cloud: false });
      }
      try {
        await firebaseStore.deleteChat(currentUser.uid, chatId);
        return send(200, { ok: true, cloud: true });
      } catch (err) {
        console.warn("Firestore deleteChat failed:", err?.message);
        return send(200, { ok: false, cloud: false });
      }
    }

    if (req.method === "POST" && pathname === "/api/persist-image") {
      try {
        const body = await readJson(req, 32000);
        if (!firebaseStore.enabled || !currentUser?.uid || !body?.chatId || !body?.url) {
          return send(200, { url: body?.url || null, persisted: false });
        }
        const persistedUrl = await firebaseStore.persistImage(currentUser.uid, body.chatId, body.url);
        return send(200, { url: persistedUrl, persisted: persistedUrl !== body.url });
      } catch (err) {
        console.warn("Storage persistImage failed:", err?.message);
        return send(200, { url: null, persisted: false });
      }
    }

    if (req.method === "GET" && pathname === "/mode") {
      return send(200, {
        live: Boolean(client) && !dryRun,
        engine: !client ? "sample" : dryRun ? "dry-run" : useAgent ? "agent" : "queue",
        authEnabled: anyAuthEnabled,
        cloudEnabled: firebaseStore.enabled,
        username: currentUser ? currentUser.name : null,
        models: PUBLIC_MODELS,
      });
    }

    if (req.method === "GET" && Object.hasOwn(PROTECTED_FILES, pathname)) {
      const entry = PROTECTED_FILES[pathname];
      try {
        const content = await readFile(new URL("./public/" + entry.file, import.meta.url));
        return send(200, content, entry.type);
      } catch {
        return send(404, { message: "Not found." });
      }
    }

    if (req.method === "POST" && pathname === "/api/download") {
      if (!client || dryRun || !isSameOrigin(req)) return send(403,{message:"Download unavailable."});
      try {
        const {url} = JSON.parse(await readBody(req,16000));
        const source = new URL(validateHttpsUrl(url));
        if (source.port || !/^(?:[a-z0-9-]+\.)*fal\.media$/.test(source.hostname))
          return send(400,{message:"Unsupported media host."});
        // Fetch only an original image, without credentials, redirects or API keys.
        const file = await fetch(source,{redirect:"error",signal:AbortSignal.timeout(30000)});
        const type = file.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        const ext = new Map([["image/jpeg","jpg"],["image/png","png"],["image/webp","webp"]]).get(type);
        const limit = 32 * 1024 * 1024;
        if (!file.ok || !ext || Number(file.headers.get("content-length"))>limit) {
          await file.body?.cancel();
          return send(422,{message:"Original unavailable."});
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of file.body) {
          size += chunk.length;
          if (size>limit) return send(413,{message:"Image exceeds the download limit."});
          chunks.push(chunk);
        }
        if (!size) return send(422,{message:"Empty file."});
        return send(200,Buffer.concat(chunks),type,{
          "Content-Disposition":'attachment; filename="Stillroom.'+ext+'"'
        });
      } catch {
        return send(400,{message:"Could not retrieve original."});
      }
    }

    if (req.method === "POST" && pathname === "/api/upload") {
      if (!isSameOrigin(req)) {
        return send(403, { message: "Cross-origin request blocked." });
      }
      if (!client) {
        return send(503, {
          message: "Set FAL_KEY in .env to upload images for live editing.",
        });
      }
      try {
        const mimeType = String(req.headers["content-type"] || "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        const buffer = await readBinaryBody(req, MAX_UPLOAD_BYTES);
        validateImageBuffer(buffer, mimeType);
        const blob = new Blob([buffer], { type: mimeType });
        const uploadedUrl = await client.storage.upload(blob);
        const safeUrl = validateHttpsUrl(uploadedUrl);
        return send(200, { url: safeUrl });
      } catch (err) {
        const mapped = mapFalError(err);
        const status = mapped.status === 401 ? 502 : mapped.status;
        const message = useAgent && status === 403
          ? "Agent access or generation settings are unavailable for this key. No fallback request was sent."
          : mapped.message;
        if (status >= 500) {
          console.warn("fal upload failed", err?.status ?? err?.statusCode, err?.name);
        }
        return send(status, { message });
      }
    }

    if (req.method !== "POST" || pathname !== "/api") {
      return send(404, { message: "Not found." });
    }

    if (!isSameOrigin(req)) {
      return send(403, { message: "Cross-origin request blocked." });
    }

    if (
      !String(req.headers["content-type"] || "")
        .toLowerCase()
        .startsWith("application/json")
    ) {
      return send(415, { message: "Expected JSON body." });
    }

    if (!client) {
      return send(503, {
        message: "Set FAL_KEY in .env and restart the server.",
      });
    }

    try {
      const raw = await readBody(req, 64000);
      const body = JSON.parse(raw);
      const result = useAgent
        ? await runAgent(body)
        : await runAction(client, body);
      return send(200, result);
    } catch (err) {
      const mapped = mapFalError(err);
      const status = mapped.status === 401 ? 502 : mapped.status;
      const message = useAgent && status === 403
        ? "Agent access or generation settings are unavailable for this key. No fallback request was sent."
        : mapped.message;
      if (status >= 500) {
        console.warn("fal request failed", err?.status ?? err?.statusCode, err?.name);
      }
      return send(status, { message });
    }
  });
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.RENDER ? "0.0.0.0" : (process.env.HOST || "127.0.0.1");
  const server = createAppServer({ env: process.env });
  server.listen(port, host, () => {
    const mode = process.env.FAL_KEY ? "fal · " + (process.env.STILLROOM_ENGINE || "agent") : "Offline samples";
    const authState =
      process.env.APP_USERNAME && process.env.APP_PASSWORD ? "Auth ON" : "Auth OFF (local)";
    console.log(`http://${host}:${port}  [${mode} · ${authState}]`);
  });
}
