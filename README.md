# Stillroom

Stillroom is a chat-based image studio built with the fal Agent SDK for the GoStudio.ai Product Engineering assignment. Generate a product photo, select the version you like and change one detail at a time.

[Open the live studio](https://stillroom-nmdn.onrender.com/) · [Watch the 3-minute demo](https://raw.githubusercontent.com/Cdbrain108/stillroom/main/docs/Stillroom-Demo.mp4) · [One-page write-up](Stillroom-Writeup.pdf) · [V2 product plan](README-V2.md) · [Local setup](#run-locally)

## Version 1 · Create, edit and compare

Imagine a ceramics shop owner with three photos of a mug. They like the handle in the second photo and want to try a different background. **Edit this** attaches that exact image to the next message. Both versions stay in the thread for comparison.

- **Start with a brief or photo.** Describe a scene, upload a PNG, JPEG or WebP up to 5 MB, or paste a public HTTPS image URL.
- **Review the direction.** The fal Agent SDK handles the conversation and clarification. Enable **Review the plan before generating** to revise the proposed prompt before image submission.
- **Follow the job.** Use Auto or select a model and aspect ratio. Watch progress, request cancellation or resume polling after a refresh once the browser has saved a job ID.
- **Keep working.** Reopen chats, edit an earlier result and download a favourite. Firebase accounts sync chat records to Firestore. Image links can expire, so download important results.

## Version 2 · Priorities

| Order | Next capability | Why it matters |
| --- | --- | --- |
| 1 | [Video from an approved still](README-V2.md#1-video-from-an-approved-still) | Review a script and timed storyboard, then animate only the shots worth paying for. |
| 2 | Cost previews and spending caps | See the price per image, video rate per minute and estimated total before approval. |
| 3 | Reliable media storage | Keep uploaded photos, generated images and video clips available across devices. |
| 4 | Saved skills | Save your own instructions or adapt a template to repeat a catalogue look. |
| 5 | Region and timestamp edits | Change a reflection or one shot while keeping the rest of the work. |

V1 uses the six image endpoints available for this assignment. Video needs separate model access. The [roadmap](README-V2.md) explains how to test the video workflow before spending credits on motion.

## See the result

[![Original mug against beige and the edited version against sage green](docs/mug-comparison.jpg)](https://raw.githubusercontent.com/Cdbrain108/stillroom/main/docs/Stillroom-Demo.mp4)

The demo uses the deployed app and AI narration. At **0:52** the agent asks about style. At **1:18** I revise the prompt, then at **2:05** I select the result for editing. The comparison starts at **2:40**. [Read the transcript](docs/Transcript.md) or [download subtitles](docs/Stillroom.srt).

## Try the live app

1. Open [Stillroom](https://stillroom-nmdn.onrender.com/), select **Sign in** and use the credentials provided privately with the submission. Enter the supplied email and password, select **Enter Stillroom**, then open the studio. The first request may take a moment while the service starts.
2. Choose **Auto** and enable prompt review. Try “A square product photo of an ivory mug with a cobalt blue handle on pale oak, beige backdrop, soft light from the left.”
3. Review the proposed prompt and select **Approve and generate**. Live requests consume fal credits.
4. Choose **Edit this** on the image and ask “Change only the background to sage green. Keep the handle, angle and lighting.” Compare the two results and download the one you prefer.

## Run locally

Use Node.js 22.22 or newer and npm.

```sh
git clone https://github.com/Cdbrain108/stillroom.git
cd stillroom
npm ci
npm test
npm run dry-run
```

Open [the offline rehearsal](http://127.0.0.1:3018/studio). It simulates the agent and queue with a preset image. No fal key or Firebase account is needed. Stop with Ctrl+C.

For live generation, copy [.env.example](.env.example) to `.env`, supply your own `FAL_KEY` and run `npm start`. Open [localhost](http://127.0.0.1:3000). Without a key the standard server uses samples. Never commit `.env` or include credentials in a recording.

### Configuration

| Variable | When to set it |
| --- | --- |
| `FAL_KEY` | Required for live generation. Used only by the Node server. |
| `STILLROOM_ENGINE` | Keep `agent` for the full experience. The optional `queue` mode skips agent planning. |
| `APP_USERNAME`, `APP_PASSWORD` | Set both for the built-in reviewer login. Required for a live non-loopback host. Use a non-email ID because email addresses go to Firebase when enabled. |
| `SESSION_SECRET` | Use a long random value to keep reviewer sessions valid across restarts. |
| `HOST`, `PORT` | Default to `127.0.0.1` and `3000`. Use `0.0.0.0` and the assigned port on Render. |
| `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID` | Optional as a group. Use the web app configuration for one Firebase project to enable Google and email sign-in and chat sync. |
| `FIREBASE_STORAGE_BUCKET` | Use the exact provisioned bucket name without `gs://`. The fallback is `<project-id>.firebasestorage.app`. |

### Deployment

Use [render.yaml](render.yaml) or configure a Node web service with `npm ci`, `npm start` and health path `/health`. Add the optional Firebase variables manually. Enable the desired Firebase sign-in providers, authorize the Render domain and create the Firestore database. Verify the target project before deploying [Firestore rules](firestore.rules) or [Storage rules](storage.rules). Review existing rules first if the project is shared.

Restrict registration or add spending controls before wider distribution. Signed-in users can consume the server’s fal credits.

## How a request works

1. [The browser](public/app.js) sends the brief and optional reference to [the Node server](server.js). The server checks the session, request origin and input.
2. [The agent adapter](creative-agent.js) handles questions and prepares a written brief. The application handles prompt approval. Agent media actions are blocked so the server controls which image endpoint runs.
3. [The queue adapter](agent.js) validates the selected model, submits the job and checks its status. The browser records the job ID for recovery.

| Operation | Auto | Other choices |
| --- | --- | --- |
| Create | `fal-ai/flux/schnell` | `fal-ai/flux/dev`, `google/nano-banana-2.1`, `openai/gpt-image-2` |
| Edit | `google/nano-banana-2.1/edit` | `openai/gpt-image-2/edit` |

### What gets saved

The built-in reviewer login uses browser history. For Google and Firebase email accounts, [the Firebase client](public/firebase-client.js) also writes chat records to `stillroomUsers/{uid}/chats/{chatId}`. The server verifies Firebase ID tokens through Identity Toolkit. No service-account JSON is required.

A chat record can contain a working image URL even when the file has never been backed up. The browser attempts to copy generated images to `stillroom/{uid}/chats/{chatId}/` in Firebase Storage. If that fails, the original URL remains. **Treat downloads as your durable copy in V1.** Reference uploads use fal storage.

### Verification

The recorded run completed one creation and one edit. Both results were saved as fal links in Firestore. The separate Firebase Storage upload check failed, so verified backups remain on the V2 roadmap.

`npm test` runs offline tests covering model restrictions, payloads, login, approval, queue handling and recovery. Live provider responses and Firebase writes require separate checks. For a storage check, reopen a completed chat in a fresh browser profile, confirm the matching file exists in Storage and verify that the saved result loads from that file.
