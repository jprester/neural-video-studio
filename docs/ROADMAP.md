# Roadmap

**Current route, 8–10 December 2026:** the 3D previs is the source of choreography, camera and cut; HappyWan's edit task (OpenRouter or fal) renders it photoreal, shot by shot. Proven on a 76 s, 27-shot trio video cut on the beat (call-on-me-trio-v2). Next: a shareable video on the user's own track. See [HOSTED_RENDER.md](HOSTED_RENDER.md).

**Direction change, 6 December 2026:** focus on open models on rented GPUs, conditioned on exact render passes from the engine, with lighter reproducible-experiment rigor. M3's render passes (masks, depth, projected joints) are pulled forward as the control inputs. See [OPEN_MODELS.md](OPEN_MODELS.md). Milestones below are kept for history.

Current status: M1 validated. The original M2 mannequin experiment was no-go because Kling could not detect a complete upper body; its ordinary I2V output remains preserved. See docs/M2_EXPERIMENT.md.

The approved realistic-proxy experiment completed two one-shot Kling Motion Control jobs with zero retries. Procedural step-touch passes every numeric criterion and provisional visual review, supporting single-actor feasibility. Native Jumping Jacks passes numerically but fails visual acceptance because overhead hands are cropped. Human playback acceptance and single-actor repeatability remain unresolved; M3 stays deferred. See [controlled results](CONTROLLED_MOTION_RESULTS.md). The reference exports are documented in [realistic-proxy validation](REALISTIC_PROXY_VALIDATION.md).

The approved procedural repeatability follow-up is complete: two additional jobs, zero retries, $0.70 implied by provider units. All three takes retain strong pose/timing agreement, but only 1/3 passes the full numeric gate because new takes exceed the 120% lateral-travel ceiling (122.3499% and 120.0291%). All three pass provisional visual inspection; human playback remains pending. Preserve these failures, inspect lateral-scale sensitivity offline, then decide on a separately planned environment test. No automatic progression or additional spending. See [repeatability results](REPEATABILITY_EXPERIMENT.md).

Offline calibration is complete: six five-second clips, 900/900 confident essential detections, exact reproduction of original baseline joints, ideal 3D controls and seeded observation perturbations. Detector gain varies about 1.035–1.056 under unchanged world motion; body proportions also change normalized travel. Median scaling solves initialization sensitivity but is not universally more accurate. Original strict failures remain unchanged. [Calibration findings](LATERAL_CALIBRATION.md) and [studio-test draft](ENVIRONMENT_EXPERIMENT_DRAFT.md) describe the next offline keyframe work; no additional generation or M3 progression is authorized.

Studio keyframe conditioning has now been tested locally and in an approved two-image Fal experiment. Local single-init Z-Image did not preserve both identity and room. Fal Nano Banana 2 produced promising photorealistic combinations but failed performer scale/registration (roughly 95% body height and pelvis 75–77 pixels left / 30–31 pixels above target). Two image POSTs, zero retries; provider units imply $0.16 against the approved $0.20 cap. No video generation. Correct composition in a separately planned pass before any studio motion test; image approval is exhausted. See [keyframe results](STUDIO_KEYFRAMES.md).

The separately approved single-image composition correction also failed: body height fell to about 76.8%, horizontal pelvis offset overshot to +140.17 canonical pixels, while vertical offset improved to -19.28 pixels. One POST, zero retries; implied $0.08 against a $0.10 cap. No video or further generation. Preserve the result and investigate deterministic single-frame layout offline rather than continuing prompt-only retries. See [correction findings](STUDIO_CORRECTION.md). No approval carries forward.

## M1 — Local previsualization proof of concept
- Initialize frontend and CLI tooling. Build a simplified studio: floor, walls, windows, directional light; omit mirrors initially.
- Create/import one articulated humanoid. Implement an eight-beat step-touch motion, adjustable tempo (illustrative 126 BPM; use measured audio tempo later).
- Add fixed and gently moving perspective cameras. Minimal preview: play/pause, scrub, restart.
- Export exactly 150 frames for a 5-second 30fps shot, with frame indices 0–149. Use browser automation or an explicit canvas export interface; encode with FFmpeg H.264/yuv420p.
- Verify duration, frame count, resolution, grounded feet, no obvious joint discontinuities, output path and deterministic frame sampling. Add tests for timeline and animation evaluation.
- Start at 1280x720; support configurable resolution and FPS.

## M2 — Validate neural rendering early
- Use the same proxy clip and reference portrait to evaluate ordinary image-to-video against motion control (Kling via Fal, and optionally Wan Animate).
- Check provider's current supported inputs, pricing, aspect ratio and length before implementation.
- First try a single actor; a mannequin may not be reliably detected. If necessary use a more human-looking proxy, or explicitly supported skeletal conditioning.
- Score motion timing, identity, anatomy, camera adherence, background stability, usable seconds, cost and failure modes.
- Preserve raw takes, parameters and job metadata. Never assume models accept all render passes or guarantee exact motion.
- Go/no-go: expand only after a convincing single-actor result.

## M3 — Multiple actors and render passes
- Add reusable choreography primitives, formations, phase offsets, root motion and foot constraints.
- Render per-frame RGB, linear depth (document units and near/far), per-actor masks with stable IDs, projected 2D joints and optional skeleton videos.
- Test two actors before five; avoid overlap and mirrors until validated. Test independent character replacement/compositing only if whole-frame generation fails. Shadows and occlusion are hard.
- Keep render passes aligned to identical cameras, timestamps and resolutions.

## M4 — Local image assets
- Integrate user's local image model through a provider adapter.
- Generate floor/wall textures and references on demand, cache with prompts, seeds, model IDs and settings. Separate color textures from normal/roughness maps.
- Reuse material assets across shots; preserve lighting and geometry rather than asking AI to invent everything.

## M5 — Production pipeline
- Declarative multi-shot definitions, audio beat analysis, explicit source time offsets, selective rerenders, local job manifest, FFmpeg assembly and color matching.
- Keep preview rendering and final neural rendering independent. Store cost and quality metrics.
- Add UI only for frequent inspection and control workflows.

## Acceptance
Each milestone ends with a playable artifact, a documented reproduction command, tests and known limitations. Never spend money until explicitly authorized.
