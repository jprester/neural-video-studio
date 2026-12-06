# Stationary-camera studio experiment — offline draft

Purpose: determine whether the approved fictional burgundy instructor can follow the existing procedural motion while retaining an intentionally specified studio, lighting and composition. This is a new environment-feasibility question. Single-actor motion precision remains imperfect; the prior repeatability gate stays 1/3.

A separate image-only experiment has now completed: three local candidates and two explicitly approved Fal Nano Banana 2 images ($0.16 implied against a $0.20 cap, zero retries). Fal substantially improved appearance/room conditioning, but both images fail the strict performer registration/scale gate. See [keyframe results](STUDIO_KEYFRAMES.md). No approved studio-video input or video budget exists; this remains a video-experiment draft.

The proposed tighter-crop/annotated-guide correction has now also been tested under a separate one-image $0.10 approval: implied cost $0.08, zero retries, result no-go. It reduced body size but overshot position and undershot the height range. See [correction findings](STUDIO_CORRECTION.md). The next proposed offline investigation is deterministic layout construction, not another automatic prompt-only repair or a video submission.

## Prepared inputs

The [composition proxy](../../../videos/neural-video-studio/lateral-calibration-2026-12-06T17-17-58-766Z-fb08a953/studio-composition-target.png) is frame 0 of the exact prior tight-camera Jeniffer scene. Its world/projected joints reproduce the original export without difference. The [composition specification](../../../videos/neural-video-studio/lateral-calibration-2026-12-06T17-17-58-766Z-fb08a953/studio-composition.json) contains the stationary camera, actor pose, scene-light settings and 23 layout anchors (10 inside the frame).

These are geometry/lighting guides. Jeniffer's appearance is not the approved output identity. The approved burgundy instructor and the exact previously validated five-second procedural motion remain the intended identity/motion inputs.

## Next offline work

The capability probe below has been performed. The next correction should explicitly prioritize the composition proxy's performer location/scale and avoid copying the full-body identity image's larger centered framing. A tightly cropped identity reference or an annotated target layout is a prospective variable to test, not a proven fix. Preserve current failures; do not silently loosen the image criteria or proceed to video. Any additional Fal correction request needs a new exact input plan and budget. No model download was required for the approved cloud follow-up.

Discover the available local image workflow's reference-image/composition conditioning before generating a target image; do not assume text-only generation can preserve the approved identity or exact layout. Prepare a photorealistic candidate matching the existing camera, initial pose, body scale and floor contact. Preserve the burgundy outfit, hairstyle and fictional adult identity. Use the existing simple studio, floor–wall boundary, visible window frames and light direction; no mirrors or additional performers.

Review the candidate against the proxy using visible anchor positions and full-body framing, and against the approved instructor for identity/outfit. Record any pose/proportion or scene-layout differences. If the local workflow cannot retain these, resolve the input or use a manually supplied approved keyframe before spending on video. The proxy PNG alone is not a photorealistic target image.

## Proposed controlled comparison

A new neutral/studio pair would isolate appearance/scene conditioning more clearly than comparing a new studio take only against historical takes:

| Condition | Target image | Motion/video/camera | Model configuration |
| --- | --- | --- | --- |
| Neutral control | Existing approved burgundy image | Exact same existing step-touch input | Shared new scene-neutral prompt and unchanged endpoint/settings |
| Studio | Reviewed photorealistic composition-matched studio keyframe | Same bytes as control | Identical prompt and settings |

The original prompt explicitly requests the image's **neutral background**, so it cannot be reused verbatim for a studio target. Use the same revised scene-neutral wording in both arms, for example asking to preserve the reference image's identity, environment and lighting. That wording must be finalized and sealed with the exact keyframe bytes before approval. Historical neutral results remain retrospective comparators because the prompt differs. Any target-image changes to pose or body proportions are additional confounds, even with identical motion input.

Keep one five-second generation per arm, zero automatic retries/fallbacks, one actor and stationary camera. Recheck endpoint capabilities and current pricing only when exact inputs are ready; prepare a new immutable plan and ask for an explicit budget. No old approval carries forward.

## Evaluation to finalize before submission

Retain the original motion metrics for comparability, adding clearly labeled screen-travel, median-scale and extrema-coverage diagnostics from calibration. Do not silently relax the historical gate. Define environment acceptance before generation using visible layout anchors, background/camera drift, light/shadow consistency, full-body visibility and separate human identity/anatomy/realism review. Anchor locations can be annotated on the target image and synchronized output samples; numerical tolerances must be declared in the later sealed plan, not selected after outputs arrive.

Success means a promising stationary, single-actor environment-conditioned take while quantifying remaining motion deviations. It does not establish exact Three.js geometry reconstruction, reliable physical motion, camera-path control, multi-actor control or shot continuity. Those remain later experiments.
