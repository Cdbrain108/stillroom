import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createFalClient } from "@fal-ai/client";
import { runAction } from "./agent.js";

const port = Number(process.env.PORT || 3000);
const agent = process.env.FAL_KEY
  ? createFalClient({ credentials: process.env.FAL_KEY }).agent
  : null;
const files = {
  "/": "index.html",
  "/app.js": "app.js",
  "/style.css": "style.css",
  "/ideas.webp": "ideas.webp",
};
const types = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  webp: "image/webp",
};
createServer(async (req, res) => {
  function send(status, body, type = "application/json") {
    res.writeHead(status, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' https:; media-src 'self' https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(type === "application/json" ? JSON.stringify(body) : body);
  }
  const host = req.headers.host;
  if (!["localhost:" + port, "127.0.0.1:" + port].includes(host))
    return send(403, {});
  if (req.method === "GET" && req.url === "/mode")
    return send(200, { live: !!agent });
  const file = Object.hasOwn(files, req.url) && files[req.url];
  if (file && req.method === "GET") {
    try {
      return send(
        200,
        await readFile(new URL("./public/" + file, import.meta.url)),
        types[file.split(".").pop()],
      );
    } catch {
      return send(404, {});
    }
  }
  if (req.method !== "POST" || req.url !== "/api") return send(404, {});
  if (
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== "application/json"
  )
    return send(403, {});
  if (!agent)
    return send(503, {
      message: "Set FAL_KEY in .env and restart the server.",
    });
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 64000)
        return send(413, { message: "Request too large." });
    }
    const body = JSON.parse(raw);
    if (!/^[a-f0-9-]{36}$/.test(body.key))
      return send(400, { message: "Missing request key." });
    send(200, await runAction(agent, body));
  } catch (e) {
    const code = e.status ?? e.statusCode;
    console.warn("Agent request failed", code, e.name);
    const message = {
      401: "Check FAL_KEY and restart.",
      403: "Check the AGENT permission on your key.",
      402: "Check your fal credit balance.",
      429: "Rate limit reached. Wait a moment and resume.",
      400: "Check your prompt and any public image URL.",
      422: "Check the reference or answer and try again.",
    }[code];
    send(502, {
      message:
        message ||
        "Could not reach the agent. Resume to check the same request.",
    });
  }
}).listen(port, "127.0.0.1", () =>
  console.log(
    "http://127.0.0.1:" + port,
    agent ? "Live fal · paid usage" : "Sample mode",
  ),
);
