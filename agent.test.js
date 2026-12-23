import test from "node:test";
import assert from "node:assert/strict";
import { createFalClient } from "@fal-ai/client";
import {
  ALLOWED_MODELS,
  DEFAULT_CREATE_MODEL,
  DEFAULT_EDIT_MODEL,
  buildModelInput,
  formatResultSnapshot,
  resolveModel,
  runAction,
  validateHttpsUrl,
  validateImageBuffer,
} from "./agent.js";
import { createAuth, SESSION_COOKIE } from "./auth.js";
import { createAppServer } from "./server.js";

test("Exactly the six approved image models are enabled", () => {
  assert.deepEqual(Object.keys(ALLOWED_MODELS).sort(), [
    "fal-ai/flux/dev",
    "fal-ai/flux/schnell",
    "google/nano-banana-2.1",
    "google/nano-banana-2.1/edit",
    "openai/gpt-image-2",
    "openai/gpt-image-2/edit",
  ]);
});

test("Auto routing selects fast create default and edit default", () => {
  assert.equal(resolveModel({ model: "auto", hasSourceImage: false }), DEFAULT_CREATE_MODEL);
  assert.equal(resolveModel({ model: "auto", hasSourceImage: true }), DEFAULT_EDIT_MODEL);
});

test("Disallowed and mismatched models are strictly rejected", () => {
  assert.throws(() => resolveModel({ model: "fal-ai/kling-video", hasSourceImage: false }));
  assert.throws(() => resolveModel({ model: "fal-ai/veo3", hasSourceImage: false }));
  assert.throws(() =>
    resolveModel({ model: "google/nano-banana-2.1/edit", hasSourceImage: false }),
  );
  assert.throws(() =>
    resolveModel({ model: "fal-ai/flux/schnell", hasSourceImage: true }),
  );
});

test("HTTPS URL validation blocks non-HTTPS, credentials, and localhost", () => {
  assert.equal(validateHttpsUrl(""), "");
  assert.equal(validateHttpsUrl("https://cdn.example.com/a.png"), "https://cdn.example.com/a.png");
  assert.throws(() => validateHttpsUrl("http://example.com/a.png"));
  assert.throws(() => validateHttpsUrl("file:///etc/passwd"));
  assert.throws(() => validateHttpsUrl("https://user:pass@example.com/a.png"));
  assert.throws(() => validateHttpsUrl("https://127.0.0.1/secret.png"));
  assert.throws(() => validateHttpsUrl("https://localhost:3000/a.png"));
});

test("Image upload validation verifies MIME type and magic bytes", () => {
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const jpegMagic = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const webpMagic = Buffer.from("RIFF\x00\x00\x00\x00WEBP", "latin1");
  assert.equal(validateImageBuffer(pngMagic, "image/png"), true);
  assert.equal(validateImageBuffer(jpegMagic, "image/jpeg"), true);
  assert.equal(validateImageBuffer(webpMagic, "image/webp"), true);
  assert.throws(() => validateImageBuffer(Buffer.from("not an image"), "image/png"));
  assert.throws(() => validateImageBuffer(pngMagic, "image/svg+xml"));
  assert.throws(() => validateImageBuffer(Buffer.alloc(0), "image/png"));
});

test("Each of the six models builds its exact verified payload shape", () => {
  assert.deepEqual(
    buildModelInput("fal-ai/flux/schnell", { prompt: "A blue mug", size: "square" }),
    { prompt: "A blue mug", image_size: "square_hd", num_images: 1 },
  );
  assert.deepEqual(
    buildModelInput("fal-ai/flux/dev", { prompt: "A blue mug", size: "landscape" }),
    { prompt: "A blue mug", image_size: "landscape_4_3", num_images: 1 },
  );
  assert.deepEqual(
    buildModelInput("google/nano-banana-2.1", { prompt: "A blue mug", size: "portrait" }),
    { prompt: "A blue mug", aspect_ratio: "3:4", resolution: "1K", num_images: 1 },
  );
  assert.deepEqual(
    buildModelInput("openai/gpt-image-2", { prompt: "A blue mug", size: "auto" }),
    { prompt: "A blue mug", image_size: "auto", quality: "medium" },
  );
  assert.deepEqual(
    buildModelInput("google/nano-banana-2.1/edit", {
      prompt: "Make background pale green",
      size: "auto",
      sourceUrl: "https://example.org/mug.png",
    }),
    {
      prompt: "Make background pale green",
      image_urls: ["https://example.org/mug.png"],
      aspect_ratio: "auto",
      resolution: "1K",
      num_images: 1,
    },
  );
  assert.deepEqual(
    buildModelInput("openai/gpt-image-2/edit", {
      prompt: "Make background pale green",
      size: "square",
      sourceUrl: "https://example.org/mug.png",
    }),
    {
      prompt: "Make background pale green",
      image_urls: ["https://example.org/mug.png"],
      image_size: "square_hd",
      quality: "medium",
    },
  );
});

