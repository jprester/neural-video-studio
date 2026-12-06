# M2 — motion-transfer experiment

Status on 2026-12-06: the approved two-job experiment ran with zero retries. Ordinary I2V produced a playable take; Kling motion control rejected the mannequin video. **M2 decision: no-go for expanding to M3.** A Node-only Fal adapter was added using the existing local credential file; no secrets were copied into the repository.

## Selected inputs

The user selected `../../productions/golden-hour-aerobics/references/01-instructor-burgundy.png` and explicitly approved extracting its front full-body view with FFmpeg. The production brief identifies the instructor as a fictional adult and the reference sheets as approved.

Preserve the complete sheet for identity review. Extract `crop=340:941:610:0`, fit to 1280×720 and pad with a neutral background. The same prepared image is used by both models. It is not a newly generated image or a studio composite. The existing original five-second M1 fixed-camera clip supplies motion for the motion-control test only.

Final prepared pack, relative to repository root:

`../../videos/neural-video-studio/motion-transfer-2026-12-06T13-29-07-585Z-18086700/`

Review `inputs/reference.png`, `inputs/proxy.mp4`, `plan.json` and `MANUAL.md` there. The plan records source paths, SHA-256 hashes, crop, provenance, parameters and cost estimates. All media and preserved M1 export metadata are outside the repository; source production files were not changed.

## Provider check

Checked Fal's published documentation and prices on 2026-12-06. These are estimates for one five-second take per endpoint, without audio, not billing guarantees. The user explicitly approved this pair with a US$1 total cap and zero retries. Recheck prices and obtain a new approval before any additional paid work.

| Test | Endpoint | Inputs | Estimated cost |
| --- | --- | --- | --- |
| Ordinary I2V | `fal-ai/kling-video/v2.6/pro/image-to-video` | Same prepared image + motion prompt; 5 seconds; audio off | $0.35 |
| Motion control | `fal-ai/kling-video/v2.6/standard/motion-control` | Same image + M1 clip + same prompt; video orientation; original audio off | $0.35 |
| Pair | One take each; no retries | | **$0.70 USD** |

