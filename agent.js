// Server-side fal integration restricted strictly to the 6 approved image models.
export const TEXT_MODELS = Object.freeze({
  "fal-ai/flux/schnell": {
    id: "fal-ai/flux/schnell",
    label: "FLUX Schnell",
    note: "Fastest · lowest cost",
    mode: "create",
  },
  "fal-ai/flux/dev": {
    id: "fal-ai/flux/dev",
    label: "FLUX Dev",
    note: "Higher detail",
    mode: "create",
  },
  "google/nano-banana-2.1": {
    id: "google/nano-banana-2.1",
    label: "Nano Banana 2.1",
    note: "Google · strong layout",
    mode: "create",
  },
  "openai/gpt-image-2": {
    id: "openai/gpt-image-2",
    label: "GPT Image 2",
    note: "OpenAI · crisp text & adherence",
    mode: "create",
  },
});

export const EDIT_MODELS = Object.freeze({
  "google/nano-banana-2.1/edit": {
    id: "google/nano-banana-2.1/edit",
    label: "Nano Banana 2.1 Edit",
    note: "Google · reference & multi-turn edits",
    mode: "edit",
  },
  "openai/gpt-image-2/edit": {
    id: "openai/gpt-image-2/edit",
    label: "GPT Image 2 Edit",
    note: "OpenAI · precise targeted edits",
    mode: "edit",
  },
});

export const ALLOWED_MODELS = Object.freeze({
  ...TEXT_MODELS,
  ...EDIT_MODELS,
});

export const PUBLIC_MODELS = Object.freeze(Object.values(ALLOWED_MODELS));

export const DEFAULT_CREATE_MODEL = "fal-ai/flux/schnell";
export const DEFAULT_EDIT_MODEL = "google/nano-banana-2.1/edit";

const FLUX_SIZES = Object.freeze({
  wide: "landscape_16_9",
  auto: "square_hd",
  square: "square_hd",
  landscape: "landscape_4_3",
  portrait: "portrait_4_3",
});

const GPT_SIZES = Object.freeze({
  auto: "auto",
  square: "square_hd",
  landscape: "landscape_4_3",
  portrait: "portrait_4_3",
});

const NB_RATIOS = Object.freeze({
  auto: "auto",
  square: "1:1",
  landscape: "4:3",
  portrait: "3:4",
});

export class BadRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = "BadRequestError";
    this.status = 400;
  }
}

export function isAllowedModel(id) {
  return typeof id === "string" && Object.hasOwn(ALLOWED_MODELS, id);
}

export const ALLOWED_UPLOAD_TYPES = Object.freeze([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function validateImageBuffer(buffer, mimeType) {
  if (!ALLOWED_UPLOAD_TYPES.includes(mimeType)) {
    throw new BadRequestError("Upload a PNG, JPEG, or WebP image.");
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new BadRequestError("Image file is empty.");
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new BadRequestError("Image must be 5 MB or smaller.");
  }
  // Verify magic bytes so non-image files cannot spoof Content-Type.
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpeg =
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP";
  if (
    (mimeType === "image/png" && !isPng) ||
    (mimeType === "image/jpeg" && !isJpeg) ||
    (mimeType === "image/webp" && !isWebp)
  ) {
    throw new BadRequestError("File contents do not match the selected image format.");
  }
  return true;
}

export function validateHttpsUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new BadRequestError("Enter a valid HTTPS image URL.");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new BadRequestError("Only public HTTPS image links are supported.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local")
  ) {
    throw new BadRequestError("Use a publicly reachable HTTPS image URL.");
  }
  return parsed.href;
}

export function resolveModel({ model, hasSourceImage }) {
  const chosen = typeof model === "string" && model.trim() ? model.trim() : "auto";
  if (chosen === "auto") {
    return hasSourceImage ? DEFAULT_EDIT_MODEL : DEFAULT_CREATE_MODEL;
  }
  if (!isAllowedModel(chosen)) {
    throw new BadRequestError(
      "That model is not enabled. Choose one of the six approved image models.",
    );
  }
  const spec = ALLOWED_MODELS[chosen];
  if (spec.mode === "edit" && !hasSourceImage) {
    throw new BadRequestError(
      "Attach a public HTTPS image link or click Edit this on a result first.",
    );
  }
  if (spec.mode === "create" && hasSourceImage) {
    throw new BadRequestError(
      "Use Auto, Nano Banana 2.1 Edit, or GPT Image 2 Edit when editing an image.",
    );
  }
  return chosen;
}

