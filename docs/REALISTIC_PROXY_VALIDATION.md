# Realistic humanoid proxy — local validation, 2026-12-06

Implemented and locally validated textured/skinned FBX and GLB loading, canonical bone mapping, native clip sampling, procedural skeletal choreography, ground-truth joint export, local pose preflight and motion evaluation. The original mannequin, prototype UI, M2 failure records and ordinary I2V baseline are preserved. **No additional paid generation was submitted. Neural motion-transfer validation remains pending a new approved plan and budget.**

## References and framing decision

The selected character is the user-supplied Mixamo `jeniffer.fbx`. `Female Dance Pose.fbx` proved static; the user approved `Jumping Jacks.fbx` as the native exercise substitute. It loops at its native approximately 1.066667-second cadence. Custom step-touch uses the original eight-beat choreography at 126 BPM.

The common-camera pair uses identical studio geometry, lighting, character scale and stationary perspective camera. Its overhead-arm envelope makes the step-touch smaller than the requested framing band. The user explicitly chose to preserve this pair and add a separate tighter procedural reference for a future motion-control test.

All three final videos are **5.000 seconds, 1280×720, 30 FPS, 150 frames (0–149), H.264/yuv420p**. Full-frame pose analysis decoded the encoded MP4, not merely the original PNGs.

| Reference | Person detection | All 12 essential joints confident | Height occupancy | Local skeletal checks |
| --- | --- | --- | --- | --- |
| Native Jumping Jacks, common camera | 150/150 | 150/150 | 68.7–80.5% | Pass |
| Procedural step-touch, common camera | 150/150 | 150/150 | 68.9–69.7% | Pass |
| Procedural step-touch, tighter camera | 150/150 | 150/150 | **82.6–83.7%** | Pass |

The tighter reference intentionally changes camera position/target to fit procedural motion alone. It is not presented as the same-camera control. Both common-camera and tight artifacts remain available.

## Review artifacts

Common-camera run:

`../../videos/neural-video-studio/realistic-2026-12-06T14-32-17-930Z-5e47016b/`

- [Native / procedural comparison](../../../videos/neural-video-studio/realistic-2026-12-06T14-32-17-930Z-5e47016b/references-comparison.mp4): native LEFT, procedural RIGHT.
- `native/reference.mp4`, `procedural/reference.mp4`: original reference exports.
- `native/pose-2026-12-06T14-33-48-875Z-4cae9b44/`: native diagnostics.
- `procedural/pose-2026-12-06T14-33-59-615Z-cfbb5990/`: procedural diagnostics.
- `references-contact.png`, `validation.json`, `REPORT.md`: synchronized contact sheet, machine-readable summary and report.

Tighter reference run:

`../../videos/neural-video-studio/realistic-2026-12-06T14-39-16-604Z-9be1d411/`

- [Tighter step-touch](../../../videos/neural-video-studio/realistic-2026-12-06T14-39-16-604Z-9be1d411/procedural/reference.mp4).
- [Skeleton overlay](../../../videos/neural-video-studio/realistic-2026-12-06T14-39-16-604Z-9be1d411/procedural/pose-2026-12-06T14-41-32-586Z-385a5038/skeleton-overlay.mp4): green = confident local detection; cyan = projected scene bones.
- `procedural/pose-2026-12-06T14-41-32-586Z-385a5038/`: per-frame landmarks, metrics, original/overlay comparison, contact sheet and per-joint failure report.

Every shot also has RGB frames, `ground-truth.json`, media metadata and deterministic PNG hashes. World joints use meters/Y-up; image joints use normalized top-left coordinates with projected NDC depth. Procedural support contacts come directly from the choreography targets.

## Skeletal and detector findings

All three clips have zero out-of-frame joint samples, no mesh-floor penetration and invariant arm/leg lengths to numerical precision. Maximum joint speed is 4.08 m/s for native exercise and 1.38 m/s for step-touch. The basic joint-angle screens passed. These checks cover sampled knee/elbow angles, reachable limb lengths, discontinuity speed and floor bounds; they are not a complete physiological joint-limit model or physics simulation.

Procedural support-foot horizontal speed is effectively zero (below 0.000001 m/s). RGB-estimated contact agreement is approximately 87–89%, even on that known reference: the detector and image-only contact heuristic have an error floor. Native contact is inferred from ankle height/velocity, not measured force or authored foot-lock events, and flags some stance drift (roughly 0.035 m/s left, 0.158 m/s right in the inferred intervals). Keep that visible in the metrics; do not treat native foot locking or RGB contact as exact.