test("Result snapshot filters to safe HTTPS image URLs only", () => {
  const snap = formatResultSnapshot("fal-ai/flux/schnell", "req_1234", {
    data: {
      images: [
        { url: "http://insecure.example/x.png", width: 512, height: 512 },
        { url: "https://v3.fal.media/files/ok.png", width: 1024, height: 1024 },
      ],
    },
  });
  assert.equal(snap.done, true);
  assert.equal(snap.media.length, 1);
  assert.equal(snap.media[0].url, "https://v3.fal.media/files/ok.png");
  assert.equal(snap.media[0].type, "image");
});

test("Real @fal-ai/client queue flow with mocked transport (zero network calls)", async (t) => {
  const seen = [];
  const replies = [
    { request_id: "req_abc123", status: "IN_QUEUE" },
    { status: "IN_QUEUE", queue_position: 1 },
    { status: "IN_PROGRESS", logs: [{ message: "Denoising step 2/4" }] },
    { status: "COMPLETED" },
    {
      images: [{ url: "https://v3.fal.media/files/mug.png", width: 1024, height: 1024 }],
      seed: 7,
    },
    { status: "CANCELLED" },
  ];

  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push({ url: String(url), method: init?.method || "GET", body: init?.body });
    return Response.json(replies.shift());
  });

  const falClient = createFalClient({ credentials: "fake:fake" });
  const created = await runAction(falClient, {
    action: "create",
    prompt: "Studio photo of a blue mug",
    model: "auto",
    size: "square",
  });
  assert.equal(created.done, false);
  assert.equal(created.model, "fal-ai/flux/schnell");
  assert.equal(created.id, "req_abc123");

  const queued = await runAction(falClient, {
    action: "check",
    model: created.model,
    id: created.id,
  });
  assert.equal(queued.done, false);
  assert.match(queued.progress, /position 2/);

  const running = await runAction(falClient, {
    action: "check",
    model: created.model,
    id: created.id,
  });
  assert.equal(running.done, false);
  assert.match(running.progress, /Denoising step 2\/4/);

  const done = await runAction(falClient, {
    action: "check",
    model: created.model,
    id: created.id,
  });
  assert.equal(done.done, true);
  assert.equal(done.media[0].url, "https://v3.fal.media/files/mug.png");
  assert.equal(done.error, "");

  const cancelled = await runAction(falClient, {
    action: "cancel",
    model: created.model,
    id: created.id,
  });
  assert.equal(cancelled.done, true);
  assert.match(cancelled.error, /cancelled/i);

  assert.equal(seen.length, 6);
  assert.match(seen[0].url, /queue\.fal\.run\/fal-ai\/flux\/schnell/);
});

test("Auth validates credentials, rejects tampered cookies, and rate limits", () => {
  const auth = createAuth({
    APP_USERNAME: "reviewer",
    APP_PASSWORD: "secret-password-123",
    SESSION_SECRET: "fixed-test-secret",
  });
  assert.equal(auth.enabled, true);
  assert.equal(auth.verifyCredentials("reviewer", "secret-password-123"), true);
  assert.equal(auth.verifyCredentials("reviewer", "wrong"), false);

  const token = auth.createSessionToken("reviewer");
  assert.equal(auth.verifySessionToken(token), true);
  assert.equal(auth.verifySessionToken(token + "tamper"), false);

  for (let i = 0; i < 10; i++) auth.recordFailure("1.2.3.4");
  assert.equal(auth.isRateLimited("1.2.3.4"), true);
  auth.clearFailures("1.2.3.4");
  assert.equal(auth.isRateLimited("1.2.3.4"), false);
});

test("Server refuses non-loopback boot with live FAL_KEY and no auth", () => {
  assert.throws(() =>
    createAppServer({
      env: { HOST: "0.0.0.0", FAL_KEY: "fake:fake" },
    }),
  );
});

