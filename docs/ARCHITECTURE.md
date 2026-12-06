# Architecture

Scene + actors + animation + camera + timeline -> deterministic render passes -> optional neural provider -> editorial assembly.

The production definition is the source of truth. UI is just a preview/inspection surface. A frame renderer evaluates pure time-dependent state, producing aligned images and metadata. Provider adapters consume only their supported inputs and return job status/results; the core must not depend on any specific model.

Suggested module boundaries:
- engine: scene lifecycle and deterministic evaluation
- scenes: environment factories
- characters: rigs and assets
- animation: movement clips and blending
- choreography: actor placement and timed actions
- cinematography: camera definitions and evaluation
- timeline: frame/beat conversion and shot ranges
- rendering: capture and render passes
- providers: local texture generation and optional remote video
- ui: preview controls
- scripts: CLI capture, encoding and inspection
- productions: versioned production configurations

Use a single coordinate convention (Y up, meters), document the forward direction of actor rigs and use seconds for time. Keep scene evaluation independent from wall-clock playback.

The realistic-proxy path is separate from the M1 mannequin. `characters/skinned.ts` loads FBX/GLB assets and snapshots rest transforms; `characters/boneMap.ts` maps source bones to anatomical joints. `animation/skinnedMotion.ts` evaluates native Three.js interpolants directly at absolute seconds or applies world-space two-bone IK. Direct track sampling avoids AnimationMixer property-cache dependence after bind-pose resets.

`rendering/realistic.ts` samples the complete motion envelope before choosing a fixed camera, then emits RGB and world/projected joint samples for the same integer frame. `export-realistic.ts` verifies MP4 encoding and out-of-order recapture. Heavy assets are served only from the explicit local asset root in the Vite development server; no raw assets enter the production bundle.

`evaluation/posePage.ts` performs local CPU/WASM pose detection. `analyze-pose.ts` decodes every frame, retains actual presentation timestamps and distinguishes reference screening from generated-candidate evaluation. `evaluation/metrics.ts` handles interpolation, confidence filtering, scale/proportion normalization, timing, lateral travel and contact diagnostics. Reference world coordinates are ground truth; MediaPipe world coordinates and RGB contact are estimates. Reports keep local pose screening, framing acceptance, visual review and paid-generation authorization separate.