MediaPipe used the local full model, CPU/WASM, VIDEO mode, one pose, detector/presence/tracking thresholds 0.5. Landmark confidence is `min(visibility, presence)`, threshold 0.5. Reference screening requires >=98% detection, >=95% complete essential landmark sets, no >2.5 cm penetration, limb-length range <2%, knee interior angle >=15°, and maximum sampled joint speed <12 m/s. All shoulders, elbows, wrists, hips, knees and ankles passed at every frame. All 33 detector landmarks and confidence values are saved.

Inspected synchronized contact sheets plus full-resolution body/overlay frames for both motions and the tighter reference. Bodies and feet remain visible; detected and projected skeletons align closely; studio geometry stays stable. Target identity, generated anatomy quality and background stability still need separate review after any future neural generation.

## Motion evaluator

The evaluator uses presentation timestamps and interpolates reference joints rather than comparing integer frame numbers across different FPS. It aspect-corrects image coordinates, removes pelvis/framing offset, normalizes by torso length, and reports both raw torso-normalized error and per-limb proportion-adjusted error. Lateral pelvis translation is retained as a separate metric. It does not mirror poses to conceal left/right errors.

It also reports 2D elbow/knee angle differences, threshold-based kinematic onset delay, a ±1 second phase-lag search, lateral travel amplitude/correlation, and estimated contact/sliding. Missing or low-confidence data remains null/excluded, with per-joint unreliable-frame lists and unmatched timestamp counts. Estimated detector world landmarks are saved, but projected 2D comparisons are the primary score; no claim of accurate monocular 3D reconstruction is made. Periodic-motion lag can be ambiguous, and kinematic onset can precede the visually obvious start of a routine.

| Evaluation | Proportion-adjusted joint error (torso lengths) | Mean 2D angle deviation |
| --- | --- | --- |
| Detected native reference vs scene truth | 0.0237 | 2.72° |
| Detected common-camera procedural reference vs truth | 0.0212 | 2.68° |
| Detected tighter procedural reference vs truth | 0.0207 | 2.42° |
| Preserved ordinary I2V baseline vs new procedural target | 0.1204 | 20.39° |

The old I2V baseline was analyzed under the new common run's `existing-baseline/pose-2026-12-06T14-34-09-909Z-777e408f/`; its original bytes/metadata remain unchanged. It shows roughly 27% of the reference's normalized lateral travel amplitude and poor lateral correlation. This is a retrospective evaluator demonstration against a new skeleton/camera, **not** a newly controlled generation experiment or a motion-control result. Native/procedural reference self-comparisons establish the detector's residual error rather than asserting zero-error tracking.

## Reproduce and tests

See README for setup/model download and CLI details. From the repository root:

```sh
yarn install --frozen-lockfile
yarn build
yarn test
yarn check:preview
yarn check:experiment
yarn export:realistic
yarn pose:analyze --role reference --video RUN/native/reference.mp4 --truth RUN/native/ground-truth.json
yarn pose:analyze --role reference --video RUN/procedural/reference.mp4 --truth RUN/procedural/ground-truth.json
yarn report:realistic RUN
yarn export:realistic --mode procedural
yarn pose:analyze --role reference --video TIGHT_RUN/procedural/reference.mp4 --truth TIGHT_RUN/procedural/ground-truth.json
```

Replace RUN/TIGHT_RUN with the directories printed by export. Runtime needs Node, Yarn, local Chrome/Playwright Chromium and FFmpeg/ffprobe. Blender is optional for inspection/GLB conversion; the renderer loads FBX directly. [Asset provenance](ASSET_PROVENANCE.md) documents sources, conversion, format limitations and the derived GLB smoke test.

Build and all **17 tests pass**. Preserved preview and offline experiment checks pass. The textured GLB smoke check passed native/procedural rendering and reverse seeks. Exports verify exact media properties and pixel hashes at out-of-order recaptures of frames 0, 37 and 149. Tests cover ambiguous mappings, limb IK, repeat/reverse native sampling, mismatched FPS, known delay recovery, proportion adjustment and unreliable landmarks. Pixel identity is validated in the same browser/GPU environment, not promised across different hardware.

## Gate for the next paid test

The tighter procedural clip passes local detection, skeletal and requested framing screens. The common pair is retained as the comparison control, with its documented framing difference. MediaPipe screening is not a guarantee of Kling's proprietary detector accepting either clip. No old budget approval rolls forward: a new experiment plan and explicit budget approval are required before additional paid generation. Multiple actors and M3 remain deferred until single-character motion transfer is demonstrated.