test("Server protects routes with session auth and never leaks FAL_KEY", async () => {
  const fakeKey = "super_secret_key_should_never_leak:xyz";
  const server = createAppServer({
    env: {
      HOST: "127.0.0.1",
      FAL_KEY: fakeKey,
      APP_USERNAME: "reviewer",
      APP_PASSWORD: "pw-test-login",
      SESSION_SECRET: "server-test-secret",
    },
    falClient: {
      queue: {
        submit: async () => {
          throw new Error("Should not be called in this test");
        },
        status: async () => ({ status: "IN_QUEUE" }),
        result: async () => ({ data: { images: [] } }),
        cancel: async () => {},
      },
      storage: {
        upload: async () => "https://v3.fal.media/files/uploaded.png",
      },
    },
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // Public health check & auth-status
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await (await fetch(`${base}/auth-status`)).json(), {
      authEnabled: true,
      firebaseEnabled: false,
      authenticated: false,
      username: null,
    });
    for (const route of ["/models", "/how", "/roadmap", "/studio.css", "/info.css", "/welcome.css", "/welcome.js", "/mark.svg", "/pip.svg"]) {
      const pageRes = await fetch(`${base}${route}`);
      assert.equal(pageRes.status, 200, `${route} should be reachable`);
      assert.ok(!(await pageRes.text()).includes(fakeKey));
    }

    // Unauthenticated / and /studio redirect to login
    const rootRes = await fetch(`${base}/`, { redirect: "manual" });
    assert.equal(rootRes.status, 200);
    
    const studioUnauth = await fetch(`${base}/studio`, { redirect: "manual" });
    assert.equal(studioUnauth.status, 302);
    assert.equal(studioUnauth.headers.get("location"), "/login");

    // Login page contains no inline <script>
    const loginPage = await fetch(`${base}/login?error=1`);
    assert.equal(loginPage.headers.get("referrer-policy"), "same-origin");
    const loginHtml = await loginPage.text();
    for (const origin of ["null", "https://unrelated.invalid"]) {
      const blocked = await fetch(`${base}/login`, {
        method:"POST", headers:{Origin:origin},
        body:new URLSearchParams({username:"reviewer",password:"pw-test-login"}),
        redirect:"manual",
      });
      assert.equal(blocked.status,403);
      assert.equal(blocked.headers.get("set-cookie"),null);
    }
    assert.doesNotMatch(loginHtml, /<script/i);
    assert.match(loginHtml, /Invalid username or password/);

    // Unauthenticated /api returns 401
    const unauthApi = await fetch(`${base}/api`, {
      method: "POST",
      headers: {
        Origin: base,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "create", prompt: "hi" }),
    });
    assert.equal(unauthApi.status, 401);

    // Sign in
    const loginRes = await fetch(`${base}/login`, {
      method: "POST",
      redirect: "manual",
      headers: {
        Origin: base,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ username: "reviewer", password: "pw-test-login" }),
    });
    assert.equal(loginRes.status, 302);
    const setCookie = loginRes.headers.get("set-cookie") || "";
    assert.match(setCookie, new RegExp(`${SESSION_COOKIE}=`));
    assert.match(setCookie, /HttpOnly/i);
    const cookieHeader = setCookie.split(";")[0];

    // Authenticated /mode exposes six models and never leaks FAL_KEY
    const modeText = await (
      await fetch(`${base}/mode`, { headers: { Cookie: cookieHeader } })
    ).text();
    assert.ok(!modeText.includes(fakeKey));
    const modeData = JSON.parse(modeText);
    assert.equal(modeData.live, true);
    assert.equal(modeData.authEnabled, true);
    assert.equal(modeData.username, "reviewer");
    assert.equal(modeData.models.length, 6);
    assert.deepEqual(
      await (await fetch(`${base}/auth-status`, { headers: { Cookie: cookieHeader } })).json(),
      { authEnabled: true,
      firebaseEnabled: false, authenticated: true, username: "reviewer" },
    );

    // Disallowed video model returns 400
    const badModel = await fetch(`${base}/api`, {
      method: "POST",
      headers: {
        Origin: base,
        Cookie: cookieHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "create",
        prompt: "Make a video",
        model: "fal-ai/kling-video",
      }),
    });
    assert.equal(badModel.status, 400);

    // Authenticated /api/upload validates magic bytes and returns HTTPS URL
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const uploadRes = await fetch(`${base}/api/upload`, {
      method: "POST",
      headers: {
        Origin: base,
        Cookie: cookieHeader,
        "Content-Type": "image/png",
      },
      body: pngBytes,
    });
    assert.equal(uploadRes.status, 200);
    assert.deepEqual(await uploadRes.json(), {
      url: "https://v3.fal.media/files/uploaded.png",
    });

    const badUpload = await fetch(`${base}/api/upload`, {
      method: "POST",
      headers: {
        Origin: base,
        Cookie: cookieHeader,
        "Content-Type": "image/png",
      },
      body: Buffer.from("fake-png"),
    });
    assert.equal(badUpload.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Original download preserves image bytes and restricts hosts, redirects and origins",async(t)=>{
  const server=createAppServer({env:{HOST:"127.0.0.1"},falClient:{}});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const base="http://127.0.0.1:"+server.address().port;
  const originalFetch=globalThis.fetch;
  const url="https://v3.fal.media/files/shot.jpg";
  let calls=0;
  const bytes=Buffer.from([255,216,255,224,10,255,217]);
  t.mock.method(globalThis,"fetch",async(source,options)=>{
    calls++;
    assert.equal(source.href,url);
    assert.equal(options.redirect,"error");
    assert.equal(options.headers,undefined);
    return new Response(bytes,{headers:{"Content-Type":"image/jpeg"}});
  });
  const request=(source,Origin=base)=>originalFetch(base+"/api/download",{method:"POST",
    headers:{Origin,"Content-Type":"application/json"},body:JSON.stringify({url:source})});
  assert.equal((await request(url,"https://example.invalid")).status,403);
  for(const host of ["fal.media.example.com","localhost","127.0.0.1","fal.media:4444"])
    assert.equal((await request("https://"+host+"/bad")).status,400);
  assert.equal(calls,0);
  const res=await request(url);
  assert.equal(res.status,200);
  assert.match(res.headers.get("content-disposition"),/attachment.*jpg/);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),bytes);
});
