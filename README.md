# Stillroom · A creative chat built with fal Agent

## Version 1

- Write a brief or start with a sample. Auto lets the agent decide. Image and Video add a plain-language instruction.
- Add a public HTTPS image link. Answer clarification questions and approve or decline actions when fal asks.
- Watch task updates, view images or play videos, open the original, and select a result for a follow-up edit.
- Reopen chats on this browser and resume interrupted requests with the same request key.

## Version 2, in order

1. **Local photo and video uploads** would let people start from their camera roll without publishing a URL.
2. **Cost estimates and spending limits** would help users decide whether a video is worth running.
3. **Accounts and durable media storage** would let people recover work across devices and after links expire.
4. **Reusable recipes** would help repeat customers reproduce a visual style.

[One-page product write-up](Stillroom-Writeup.pdf) · [Code walkthrough](WALKTHROUGH.md)

## Run locally

Use Node.js 22.22+ (tested with Node 24) and npm. Open a terminal in the folder containing package.json.

~~~sh
npm ci
npm test
npm start
~~~

Open http://127.0.0.1:3000 in a recent browser. No login. Without a key the app displays **Sample mode**. It selects among three fixed images and never calls fal. The illustrations are generated design assets, not evidence of a live run.

### Enable live generation

1. Stop the server with Ctrl+C. Create a fal key with the **AGENT** permission preset at https://fal.ai/dashboard/keys and check the account's credit balance. Live generation can cost money.
2. Copy .env.example to .env in this folder. On Windows PowerShell run `Copy-Item .env.example .env`. On macOS/Linux run `cp .env.example .env`.
3. In .env set `FAL_KEY=your_key_id:your_key_secret` using the full value from fal. PORT is optional and defaults to 3000. Keep .env private.
4. Run `npm start` again and reload. “Live · fal” indicates a key is configured. Authentication is checked by fal on the first request.

### Verify before submission

The offline tests use the installed SDK with simulated network replies. Live generation requires a funded account and remains unverified in this package.

- Select Image. Send “Create one square studio photo of a blue mug on a warm white background.” Check for an actual image and open the original.
- Select Edit this. Send “Keep the mug and camera angle. Change the background to pale green.” Confirm the result follows the first image.
- Refresh and reopen the chat. Check that the two turns remain visible. Test video only if the cost is acceptable.
- If asked, answer all questions or review the approval before accepting. After a connection problem choose Resume same request. Check your fal dashboard before starting a new request.

## Boundaries

This is a single-user local app. No public deployment or login is required. The server binds to loopback. Do not expose a shared paid API key through a public deployment without access controls and budgets. Browser storage holds prompts, reference URLs, response IDs and media links in plain text. Use one tab and a private device. Clear site data to remove local history. This does not delete fal resources or stop jobs. Media links can expire. Save originals promptly. Only submit references you have permission to share with fal.

The SDK version is pinned to @fal-ai/client 1.11.0-alpha.4. See [quickstart](https://fal.ai/docs/documentation/agent/sdk/quickstart), [responses](https://fal.ai/docs/documentation/agent/sdk/responses), [inputs](https://fal.ai/docs/documentation/agent/sdk/inputs) and [media](https://fal.ai/docs/documentation/agent/sdk/media).
