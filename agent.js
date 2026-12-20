// Keep SDK-specific request and response shapes out of the browser.
export function requestFor({ prompt, format, conversation, url, artifact }) {
  if (!prompt?.trim() || prompt.length > 3000) throw Error("prompt");
  const content = [
    {
      type: "input_text",
      text:
        (format === "video"
          ? "Create a video. "
          : format === "image"
            ? "Create an image. "
            : "") + prompt.trim(),
    },
  ];
  if (url) {
    const ref = new URL(url);
    if (ref.protocol !== "https:" || ref.username || ref.password)
      throw Error("url");
    content.push({ type: "input_image", image_url: ref.href });
  }
  if (artifact)
    content.push({ type: "fal.input_artifact", artifact_id: artifact });
  return {
    input: [{ role: "user", content }],
    ...(conversation ? { conversation } : {}),
    fal: { on_ambiguity: "ask" },
  };
}

export async function snapshot(agent, r) {
  const active = r.output.find(
    (o) => o.type === "fal.operation" && o.status === "in_progress",
  );
  const media = [];
  const finished = ["failed", "cancelled", "completed", "incomplete"].includes(
    r.status,
  );
  const items = r.final_artifacts.length ? r.final_artifacts : r.artifacts;
  if (finished)
    for (let item of items) {
      if (!item.files?.length && item.kind === "media")
        item = await agent.artifacts.retrieve(item.id);
      const files = (item.files || []).filter((f) =>
        /^https:\/\//i.test(f.url),
      );
      const file =
        files.find((f) => f.mime_type.startsWith(item.media_type + "/")) ||
        files.find((f) => /^(image|video)\//.test(f.mime_type));
      if (file)
        media.push({
          id: item.id,
          url: file.url,
          type: file.mime_type.split("/")[0],
        });
    }
  return {
    retryInput: !!r.fal.pending_submission,
    id: r.id,
    conversation: r.fal.conversation_id,
    text: r.output_text,
    media,
    pending: r.pending_inputs[0],
    done: finished,
    progress:
      active?.progress?.message ||
      active?.name ||
      (r.status === "queued" ? "Queued" : "Working on your request"),
    error:
      r.error?.message ||
      (finished && r.status !== "completed"
        ? "The run ended early. Check your fal dashboard before retrying."
        : finished && !media.length && !r.output_text
          ? "No media returned. Try a more specific description."
          : ""),
  };
}

export async function runAction(agent, b) {
  const options = { timeoutMs: 30000, idempotencyKey: b.key };
  if (b.action === "create")
    return snapshot(
      agent,
      await agent.responses.create(requestFor(b), options),
    );
  if (b.action === "answer") {
    await agent.responses.answer(
      b.id,
      { input_request_id: b.inputId, answer: b.answer },
      options,
    );
  } else if (b.action !== "check") throw Error("action");
  return snapshot(
    agent,
    await agent.responses.retrieve(b.id, { timeoutMs: 30000 }),
  );
}
