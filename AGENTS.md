# Agent instructions

Read README.md and docs/ROADMAP.md before implementing. This is a local, code-first production framework, not a full video editor.

- Use React, Vite, TypeScript, Three.js and Yarn. Use Node scripts for export and provider calls; FFmpeg for encoding. Use strict TypeScript.
- Keep engine, scene, actors, animation, camera, timeline, rendering, provider and UI modules separate. Start small; do not build speculative abstractions.
- Treat time in seconds as canonical; use integer frame indices for deterministic rendering (t = frame/fps). The preview and export must evaluate the same scene at the same time. Do not rely on requestAnimationFrame for offline stepping.
- Use reusable rigged GLB assets if available, otherwise build a simple articulated human-proportioned proxy procedurally. Keep feet grounded and motion plausible. Do not download assets of uncertain license; document provenance.
- Store heavy assets and rendered media outside the repository. Never commit secrets or API keys.
- Do not send paid generation requests without explicit budget authorization. Start with a manual motion-transfer test or dry-run provider adapter.
- Local image generation should be an optional adapter; discover the user's existing endpoint/settings before assuming ComfyUI or another service.
- Use original choreography and fictional adult performers. Reuse approved references when provided. Do not assume their paths or copy an existing music video's shots.
- Validate each milestone with reproducible commands, tests, rendered preview inspection and a short report. Update README with actual setup/run instructions.
- No database, Docker, auth, cloud deployment, full editor or complex multi-actor compositing until the initial motion-transfer experiment succeeds.
