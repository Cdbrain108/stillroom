# Stillroom · Create and edit images in conversation

## Version 1 · Implemented

Describe a scene or attach a photo and say what to change. Each result has **Edit this** to carry the image into the next turn. Stillroom supports four generation and two editing models. V1 is image-only.

- The landing page pairs example prompts with scenes and a Create → Edit → Save walkthrough. Studio includes searchable local chats, aspect-ratio controls, an animated waiting frame, elapsed time, cancellation and links to originals.
- Agent mode uses the JavaScript fal Agent SDK in `@fal-ai/client@1.11.0-alpha.4`. The agent receives text and an optional reference image. Instructions ask it to keep constraints and exact lettering, refine the brief and ask only about material ambiguity. The installed SDK accepts user content and `fal.on_ambiguity: "ask"`. Creative guidance is included in the request text without a privileged system role. A clarification opens a dialog. Choose an option or type a reply when offered. Escape or **Answer later** keeps the job paused and **Answer question** reopens it. Optional plan review applies to one submission.
- Direct mode sends the original prompt to the selected endpoint. It is an explicit opt-in. The default live path uses the Agent for the brief and the validated queue for pixels. The combined route has been tested offline.

## Version 2 · Proposed

Prioritize a script and still storyboard, show the cost of each stage, then render approved shots. Keep a versioned timeline so a change at 00:06 only affects the relevant clip. [Read the video workflow, release priorities and acceptance criteria](README-V2.md).

## Try the app without spending credits

Use Node.js 22.22+ and npm. Install from the lockfile once.

```sh
npm ci
npm test
npm run dry-run
```

Open [Studio](http://127.0.0.1:3018/studio). The dry-run server binds to loopback and ignores local credentials. It exercises SDK request serialization and response parsing against an in-memory transport. It simulates uploads and always returns a bundled preset. It does no inference. Restarting clears simulated jobs.

1. Send **An amber bottle on a stone plinth**. A clear prompt skips the question.
2. Select **Review the plan before generating**. Send **Make it better**. Choose a lighting direction or write your own. The mock appends your answer to the brief.
3. Reload during review. Approve to see the waiting frame and preset, or reject to stop. Use **Edit this** and ask for a pale green background to test reference handling. The preset stays the same.
4. The dry-run ambiguity triggers also include **something nice**, **कुछ अच्छा** and **इसे बेहतर**. Live behavior depends on the agent.

## Choose the runtime

| Studio label | How to run | Behavior |
| --- | --- | --- |
| Offline samples | Start the server without a key | Three local examples. No upload, generation or agent. |
| Dry run | `npm run dry-run` | Local simulation with the installed SDK. |
| Live · fal | `npm start` with a key and `STILLROOM_ENGINE=queue` | Direct queue with explicit endpoint validation. |
| Live · Agent | `npm start` with a key and `STILLROOM_ENGINE=agent` or unset | Agent questions and text brief, optional Studio review, then one restricted queue submission. |

**Live requests consume credits.** Check [fal pricing](https://fal.ai/pricing) before submitting. V1 has no per-request quote. A live label means the server has a key configured. It does not verify balance, validity or Agent entitlement.

The Agent receives the brief and optional reference with provider review required. Studio never approves Agent media operations. A completed written prompt with the expected marker can proceed through the server queue. Unrecognized responses stop before queue submission. The server binds the chosen endpoint, reference and size before clarification. The queue allows four creation models without a source and two edit models with a source. Auto uses the defaults below. Enterprise administrators may additionally configure [fal access controls](https://fal.ai/docs/documentation/organizations/access-controls). See [SDK quickstart](https://fal.ai/docs/documentation/agent/sdk/quickstart) and [human input](https://fal.ai/docs/documentation/agent/sdk/inputs).

| Task | Auto in both modes | Other choices |
| --- | --- | --- |
| Create | `fal-ai/flux/schnell` | `fal-ai/flux/dev`, `google/nano-banana-2.1`, `openai/gpt-image-2` |
| Edit | `google/nano-banana-2.1/edit` | `openai/gpt-image-2/edit` |

## Architecture and trade-offs

The browser sends same-origin requests to a Node HTTP server. The server validates inputs, reviewer sessions and upload signatures. PNG, JPEG and WebP files up to 5 MB are accepted. Live uploads go to fal storage. Public HTTPS references and chat results can be reused.

- [Agent adapter](creative-agent.js) uses create, retrieve, answer and cancel. Polling pauses for input. Studio checks its own approval target and revision before queue submission. Conversation IDs retain context. A single server process serializes duplicate requests. Turn state is held in memory for up to two hours of inactivity. Restarting the server loses pending jobs. Use a single instance and check fal before resending after a restart. Check uncertain jobs before resending.
- [Direct adapter](agent.js) builds endpoint-specific payloads and polls by queue request ID. [Walkthrough](WALKTHROUGH.md) describes the direct route.
- [Studio](public/app.js) stores chats, response identifiers and media links in browser storage. Anyone using the same browser profile may see saved history. Save originals before temporary links expire. There is no cloud library.
- [Offline tests](creative-agent.test.js) and [queue tests](agent.test.js) exercise mocked transports, routing, validation, authentication and response handling. Live creative quality, latency, billing, key access and deployment require separate authorized verification.

## Configuration and hosting

Keep secrets in a private, ignored `.env` or the hosting secret manager. [Example names](.env.example) contain no live credentials. `npm start` loads the local file. Defaults are `HOST=127.0.0.1` and `PORT=3000`. A configured key makes this command live.

Use [render.yaml](render.yaml) for a Node deployment. Configure server-only `FAL_KEY`, reviewer `APP_USERNAME` and `APP_PASSWORD`, and a stable random `SESSION_SECRET`. Set the engine deliberately. The server refuses a non-loopback live bind without login. Verify HTTPS, sign-in, sign-out and `/health`. For submission, provide source, demo video, hosted URL and reviewer credentials privately. Keep the provider key out of Git, logs, screenshots and the demo.
