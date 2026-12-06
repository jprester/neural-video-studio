# Procedural repeatability — prepared 6 December 2026

Status: **completed under explicit approval of the sealed plan and $1 cap**. Exactly two new generations, zero retries or fallbacks; provider units imply $0.70 (invoice not reconciled). The approval is exhausted.

[Full experiment report](../../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6/review/REPORT.md) · [Synchronized reference / original / repeat 2 / repeat 3](../../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6/review/reference-and-three-takes.mp4) · [Machine-readable results](../../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6/review/summary.json)

## Result

**The strict repeatability gate fails: 1/3 numeric passes.** Both repeats fail only the lateral-amplitude maximum; all other numeric criteria pass. Take 3 is marginally over the boundary and remains a failure without rounding or threshold changes.

| Take | Adjusted joint error | Mean angle error | Lateral correlation | Travel / reference | Numeric |
| --- | --- | --- | --- | --- | --- |
| Original | 0.0246 | 4.64° | 0.9807 | 112.8717% | pass |
| Repeat 2 | 0.0236 | 3.36° | 0.9804 | 122.3499% | fail |
| Repeat 3 | 0.0264 | 3.12° | 0.9803 | 120.0291% | fail |

All three have onset delay -33 ms, best cyclic phase lag -67 ms, 100% detection/essential confidence coverage and no missing, unreliable or off-image landmark flags across their 150 frames. All pass provisional sampled visual inspection (realism/identity/anatomy 4/5, background/camera 5/5); **human playback acceptance remains pending**. Fine hands, shoe softness and inferred contact/sliding remain limitations.

The new raw outputs are each exactly 5.000 seconds, 1280×720, 30 FPS, 150 frames, H.264/yuv420p. Raw SHA-256 values:

- Repeat 2: `1bab0536f66afca47a4b62bd6d531d39e738f4bdfbb28c215821a3231c5712b7`.
- Repeat 3: `2eecd430460e3592dc968c1ad2832d0c2cef59e52380c0b38a957837a20c97e7`.

Request IDs, complete available HTTP/provider responses, exact wire inputs, raw bytes, overlays, contact sheets, all-frame landmarks, metrics and review scores are preserved in the external experiment. Five billable units per new job imply $0.35 each. No exact decoded frames match between any pair of takes (0/150); this rules out exact duplicated frames, not stochastic dependence.

A labeled **post-hoc sensitivity diagnostic** confirms lateral scoring depends on detected torso scale: alternative median-torso ratios are about 1.159, 1.222 and 1.195. Take 3 crosses the threshold under that alternative, but its sealed score stays 1.200291 and fails. Neither normalization is calibrated as a perceptual/physical truth. Review scale sensitivity offline against known transformations before changing future criteria or paying for another experiment. This is strong repeated pose/timing agreement with imperfect travel control, not a broad motion-transfer collapse or a proof of reliability. M3 and environment generation remain deferred pending review and a separate plan.

[Review the exact immutable plan](../../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6/PLAN.md).

Plan SHA-256: `10b034de35c2f03a06d6bef2c1f41548a69bc90782f38673809b3fc506f30ba2`.

## Scope

Two additional five-second requests at the same Kling 2.6 Standard Motion Control endpoint, using the exact successful procedural step-touch motion video, burgundy instructor image and model configuration. No new native take, environment image, camera change, revised framing, seed field or prompt change. Only the identity image and motion MP4 can be uploaded; original outputs, ground truth, detector and diagnostics remain local.

The preserved original is take 1; requests `procedural-repeat-2` and `procedural-repeat-3` are takes 2 and 3. Report all scheduled takes with no best-of selection, retries, replacement jobs or endpoint fallbacks. Provider failures remain in the three-take denominator. Random seeds and immutable model weights are not exposed; repeated requests cannot be assumed statistically independent.

Published pricing was rechecked at 2026-12-06T16:52:37Z: [$0.07 per output second](https://fal.ai/models/fal-ai/kling-video/v2.6/standard/motion-control). Estimate: $0.35 per take, **$0.70 total**. Proposed maximum: **$1.00 USD**, reserved as $0.50 per take. Original spending is excluded. Pricing is valid for submission within 24 hours; a later run requires rechecking and approval of a refreshed plan. Actual invoice billing remains unknown until reconciled.

## Evaluation and decision

Original numeric criteria, ground truth, detector and evaluation code are pinned unchanged. Each take requires detection ≥98%, essential-landmark coverage ≥95%, adjusted joint error ≤0.10 torso lengths, angle error ≤15°, absolute onset delay ≤0.20 seconds, interpretable phase lag ≤0.15 seconds, lateral correlation ≥0.85, travel ratio 0.8–1.2 and lateral RMSE ≤0.15 torso lengths. Report raw error, confidence and contact/sliding diagnostics too.

The new image-bound diagnostic applies equally to all three takes: flag missing/off-image landmarks, preserve timestamps, separately summarize head, wrists, hands, ankles and feet, then inspect corresponding RGB frames. Full-body visibility throughout is required; confirmed cropping is a major visual failure. High detector confidence is insufficient.

Keep numeric results and visual review separate. Visual scores each need ≥4/5, ≥4 usable seconds, no major artifacts and human playback approval. Missing required evidence is inconclusive; any confirmed failure means inconsistent in this batch. Report per-take values, range, median and numeric/visual/combined pass counts out of three. All three passing gives an initial consistency signal, not a population reliability estimate; the original was selected as successful before this batch.

Produce per-take overlays and metrics, synchronized reference/take1/take2/take3 video, contact sheets, provider metadata, a separate visual scorecard and a Markdown report. No automatic progression to environment generation, moving cameras, M3 or multiple actors follows.

## Reproducible checks

```sh
node --import tsx scripts/prepare-repeatability.ts verify ../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6
node --import tsx --test tests/*.test.ts
yarn build
```

Offline verification checks the read-only seal, all snapshot hashes, identity/motion bytes against the original sealed plan, original output hash and pinned pipeline. New tests reject changed image/video inputs, extra model parameters, upload expansion, extra attempts, relaxed criteria, excess spending, reused approvals and expired prices. The controlled runner supports the repeatability schema and persistently blocks batch resubmission before any upload. No approval file is created until the budget is explicitly approved.

The approved run is recorded in its separate read-only `approval.json`; the original plan remains an immutable pre-submission snapshot. Local reporting can be reproduced without provider calls:

```sh
node --import tsx scripts/evaluate-repeatability.ts ../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6
```

The core evaluator/detector hashes remain identical to the original experiment. New aggregation, bounds and reporting code hashes are recorded separately in `review/summary.json`; the extra post-hoc diagnostics never overwrite core metrics or change acceptance thresholds. All 27 tests and the production build pass; immutable plans and review media are verified.

After this batch is reviewed, the next proposed experiment is one actor and stationary camera in a simple studio. A local composition-matched target image should pass identity, layout and framing inspection before a separate paid plan is prepared. That work is not included in this budget.
