# Stillroom V2 · From a still to a short film

**Product proposal.** V1 handles still images. Video requires separate model access, pricing and permissions. This document describes future work.

[Back to Stillroom](README.md) · [One-page write-up](Stillroom-Writeup.pdf)

## 1. Video from an approved still

First, let a creator watch and revise a timed storyboard without paying for video. The first paid release needs video access, a budget ceiling and recoverable source files.

### The first experience

A creator uploads a perfume bottle and asks for a 12-second vertical launch film. The creator marks the label, bottle shape and amber palette as details to preserve. Each take appears beside the reference for a continuity check. The agent asks one question if the direction is unclear, such as “Should this feel like a quiet morning or a dramatic evening?” The creator can choose, type an alternative or let the agent decide.

Start with a prompt and one or more photos. The first response includes an editable script, a shot list and a proposed budget. Show the price before generating 5–10 keyframes for the characters, illustrations, lighting and overall look. Let the creator revise and approve these frames before using them as video references. For a long film, plan short clips against those references and assemble the approved clips on a timeline. The creator can refine the story before paying for any media. Existing reference images can stand in for storyboard frames. Newly generated stills carry their own estimate.

| Time | Storyboard and script | Motion after approval |
| --- | --- | --- |
| 00:00–00:03 | A stripe of sunlight reaches the amber glass. No voiceover. | Slow push toward the bottle. |
| 00:03–00:08 | A close-up catches the reflection. “The warmth of a late afternoon.” | Light moves across the glass while the label stays fixed. |
| 00:08–00:12 | The approved product photo and brand line fill the frame. | Hold the product still and fade in editable type. |

Before rendering, play these frames as a timed preview with draft captions and optional narration. Let the creator replace one frame, move a cut or approve just the middle shot.

### From brief to preview

- Turn a natural-language brief into a script with audience, duration, aspect ratio, shot boundaries and optional voiceover. Preserve quoted text and explicit exclusions. Show changed lines when rewriting.
- Reuse approved stills and references. Generate lower-cost drafts only after showing a separate estimate for stills. Lock identity, palette, packaging and typography across shots.

### Render selected shots

Keep chat on the left, a large preview in the center and the timeline underneath. On mobile, switch between preview and timeline with a persistent cost summary. Offer one short test clip before committing to a full sequence.

Inside each clip’s aspect ratio, animate a subtle sweep of light over its approved still. Show queued, rendering, assembling or failed from job state. Display **elapsed render time** separately from **clip duration**. Show an ETA only when backed by reliable observations. Respect reduced motion.

Persist job IDs and use idempotent submissions. Reopening a project reconnects to running jobs. Cancellation explains any charge already incurred. A failed shot can be retried independently after reconciling its billing status.

## 2. Cost previews and spending caps

V1 review checks creative direction only. V2 adds a separate cost summary before a paid request.

| Item | What the creator sees |
| --- | --- |
| Images | Estimated cost per output and total for the selected quantity, model and resolution. |
| Video | Price per billable second or clip, the equivalent per minute where meaningful, and the estimated cost of the chosen duration. |
| Revision | Cost of the affected shots, the revised project total and the remaining budget. |

For a 12-second film billed by the second, the estimate is 12 times the second rate. The equivalent minute rate is 60 times that rate. If only the five-second middle shot changes, quote those five seconds again. For fixed-length clips or minimum durations, show the actual billable units and any rounding. Keep render waiting time separate from output duration.

A shop owner should know what a revision will cost before approving it. Start with a project limit and one quote for the selected shots.

- Quote selected shots using current provider rates, duration, resolution, audio and variant count. Show estimated, reserved and actual spend separately. If pricing is unavailable, block paid rendering until a reliable quote is available.
- Bind approval to the exact shot revisions, quote expiry and budget ceiling. Reconfirm changed shots or higher spend. Routine script edits and rearranging existing frames need no paid approval.

## 3. Reliable media storage

V1 can retain a provider URL even when the image copy fails. In V2, store uploaded originals, generated images, edited versions, generated video clips and final exports as separate files linked to the same project. Each file should show **Saving**, **Backed up** or **Retry needed**.

- Verify that the stored object opens before confirming success. Retry interrupted copies without generating a new image.
- If a source expires, identify the missing file and offer a replacement upload. Preserve the last usable version.
- Reopen a project on a second device and verify that approved takes still play after the source links expire. Let the owner delete stored files.

## 4. Saved skills

For a ceramics catalogue, keep the camera angle, daylight direction, background, model and aspect ratio fixed. Ask for the new product photo and colour each time. Show what changed before submitting.

- Offer reusable skills for product lighting, portrait continuity, shot planning, script shortening and caption timing. Each skill is an editable prompt template with named inputs, example output and a version. Users can create, edit and save skills in their accounts. Offer built-in options for product photography, shot planning, video and voice-over. Start with the fal SDK’s skill support and verify that each account can access only its own private skills.

## 5. Region and timestamp edits

For stills, paint a mask over the background, preview the selection and compare the edit against the original. The current [GPT Image 2 Edit schema](https://fal.ai/models/openai/gpt-image-2/edit/api) accepts a mask. Keep the control hidden for [Nano Banana 2.1 Edit](https://fal.ai/models/google/nano-banana-2.1/edit/api) unless its schema adds mask support.

For “At 00:06, cool the reflection but keep the label,” highlight the 00:03–00:08 shot. Offer a precise interval when supported. Otherwise explain that the provider must regenerate the full five-second shot. Show the affected duration and incremental estimate first.

Keep the old take available for comparison. Reuse surrounding clips, audio and overlays. Check continuity at both cuts and let the creator restore a prior version. Caption changes, trims and transitions should use the local compositor whenever possible.

## Later releases · Delivery and collaboration

Export a draft or master with captions and aspect-ratio variants. Add access-controlled project storage, expiring review links, timestamp comments and deletion controls. Track which references, prompts, model settings and approvals produced each version.

Consider uploaded video references, generated audio and 3D product views after the first video workflow proves useful. Each needs separate model access, pricing and review controls.

## Release checks

- A user can watch a complete timed storyboard before any video request.
- No paid job starts with an expired quote, missing approval or insufficient budget.
- Changing the reflection at 00:06 leaves the opening and closing clip IDs intact.
- Refreshing mid-render resumes observation without creating a second charge.
- Rejected takes remain reversible. The project displays actual spend or clearly marks reconciliation as pending.

Measure time to first storyboard, the share of changes made before video rendering, cost per accepted second, and duplicate paid jobs. Start with one video provider and a short sequence before expanding model choice.
