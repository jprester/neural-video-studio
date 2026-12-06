# Offline lateral-travel calibration — 6 December 2026

Completed without paid API calls. The original strict repeatability result remains **1/3 passes**; all earlier plans and scores are preserved.

- [Complete report](../../../videos/neural-video-studio/lateral-calibration-2026-12-06T17-17-58-766Z-fb08a953/REPORT.md)
- [Five-second six-panel comparison](../../../videos/neural-video-studio/lateral-calibration-2026-12-06T17-17-58-766Z-fb08a953/calibration-comparison.mp4)
- [Machine-readable summary](../../../videos/neural-video-studio/lateral-calibration-2026-12-06T17-17-58-766Z-fb08a953/calibration-summary.json)
- [Studio composition proxy](../../../videos/neural-video-studio/lateral-calibration-2026-12-06T17-17-58-766Z-fb08a953/studio-composition-target.png)
- [Camera, layout anchors and lights](../../../videos/neural-video-studio/lateral-calibration-2026-12-06T17-17-58-766Z-fb08a953/studio-composition.json)

## Findings

Six deterministic Jeniffer controls were rendered with the existing scene and tight procedural camera, then analyzed with the unchanged local detector. All are 5.000 seconds, 1280×720, 30 FPS, 150 frames, H.264/yuv420p. All 900 frames have confident essential landmarks and no image-bound flags. Baseline world/projected joints exactly match the original export; reverse-seek pixel checks pass.

| Control | Known world travel / baseline | Ideal normalized travel / baseline | Detected normalized travel / baseline |
| --- | --- | --- | --- |
| Baseline | 1.000 | 1.0000 | 1.0347 |
| Wider framing, zoom 0.8 | 1.000 | 1.0000 | 1.0561 |
| Camera/target offset 0.25 m | 1.000 | 1.0000 | 1.0518 |
| Root travel +25% | 1.250 | 1.2500 | 1.3031 |
| Spine offsets ×0.85 | 1.000 | 1.1143 | 1.1301 |
| Static pose | 0.000 | 0.0000 | 0.0047 |

The torso-normalized metric measures body-relative projected travel. A shorter torso changes that quantity even with identical physical travel; it is not an anatomy-invariant estimate in meters. The static detector produces small jitter, and its ratio against zero-motion truth is undefined rather than infinite.

Ideal projected-joint controls separate mathematics from detection. A 15% first-frame torso underestimate produces a false 17.65% travel increase; median scaling removes this specific error. However, median normalization increases the rendered baseline bias from 3.47% to 4.98%, so it is not a universal correction. With 20 fixed seeds, bounded ±2 pixel hip/shoulder noise yields first-torso ratios 0.9885–1.0269; ±6 pixels yields 0.9905–1.0958. These are fixture sensitivity ranges, not MediaPipe confidence intervals. Dropping motion peaks gives an apparently perfect ratio with only 70% valid frames and 79.7% reference-amplitude coverage.

The prior take's 0.029 percentage-point threshold overrun is smaller than these controlled sensitivities, so its practical importance is uncertain. Its preregistered failure remains. Do not divide photorealistic Kling measurements by a Mixamo bias factor or choose a replacement metric because it makes old takes pass.

## Prospective measurement guidance

Retain the original gate when reporting historical results. For future experiments, preregister projected hip travel, first/median torso scale, normalized travel, confidence/valid coverage and extrema coverage separately. Treat missing peaks or weak reference travel as inconclusive. Use a static control to expose jitter. Camera/body-scale assumptions are needed before interpreting image motion as physical travel.

An environment-feasibility test can be prepared separately with a fixed camera and the successful step-touch. It must not be presented as demonstrated repeatability or exact scene reconstruction. See the [studio-test draft](ENVIRONMENT_EXPERIMENT_DRAFT.md).

## Reproduce and provenance

```sh
node --import tsx scripts/calibrate-lateral.ts run
node --import tsx scripts/report-lateral-calibration.ts /absolute/calibration-directory
```

The actual read-only protocol SHA-256 is `48a17d26a952dd2c95bde59f8f96d21f36993849ffd01de3c3e7edb78299ef84`. It pins source code, source FBX, copied camera/truth and detector model. Reports record additional reporting-code and artifact hashes. RGB frames, world/projected truth, all landmarks, overlays, comparisons and contact sheets remain outside the repository. No existing renderer, choreography, evaluator, package or provider code was changed. The new capture page is a local headless diagnostic.

All **31 tests** and the production build pass. New tests verify known 3D projection/travel changes, frame-scale bias, missing peaks, static/empty tracks and deterministic noise. Earlier immutable plans still verify. These controls characterize one fixture, not a population-wide detector error distribution or calibrated perceptual tolerance.
