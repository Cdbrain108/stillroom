import test from "node:test";
import assert from "node:assert/strict";
import { createFalClient } from "@fal-ai/client";
import { requestFor, runAction, snapshot } from "./agent.js";

test("Prompt with an edit target preserves the conversation", () => {
  const req = requestFor({
    prompt: "Make it blue",
    artifact: "m",
    conversation: "c",
    format: "image",
  });
  assert.equal(req.conversation, "c");
  assert.equal(req.input[0].content[1].artifact_id, "m");
  assert.match(req.input[0].content[0].text, /image/);
});
test("Only HTTPS image links are accepted", () => {
  assert.throws(() =>
    requestFor({ prompt: "Test", url: "file:///etc/passwd" }),
  );
  assert.equal(
    requestFor({ prompt: "Test", url: "https://example.org/i" }).input[0]
      .content[1].type,
    "input_image",
  );
});
test("Real SDK with simulated transport: create, question, approval answer and video", async (t) => {
  const calls = [];
  const request = {
    id: "a",
    type: "fal.input_request",
    kind: "approval",
    prompt: "Proceed?",
    status: "pending",
    accepted_answers: ["approve", "reject"],
  };
  const clip = {
    id: "m",
    type: "fal.artifact",
    kind: "media",
    media_type: "video",
    files: [
      { mime_type: "image/png", url: "https://example.org/poster" },
      { mime_type: "video/mp4", url: "https://example.org/movie" },
    ],
  };
  function response(
    status,
    phase,
    output = [],
    pending_input_ids = [],
    final_artifact_ids = [],
  ) {
    return {
      id: "r",
      status,
      output,
      fal: {
        phase,
        conversation_id: "c",
        sequence_number: 1,
        pending_input_ids,
        final_artifact_ids,
      },
    };
  }
  const replies = [
    response("queued", "queued"),
    response("in_progress", "waiting_for_input", [request], ["a"]),
    response("in_progress", "running"),
    response("completed", "finished", [clip], [], ["m"]),
  ];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    return Response.json(replies.shift());
  });
  const agent = createFalClient({ credentials: "fake:fake" }).agent;
  const key = crypto.randomUUID();
  const start = await runAction(agent, {
    action: "create",
    prompt: "Generate a film",
    key,
  });
  assert.equal(start.done, false);
  const next = await runAction(agent, { action: "check", id: start.id });
  assert.equal(next.pending.prompt, "Proceed?");
  const end = await runAction(agent, {
    action: "answer",
    id: next.id,
    inputId: "a",
    answer: { kind: "approval", decision: "approve" },
    key: crypto.randomUUID(),
  });
  assert.equal(end.media[0].url, "https://example.org/movie");
  assert.equal(calls.length, 4);
  assert.equal(new Headers(calls[0].init.headers).get("idempotency-key"), key);
});
test("Failed runs expose an error and stop polling", async () => {
  const s = await snapshot(null, {
    status: "failed",
    output: [],
    artifacts: [],
    final_artifacts: [],
    pending_inputs: [],
    fal: {},
    error: { message: "Insufficient credits" },
  });
  assert.equal(s.error, "Insufficient credits");
  assert.equal(s.done, true);
});
