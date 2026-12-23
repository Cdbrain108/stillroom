# Stillroom handoff for Antigravity

Open previews/Chat-preview.html first. It automatically plays a 12-second sample with the original Pip mascot and seeded conversations. Refresh to replay. Open previews/Stillroom-preview.html for the landing page. Both files work offline. Pip-demo.mp4 is a short UI recording, not a generated video or a submission walkthrough.

## Source of truth

Edit the app in this folder. The standalone previews are snapshots, not production pages. Use Node 22.22 or newer and npm ci. Leave FAL_KEY empty for sample mode. Run npm test for the project tests and npm start for the app when authorized. Check the actual server URL printed by Node. Sign-in is conditional on the server credentials. Configure credentials locally to inspect the sign-in flow. Do not add secrets to public files, the archive or version control.

## Polish brief

Keep the warm ivory, dark teal and orange palette and the custom S mark. Preserve keyboard navigation and reduced motion. Review the experience on a small phone, tablet and desktop.

- /login uses a server form. The first visit to / shows a skippable introduction. The hero transitions into a mug comparison, followed by six models and six sample images. See public/welcome.html, welcome.css and welcome.js.
- /studio uses public/index.html, app.js, style.css and studio.css. Gallery prompts arrive as editable drafts. Never submit them automatically. Keep search, local history, file upload, HTTPS references, model selection, aspect ratio and Edit this.
- Pip is an original SVG in public/pip.svg. Keep the character hanging from the frame, swinging, kicking, glancing at a wristwatch and blinking. The timer measures elapsed wall time. Do not invent completion percentages. The animation stays mounted while progress changes. Stop it on success, cancellation or error. Do not add the demo delay to the live app.
- Retain exactly the six approved image endpoints in agent.js, server-only credentials, access checks and queue resume logic. No video generation. Do not call paid services during polishing. Test with mocks.
- Review contrast, small-screen overflow, sidebar behavior, loading and error states, long prompts, refresh during polling, and switching chats while busy. Keep draft content escaped. Report changes and remaining gaps.

## Verification scope

Desktop and mobile visual checks used local files and mocked endpoints. The chat recording uses offline presets. Real login, hosted deployment, live requests and the full server test suite were not verified in this pass. The original PDF is historical. Its video and upload roadmap differs from the current image-only implementation. Update the write-up before submission. Do not deploy the previews as the studio.
