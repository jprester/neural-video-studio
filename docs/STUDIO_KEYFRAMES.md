# Studio keyframe conditioning — 6 December 2026

The approved Fal image test helped with photorealistic instructor/environment conditioning, but **0/2 images pass the strict composition gate**. Preserve these results and correct framing before a studio video experiment. No new video jobs ran; the prior motion repeatability result remains 1/3.

## Local capability screen

[Local report and images](../../../videos/neural-video-studio/studio-keyframes-2026-12-06T17-39-12-837Z-9b4511c3/REPORT.md).

The installed `img`/mflux 0.24.0 Z-Image Turbo tool accepts one initialization image; this tested mode has no independent identity/composition references or mask. The existing 4-bit snapshot was used with downloads disabled, 1280×720, 9 steps and seed 61124. Three bounded attempts:

| Init reference | Strength | Result |
| --- | --- | --- |
| Approved instructor | 0.75 | Instructor largely retained; requested studio absent; original oversized/centered framing remains |
| Approved instructor | 0.45 | Some floor appears; windows/layout missing; face changes more; framing remains incorrect |
| Studio proxy | 0.55 | Layout/pose close; synthetic appearance and wrong performer/outfit |

All three candidates had confident essential landmarks, but none met the combined requirements. This is a bounded capability screen, not proof that every local technique fails. No new weights were downloaded or paid calls made in this phase.

## Approved Fal experiment

[Sealed plan](../../../videos/neural-video-studio/fal-studio-keyframes-2026-12-06T17-48-45-909Z-732a56f6/PLAN.md) · [Full report](../../../videos/neural-video-studio/fal-studio-keyframes-2026-12-06T17-48-45-909Z-732a56f6/REPORT.md) · [Machine-readable review](../../../videos/neural-video-studio/fal-studio-keyframes-2026-12-06T17-48-45-909Z-732a56f6/review-summary.json).

Plan SHA-256: `500cb0b89882af18949d8b12e6a3d498b087c465fef58f56a6ad42efb1cefcfa`.

Endpoint `fal-ai/nano-banana-2/edit`, one image per request, seeds 61124/61125, 1K, nominal 16:9, PNG, minimal thinking, no web/image search, no retries/fallbacks. Both received the exact composition proxy first and exact approved instructor second. User explicitly approved **$0.20 maximum**, with **$0.16 estimated**; two generation POSTs completed and each result reports one billable unit, implying $0.08 each / $0.16 total. Invoice billing was not independently reconciled. The image approval is exhausted; it authorizes no video or correction jobs.

| Candidate | Adjusted static joint error | Essential joints | Pelvis x/y offset on 1280×720 target | Strict image gate |
| --- | --- | --- | --- | --- |
| [61124](../../../videos/neural-video-studio/fal-studio-keyframes-2026-12-06T17-48-45-909Z-732a56f6/studio-61124/raw.png) | 0.0524 | 12/12 | -76.53 / -30.32 px | fail |
| [61125](../../../videos/neural-video-studio/fal-studio-keyframes-2026-12-06T17-48-45-909Z-732a56f6/studio-61125/raw.png) | 0.0563 | 12/12 | -75.40 / -30.69 px | fail |

The registered pelvis limit was ±3% per axis: ±38.4 x / ±21.6 y pixels. Both exceed both limits. Full bodies are visible, but approximate RGB silhouette height is about 95% rather than the sealed 80–85% target. The anatomy/pose shape can therefore look plausible while position/scale remains wrong. Pose landmark span (about 83.5–84.6%), visible silhouette height and the proxy's projected 3D bounding-box envelope (83.7% at frame 0) are different measurements and must not be interchanged. Approximate silhouette bounds are explicitly labeled, not segmentation-derived.

Both images look substantially more photographic and retain recognizable instructor/outfit features, with convincing windowed studios and wood floors. These are provisional assistant RGB observations, not biometric identity verification. They largely retain the full-body identity reference's framing despite instructions to use proxy composition. Room-anchor matching remains unvalidated; reference overlays alone are not detected correspondences. Baseboard/material and lighting/shadow appearance also differ between samples. No generated image has human approval as a video input.

Native outputs are **1376×768 PNG**, about 0.78% wider in aspect ratio than exact 16:9; no silent crop or resizing was applied. Normalized coordinates are reported on the canonical canvas, with raw dimensions retained. The static detector was reset between unrelated images to avoid tracking carryover. No motion/onset/phase/foot-contact inference is made from these stills.

## Preserved evidence and next step

Exact snapshots, prompts/settings, seeds, local model revision/files/versions, console logs and mflux metadata are preserved. Fal inputs, approval, queue/status/result responses, available HTTP metadata, IDs, raw image hashes/dimensions and untouched PNGs remain external. Each run has pose/layout overlays, contact sheets, separate visual review, report and artifact hashes. Credentials remain outside source/frontend. Raw Fal SHA-256 values:

- 61124: `bcfc3b75152e2a5a3aa9e341fdaaa848f36be36f521b0baaddd60c368821f953`.
- 61125: `42552c3de06fc19825a9e7a9ee6a229d99810f21207f8da575c71ad81a177d9d`.

Next, plan a bounded composition-correction pass: preserve the promising room/identity, prioritize proxy pose/position/scale, and test a tighter identity crop or annotated target instead of supplying a competing full-body layout. This is a prospective hypothesis, not a proven fix. A new paid plan/budget is required; no automatic continuation to video, camera motion, multiple actors or M3.

## Reproduce

README documents local generation and Fal plan/collection commands. For completed packs:

```sh
node --import tsx scripts/check-studio-keyframes.ts /absolute/image-test-directory
node --import tsx scripts/report-studio-keyframes.ts /absolute/image-test-directory
```

The dataset-specific `finalize-studio-keyframe-review.ts local|fal DIRECTORY` restores only the recorded provisional observations for these exact hashes; it is not an automatic visual scorer. Current build and all **35 tests pass**, including image budget, reference order, search/resolution/generation count and stale-approval guards. Earlier immutable plans and core evaluator remain unchanged.
