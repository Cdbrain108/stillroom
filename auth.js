import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "stillroom_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 10;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

function sha256(value) {
  return createHash("sha256").update(String(value ?? ""), "utf8").digest();
}

export function safeEqual(a, b) {
  return timingSafeEqual(sha256(a), sha256(b));
}

export function parseCookies(header = "") {
  const out = {};
  for (const part of String(header).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function createAuth(env = process.env) {
  const username = (env.APP_USERNAME || "").trim();
  const password = env.APP_PASSWORD || "";
  const enabled = Boolean(username && password);
  const secret = env.SESSION_SECRET || randomBytes(32).toString("hex");
  const failures = new Map();

  function sign(payloadB64) {
    return createHmac("sha256", secret).update(payloadB64).digest("base64url");
  }

  function createSessionToken(user = username) {
    const payload = Buffer.from(
      JSON.stringify({ u: user, exp: Date.now() + SESSION_TTL_MS }),
      "utf8",
    ).toString("base64url");
    return `${payload}.${sign(payload)}`;
  }

  function verifySessionToken(token) {
    if (!enabled) return true;
    if (typeof token !== "string") return false;
    const dot = token.indexOf(".");
    if (dot <= 0) return false;
    const payloadB64 = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = sign(payloadB64);
    if (!safeEqual(sig, expected)) return false;
    try {
      const payload = JSON.parse(
        Buffer.from(payloadB64, "base64url").toString("utf8"),
      );
      if (typeof payload.exp !== "number" || payload.exp <= Date.now()) {
        return false;
      }
      return safeEqual(payload.u, username);
    } catch {
      return false;
    }
  }

  function verifyCredentials(inputUser, inputPass) {
    if (!enabled) return false;
    const userOk = safeEqual(String(inputUser || "").trim(), username);
    const passOk = safeEqual(String(inputPass || ""), password);
    return userOk && passOk;
  }

  function isRateLimited(ip) {
    const key = ip || "unknown";
    const entry = failures.get(key);
    if (!entry) return false;
    if (Date.now() - entry.first > LOCKOUT_WINDOW_MS) {
      failures.delete(key);
      return false;
    }
    return entry.count >= MAX_FAILED_ATTEMPTS;
  }

  function recordFailure(ip) {
    const key = ip || "unknown";
    const now = Date.now();
    const entry = failures.get(key);
    if (!entry || now - entry.first > LOCKOUT_WINDOW_MS) {
      failures.set(key, { count: 1, first: now });
      return;
    }
    entry.count += 1;
  }

  function clearFailures(ip) {
    failures.delete(ip || "unknown");
  }

  function sessionCookieHeader(token, { secure = false } = {}) {
    const parts = [
      `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (secure) parts.push("Secure");
    return parts.join("; ");
  }

  function clearCookieHeader({ secure = false } = {}) {
    const parts = [
      `${SESSION_COOKIE}=`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      "Max-Age=0",
    ];
    if (secure) parts.push("Secure");
    return parts.join("; ");
  }

  return {
    enabled,
    username,
    createSessionToken,
    verifySessionToken,
    verifyCredentials,
    isRateLimited,
    recordFailure,
    clearFailures,
    sessionCookieHeader,
    clearCookieHeader,
    isAuthenticated(req) {
      if (!enabled) return true;
      const cookies = parseCookies(req.headers.cookie);
      return verifySessionToken(cookies[SESSION_COOKIE]);
    },
  };
}
