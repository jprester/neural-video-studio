# Controlled realistic motion-transfer results — 6 December 2026

The approved two-generation experiment supports procedural single-actor feasibility in one take. Both outputs passed the sealed numeric criteria. Procedural step-touch also passed provisional visual inspection; native Jumping Jacks failed visual acceptance because overhead hands are cropped. Human playback acceptance is pending. Reliability across repeated generations is untested; M3 and multiple actors remain deferred.

The sealed plan, exact input snapshots, ground truth, raw outputs, provider metadata, detector landmarks, metrics and review media are preserved outside the repository:

- [Concise experiment report](../../../videos/neural-video-studio/controlled-motion-2026-12-06T16-12-07-865Z-2d757db3/review/REPORT.md)
- [Detailed evidence and limitations](../../../videos/neural-video-studio/controlled-motion-2026-12-06T16-12-07-865Z-2d757db3/review/DETAILED_REPORT.md)
- [Procedural reference / generated](../../../videos/neural-video-studio/controlled-motion-2026-12-06T16-12-07-865Z-2d757db3/review/procedural-step-touch-reference-vs-generated.mp4)
- [Native reference / generated](../../../videos/neural-video-studio/controlled-motion-2026-12-06T16-12-07-865Z-2d757db3/review/native-jumping-jacks-reference-vs-generated.mp4)
- [Procedural reference / historical I2V / motion control](../../../videos/neural-video-studio/controlled-motion-2026-12-06T16-12-07-865Z-2d757db3/review/procedural-reference-i2v-motion-control.mp4)

## Measurements

| Metric | Native | Procedural | Historical I2V |
| --- | --- | --- | --- |
| Proportion-adjusted joint error, torso lengths | 0.0989 | 0.0246 | 0.1222 |
| Mean 2D joint-angle error | 6.23° | 4.64° | 20.08° |
| Motion onset delay | ~0 ms | -33 ms | +183 ms |
| Best phase lag | -67 ms | -67 ms | -733 ms |
| Lateral movement correlation | 0.871 | 0.981 | -0.160 |
| Lateral travel / reference | 119.3%* | 112.9% | 26.9% |
| Confident essential landmarks, frames | 100% | 100% | 100% |

*Native root travel is too small for a meaningful amplitude-ratio gate. Phase lag is a cyclic alignment diagnostic, not causal latency. Raw joint errors and confidence distributions are retained in machine-readable metrics. Native hands leave the image in 15/150 frames despite high landmark confidence, so detector success does not imply visibility or visual acceptance. Foot contact and sliding remain approximate image-based diagnostics.

Procedural adjusted joint error is 79.9% lower than historical I2V, but this is a retrospective comparison: the baseline used Kling 2.6 Pro I2V, a different prompt, no video conditioning and 24 FPS. The new tests use Kling 2.6 Standard Motion Control and validated realistic references. Native and procedural also differ in motion, cadence and framing. Both baseline and procedural output were evaluated against the same tight procedural ground truth; differences cannot isolate a single causal variable.

## Execution and validation

The exact approved plan SHA-256 is `24014ce1e987b5551feac09fab85c9d23f8771cc56f75dfa774a384e07b02652`. Exactly two generation POSTs ran, one per reference, with zero retries or fallback endpoints. Five billable units per output at $0.07/s imply $0.35 each / $0.70 total against the approved $1 cap. Invoice reconciliation remains unavailable. No additional jobs are authorized.

Both untouched outputs are 5.000 seconds, 1280×720, 30 FPS, 150 frames, H.264/yuv420p. The pinned local detector evaluated every generated frame and all 121 baseline frames. Review artifacts include skeleton overlays, synchronized comparisons, contact sheets, quantitative summaries and a separate provisional visual scorecard. The sealed plan and input/evaluator hashes verify unchanged. Strict TypeScript/build and all 21 tests pass.

The runner and evaluation commands are documented in [README](../README.md). Preserve this experiment; any later repeatability experiment requires a new plan and budget authorization.