export function buildModelInput(model, { prompt, size = "auto", sourceUrl = "" }) {
  if (!isAllowedModel(model)) {
    throw new BadRequestError("Model is not allowed.");
  }
  const cleanPrompt = typeof prompt === "string" ? prompt.trim() : "";
  if (!cleanPrompt || cleanPrompt.length > 3000) {
    throw new BadRequestError("Enter a prompt between 1 and 3,000 characters.");
  }
  const cleanSize = Object.hasOwn(FLUX_SIZES, size) && (size !== "wide" || model.startsWith("fal-ai/flux/")) ? size : "auto";
  const safeUrl = validateHttpsUrl(sourceUrl);
  const spec = ALLOWED_MODELS[model];

  if (spec.mode === "edit" && !safeUrl) {
    throw new BadRequestError("An HTTPS reference image URL is required for editing.");
  }

  switch (model) {
    case "fal-ai/flux/schnell":
    case "fal-ai/flux/dev":
      return {
        prompt: cleanPrompt,
        image_size: FLUX_SIZES[cleanSize],
        num_images: 1,
      };
    case "google/nano-banana-2.1":
      return {
        prompt: cleanPrompt,
        aspect_ratio: NB_RATIOS[cleanSize],
        resolution: "1K",
        num_images: 1,
      };
    case "google/nano-banana-2.1/edit":
      return {
        prompt: cleanPrompt,
        image_urls: [safeUrl],
        aspect_ratio: NB_RATIOS[cleanSize],
        resolution: "1K",
        num_images: 1,
      };
    case "openai/gpt-image-2":
      return {
        prompt: cleanPrompt,
        image_size: GPT_SIZES[cleanSize],
        quality: "medium",
      };
    case "openai/gpt-image-2/edit":
      return {
        prompt: cleanPrompt,
        image_urls: [safeUrl],
        image_size: GPT_SIZES[cleanSize],
        quality: "medium",
      };
    default:
      throw new BadRequestError("Unsupported model.");
  }
}

export function formatResultSnapshot(model, id, result) {
  const data = result?.data ?? result ?? {};
  const rawImages = Array.isArray(data.images) ? data.images : [];
  const media = [];
  for (const img of rawImages) {
    if (typeof img?.url !== "string" || !/^https:\/\//i.test(img.url)) continue;
    media.push({
      id: img.url,
      url: img.url,
      type: "image",
      ...(Number.isFinite(img.width) ? { width: img.width } : {}),
      ...(Number.isFinite(img.height) ? { height: img.height } : {}),
    });
  }
  const text = typeof data.description === "string" ? data.description.trim() : "";
  return {
    id,
    model,
    modelLabel: ALLOWED_MODELS[model]?.label || model,
    text,
    media,
    done: true,
    progress: "",
    error: !media.length && !text ? "No image returned. Try a more specific prompt." : "",
  };
}

function validateRequestId(id) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{4,128}$/.test(id.trim())) {
    throw new BadRequestError("Invalid request ID.");
  }
  return id.trim();
}

export async function runAction(falClient, body) {
  if (!body || typeof body !== "object") {
    throw new BadRequestError("Invalid request body.");
  }
  const action = body.action;

  if (action === "create") {
    const sourceUrl = validateHttpsUrl(body.url || "");
    const model = resolveModel({
      model: body.model,
      hasSourceImage: Boolean(sourceUrl),
    });
    const input = buildModelInput(model, {
      prompt: body.prompt,
      size: body.size,
      sourceUrl,
    });
    const queued = await falClient.queue.submit(model, { input });
    const requestId = validateRequestId(queued?.request_id);
    return {
      id: requestId,
      model,
      modelLabel: ALLOWED_MODELS[model].label,
      text: "",
      media: [],
      done: false,
      progress: `Queued on ${ALLOWED_MODELS[model].label}…`,
      error: "",
    };
  }

  if (action === "check") {
    const model = body.model;
    if (!isAllowedModel(model)) {
      throw new BadRequestError("Model is not allowed.");
    }
    const requestId = validateRequestId(body.id);
    const status = await falClient.queue.status(model, {
      requestId,
      logs: true,
    });

    if (status?.status === "COMPLETED") {
      const result = await falClient.queue.result(model, { requestId });
      return formatResultSnapshot(model, requestId, result);
    }

    const logs = Array.isArray(status?.logs) ? status.logs : [];
    const lastLog = logs.at(-1)?.message?.trim();
    const label = ALLOWED_MODELS[model].label;
    let progress = `Working on ${label}…`;
    if (status?.status === "IN_QUEUE") {
      progress =
        Number.isFinite(status.queue_position) && status.queue_position >= 0
          ? `Queued on ${label} (position ${status.queue_position + 1})…`
          : `Queued on ${label}…`;
    } else if (lastLog) {
      progress = lastLog.slice(0, 140);
    } else if (status?.status === "IN_PROGRESS") {
      progress = `Generating with ${label}…`;
    }

    return {
      id: requestId,
      model,
      modelLabel: label,
      text: "",
      media: [],
      done: false,
      progress,
      error: "",
    };
  }

  if (action === "cancel") {
    const model = body.model;
    if (!isAllowedModel(model)) {
      throw new BadRequestError("Model is not allowed.");
    }
    const requestId = validateRequestId(body.id);
    await falClient.queue.cancel(model, { requestId });
    return {
      id: requestId,
      model,
      modelLabel: ALLOWED_MODELS[model].label,
      text: "",
      media: [],
      done: true,
      progress: "",
      error: "Request cancelled.",
    };
  }

  throw new BadRequestError("Unsupported action.");
}