I2V accepts `start_image_url`, a prompt, 5/10-second duration and `generate_audio`. It has no reference-video input in this schema. The no-audio price is $0.07/second. [API schema](https://fal.ai/models/fal-ai/kling-video/v2.6/pro/image-to-video/api), [pricing](https://fal.ai/models/fal-ai/kling-video/v2.6/pro/image-to-video).

Motion control accepts `image_url`, `video_url` and `character_orientation`. Video orientation allows up to 30 seconds; image orientation up to 10 seconds. Its image guidance calls for clear, unoccluded proportions and a character occupying over 5% of the image. Its video guidance asks for a realistic-looking character with head and full or upper body visible. Standard costs $0.07/second. [API schema](https://fal.ai/models/fal-ai/kling-video/v2.6/standard/motion-control/api), [pricing](https://fal.ai/models/fal-ai/kling-video/v2.6/standard/motion-control).

Neither selected schema exposes explicit aspect-ratio, FPS, depth, masks, joints or seed controls. Use the prepared 16:9 inputs and inspect actual output dimensions and duration; do not promise exact preservation. The two endpoints use different quality tiers, making this a cost-matched practical test rather than a pure controlled comparison of conditioning alone. Wan Animate is optional and deferred until needed.

## Review protocol and known risks

The M1 mannequin may fail character detection because it is not realistic. Record rejection as a failure, preserve job metadata, and avoid spending on retries without a revised plan. If necessary, consider a more human-looking rig or a model that explicitly supports skeletal conditioning before continuing.

The chosen reference has a neutral backdrop. Motion control bases appearance/background on that image, so background stability is assessed within each generated take, not as preservation of the M1 studio. Exact timing, camera matching and foot contact are evaluation targets, not provider guarantees. The prepared portrait and proxy also differ in body proportions and initial pose; record any impact on motion.

Compare raw takes and a three-panel MP4 (proxy / I2V / motion control). Inspection copies resample to 30 FPS, letterbox to equal panels and stop at the shortest take, up to five seconds. Originals remain untrimmed and unchanged. Preserve exported provider responses alongside imported take metadata when available. Request IDs and actual billing stay unknown unless supplied.

Score 0–5 for motion timing, identity, anatomy, camera adherence and background stability. Record usable seconds, cost and concrete failure modes. Missing scores never count as a pass. The gate requires both takes reviewed and motion control scoring at least 4 in every metric, at least 4 usable seconds and no unresolved failure modes. A passing candidate still needs user playback review before expanding scope.

## Local validation

- `yarn build`: strict TypeScript and Vite build passed; existing Three.js bundle-size warning remains.
- `yarn test`: all 11 tests passed, including request contracts, audio-off parameters, estimates, missing-score handling, terminal failure/no-go, and a mocked transport guard against SDK retries and backup-host replays.
- `yarn check:experiment`: offline prepare/import/report passed using synthetic test fixtures; checked raw-byte preservation, exclusive imports, comparison encoding, pending/go states and tamper rejection. These are pipeline checks, not generated neural samples.
- Inspected the prepared real reference: one complete front-facing adult, face and both shoes visible. Original multi-view sheet is preserved.

## Live result

Exactly one generation was submitted per endpoint. Both request IDs, exact submitted inputs, queue responses and provider errors/results are preserved under the experiment's `jobs/` directory. `approval.json` records the user's US$1 cap, two takes and zero retries, bound to the exact plan hash. `plan.json` remains an immutable pre-run snapshot; read `run-summary.json`, `jobs/` and the latest review JSON for current state. Estimated pair cost: $0.70. Actual billed amounts were not returned by the queue API and remain unknown; a failed take must not be assumed free.

| Test | Request ID | Result |
| --- | --- | --- |
| I2V | `01a24b90-734e-79b0-8d9e-a170914f6018` | Downloaded, 1920×1080, 24 FPS, 121 frames, 5.041667 seconds, H.264/yuv420p |
| Motion control | `01a24b90-73da-70e1-906c-fbca7ddfd9c6` | HTTP 422 `input_value_error`; no generated take |

The provider error was: “No complete upper body detected in the video; ensure the upper body is clearly visible.” This is evidence that the current mannequin clip is not accepted by Kling's detector, even though its upper body is visible to a human. It does not show whether timing or identity transfer would work with a realistic character. No retry or replacement model was submitted.

Playable files in the experiment directory:

- `takes/image-to-video/raw.mp4`: original downloaded take, untouched.
- `comparison-1796564283011-e8e1c141.mp4`: proxy LEFT, ordinary I2V RIGHT. No motion-controlled take exists. Verified as 1280×360, 30 FPS, 150 frames, exactly five seconds, H.264/yuv420p.
- `i2v-contact.png` and `comparison-contact.png`: visual inspection samples.

Inspected 20 I2V samples at 4 FPS and ten synchronized proxy/I2V comparison samples at 2 FPS. The baseline retains a recognizable identity, outfit, neutral background and fixed full-body framing in the samples. It starts moving roughly 0.5–0.75 seconds late and favors in-place weight shifts/knee lifts over the proxy's lateral foot travel. Sample-based subjective scores are recorded as provisional, pending user playback review:

| Metric | Ordinary I2V | Motion control |
| --- | --- | --- |
| Motion timing | 2/5 | Not applicable: rejected |
| Identity | 4/5 | Not applicable |
| Anatomy | 4/5 | Not applicable |
| Camera adherence | 5/5 | Not applicable |
| Background stability | 4/5 | Not applicable |
| Visually plausible usable seconds, estimated | 3/5 seconds; not beat-accurate transfer | 0 seconds |

The neutral-reference backdrop was retained rather than reconstructing the proxy studio, as expected from the selected inputs. The raw output's duration and frame rate differ from the deterministic reference; only the comparison copy is normalized. Missing motion-control visual scores remain null, while the terminal provider failure explicitly makes the experiment no-go.

Next technical step: make a more human-looking, detector-compatible single-actor rig and verify its local export before proposing a new paid motion-control test. A documented, licensed reusable rig would be preferable if available. A model explicitly supporting skeletal conditioning is another option. Do not proceed to multiple actors or assume a second generation will solve the detection problem. Further paid tests need a new plan and budget authorization.
