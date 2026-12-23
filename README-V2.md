# Stillroom V2 · From a still to a short film

**Product proposal.** V1 handles still images. Video requires separate model access, pricing and permissions. This document describes future work.

## The first experience

A creator uploads a perfume bottle and asks for a 12-second vertical launch film. The agent keeps the label, bottle shape and amber palette consistent. It asks one question if the direction is unclear, such as “Should this feel like a quiet morning or a dramatic evening?” The creator can choose, type an alternative or let the agent decide.

The first response is an editable script, shot list and a proposed budget. The creator can refine the story before paying for any media. Existing reference images can stand in for storyboard frames. Newly generated stills carry their own estimate.

| Time | Storyboard and script | Motion after approval |
| --- | --- | --- |
| 00:00–00:03 | A stripe of sunlight reaches the amber glass. No voiceover. | Slow push toward the bottle. |
| 00:03–00:08 | A close-up catches the reflection. “The warmth of a late afternoon.” | Light moves across the glass while the label stays fixed. |
| 00:08–00:12 | The approved product photo and brand line fill the frame. | Hold the product still and fade in editable type. |

Before rendering, play these frames as a timed preview with draft captions and optional narration. Let the creator replace one frame, move a cut or approve just the middle shot.

## Release order

### 1. Script, storyboard and spend controls

- Turn a natural-language brief into a script with audience, duration, aspect ratio, shot boundaries and optional voiceover. Preserve quoted text and explicit exclusions. Show changed lines when rewriting.
- Offer reusable skills for product lighting, portrait continuity, shot planning, script shortening and caption timing. Each skill is an editable prompt template with named inputs, example output and a version. Save recipes per project.
- Reuse approved stills and references. Generate lower-cost drafts only after showing a separate estimate for stills. Lock identity, palette, packaging and typography across shots.
- Quote selected shots using current provider rates, duration, resolution, audio and variant count. Show estimated, reserved and actual spend separately. If pricing is unavailable, block paid rendering until a reliable quote is available.
- Bind approval to the exact shot revisions, quote expiry and budget ceiling. Reconfirm changed shots or higher spend. Routine script edits and rearranging existing frames need no paid approval.

### 2. Render selected shots

Keep chat on the left, a large preview in the center and the timeline underneath. On mobile, switch between preview and timeline with a persistent cost summary. Offer one short test clip before committing to a full sequence.

Inside each clip’s aspect ratio, animate a subtle sweep of light over its approved still. Show queued, rendering, assembling or failed from job state. Display **elapsed render time** separately from **clip duration**. Show an ETA only when backed by reliable observations. Respect reduced motion.

Persist job IDs and use idempotent submissions. Reopening a project reconnects to running jobs. Cancellation explains any charge already incurred. A failed shot can be retried independently after reconciling its billing status.

### 3. Timestamp edits and version history

For “At 00:06, cool the reflection but keep the label,” highlight the 00:03–00:08 shot. Offer a precise interval when supported. Otherwise explain that the provider must regenerate the full five-second shot. Show the affected duration and incremental estimate first.

Keep the old take available for comparison. Reuse surrounding clips, audio and overlays. Check continuity at both cuts and let the creator restore a prior version. Caption changes, trims and transitions should use the local compositor whenever possible.

### 4. Delivery and collaboration

Export a draft or master with captions and aspect-ratio variants. Add access-controlled project storage, expiring review links, timestamp comments and deletion controls. Track which references, prompts, model settings and approvals produced each version.

## Release checks

- A user can watch a complete timed storyboard before any video request.
- No paid job starts with an expired quote, missing approval or insufficient budget.
- Changing the reflection at 00:06 leaves the opening and closing clip IDs intact.
- Refreshing mid-render resumes observation without creating a second charge.
- Rejected takes remain reversible. The project displays actual spend or clearly marks reconciliation as pending.

Measure time to first storyboard, the share of changes made before video rendering, cost per accepted second, and duplicate paid jobs. Start with one video provider and a short sequence before expanding model choice.
