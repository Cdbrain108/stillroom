# How Stillroom works

Imagine asking for a blue mug and then saying “make the background green”.

1. **public/index.html** contains the prompt box, history, starting points and chat area. **public/style.css** controls their layout. The three thumbnails show different thirds of one local WebP image.
2. **public/app.js** handles the form. It creates a turn containing the prompt and a unique key. The drive function saves the turn before sending anything. This lets a refresh retry the same operation. When no key is configured, drive selects a local sample and stops.
3. **server.js** runs on your computer. It serves only named public files, checks the request origin, limits the request size and creates the fal client. The browser never receives FAL_KEY. The /mode endpoint reports only whether the server has a key.
4. **agent.js** translates the prompt into the format fal understands. requestFor adds the reference or selected result. runAction creates a background response, checks one or submits an answer. snapshot extracts text, progress, pending questions and media from the SDK response.
5. **Back in drive**, the browser checks the same response roughly every 2.2 seconds. It stops when the job finishes, needs input or fails. Polling is simpler to recover after refresh than a continuous stream, at the cost of a small delay and repeated requests.
6. **questions** builds choices from the IDs returned by fal. It sends the decision or answers to the existing job. No approval is automatic. **drawTurn** displays the result using an image or video element. Text is inserted using textContent so the browser treats it as plain text.
7. **Edit this** saves the chosen artifact ID. Sending the second prompt creates a new response inside the original conversation with the blue mug explicitly attached. fal handles the actual generation and editing.
8. **agent.test.js** replaces the network in a test with predictable replies. It checks the actual SDK's request and response handling without spending credits. It cannot tell you whether a model generated the right mug.

## Four identifiers to remember

| Identifier | Purpose |
| --- | --- |
| Conversation ID | Keeps the entire chat together. |
| Response ID | Tracks one job while it runs or waits for answers. |
| Artifact ID | Identifies the exact result to edit. |
| Idempotency key | Tells fal that a retried create or answer is the same action. |

## Review practice

Demonstrate a first image, a follow-up edit and a reopened chat. Explain why a missing key leads to clearly labelled samples. Explain why you kept the first version local and what you would change before letting strangers spend credits. Review the write-up in your own words and describe your actual live test results.
