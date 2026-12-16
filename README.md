# Neural Video Studio

Code-first filmmaking: deterministic 3D previsualization followed by optional generative video rendering.

**Current route (since 8 December 2026):** a code-authored 3D previs fixes choreography, timing and camera, cut on the music's bar lines; **HappyWan's edit task** (OpenRouter or fal) then restyles each shot into photoreal video with the cast's character sheets and one room image. Beat-exact, sharp faces, about $0.20 per finished second at 720p. See the [hosted render guide](docs/HOSTED_RENDER.md). The earlier open-model route (SCAIL-2 on rented GPUs, [open-model research](docs/OPEN_MODELS.md)) still works; all runs are in the [results log](docs/RESULTS_LOG.md). Quick start:

```sh
yarn dev                              # shot-list previs player (shots/*.json), see docs/SHOT_LISTS.md
yarn music:beats song.m4a             # tempo and first beat, for bar-length shots
python3 scripts/splice-bars.py song.m4a edit.wav --bpm 126 --first-beat 0.298 --bars 0-23,52-77  # beat-exact shorter edit
yarn shots:hosted shots/NAME.json --dry-run   # hosted route: previs, prompts and cost estimate (free)
yarn shots:hosted shots/NAME.json --model kling4-flash-edit --dry-run  # offline model comparison
yarn shots:retime ../../videos/neural-video-studio/productions/NAME/hosted/hosted.json /tmp/NAME-retimed  # existing legacy cut, new directory
yarn shots:hosted shots/NAME.json --storyboard  # storyboard page (free)
yarn shots:hosted shots/NAME.json --max-usd 20 --provider fal  # paid: HappyWan edit per shot, then final.mp4 (ask first)
# GPU-pod route (SCAIL-2, docs/SHOT_LISTS.md):
yarn shots:compile shots/golden-hour-v1.json   # passes + chunks + previs.mp4 + GPU session plan
yarn comfy:batch PATH/session.json --server URL  # run a whole session plan on a ComfyUI pod
yarn session pack  # pod bundle (bootstrap, setup-models, post, xfer, RIFE) as one base64 string
yarn session run shots/NAME.json --pod POD_ID  # wait for models, render, assemble, upscale (SeedVR2) + 32 fps (RIFE) on the pod, download
node --import tsx scripts/fal-kling-i2v.ts PLAN.json OUT_DIR --seconds 4 --max-usd X --env-file .env  # same I2V plan on Kling 4 Flash via Fal (paid; each job submitted once)
yarn shots:assemble shots/golden-hour-v1.json  # join chunks and shots into final.mp4
yarn export:passes                    # rgb/mask/depth/SCAIL pose passes, 832x480, 16 fps, 81 frames
yarn export:passes --camera orbit     # same, with a 30-degree eased orbit
yarn export:passes --framing medium   # waist-up camera on the same performance (larger face)
yarn export:passes --animation animations/cmu/14_06.bvh --animation-start 1   # CMU mocap clip, see docs/MOTION_LIBRARY.md
yarn comfy:run --server URL --workflow workflows/scail2-animate.api.json --upload 1.inputs.file=... # run one workflow on a ComfyUI pod
```

Hosted edits default to HappyWan on OpenRouter. The fal adapters also accept `--model happywan-prime`, `kling4-edit` and `kling4-flash-edit`. Stretch-to-fit remains the default. Use `--motion-timing` or the offline `shots:retime` command to try motion matching. New renders have separate caches in `hosted/PROVIDER/MODEL/RESOLUTION/`. **Use shots:retime on older manifests to reuse existing footage for free.** Starting a new hosted run can quote the entire production again. See the [render guide](docs/HOSTED_RENDER.md) for timing checks and model limits.

The Kling/Fal experiment sections below are historical and remain reproducible.


### Grok Lite image-to-video

Use OpenRouter by default for Grok Imagine Video 1.5 Lite. Select fal explicitly as a fallback. The provider flag takes precedence over the historical fal endpoint in the greeting plan. Each command selects one shot by its one-based position. Without a spending cap the command only previews the request locally.

```sh
PLAN=../../videos/neural-video-studio/experiments/greeting-keys-XeGpEL/shots.json
yarn grok:lite "$PLAN" 1 --dry-run
yarn grok:lite "$PLAN" 1 --provider fal --dry-run
```

Plans contain a `shots` array with a relative PNG `image`, `prompt` and integer `duration` in seconds (1–15). Default output is silent 720p. For an explicitly authorized generation, remove `--dry-run` and supply `--max-usd AMOUNT --env-file .env`. OpenRouter uses only `OPENROUTER_API_KEY` and checks live model pricing. The fal fallback uses only `FAL_KEY` and offline list prices. The cap covers the estimated generation cost for one shot, excluding credit purchase fees.

Each attempt reserves `grok-lite/PROVIDER/shot-N` beside the plan. Check the provider and saved job ID before using the fallback after an interruption. Switching providers submits a separate paid job. There is no automatic failover.

### Scarlett and Maya · local narrative previs

Run `yarn dev` and open `/greeting.html` on the printed server. Play or scrub the silent 17-second edit. Open `/greeting.html?plain` for color-coded X-Bots with the same blocking. Frame 337 shows both waves. The player and exporter use the same scene, rig poses and camera for each frame. This standalone scene leaves the shot-list player unchanged.

Use `node --import tsx scripts/export-greeting.ts` for the 1280×720, 24 fps MP4, numbered JPEGs and a 16-frame board. Add `--board` for a quick still review. The script rechecks the sampled frames and prints the new directory under `MEDIA_ROOT/experiments` (default media root `../../videos/neural-video-studio`). Requires FFmpeg, Playwright Chromium or local Chrome (`CHROMIUM_PATH`), and the existing Mixamo X-Bot at `ASSET_ROOT/models/mixamo/X-Bot.fbx` (default asset root `../../assets`). No provider calls.

The entrance and pickup cut to Scarlett at 5 s. Her glance motivates the 10 s cut to Maya, then the 13 s two-shot catches the answering wave. Adjust blocking in `src/greeting/timeline.ts`, hand and head cues in `performer.ts`, and framing in `camera.ts`. This study approximates the room from the Scarlett footage. Finger contact, hair and cloth are simplified. Run `yarn test` to check the cuts, doorway crossing and screen positions.

### JoyAI pilot (Experiment E)

From the repository root, use Node with the project's `tsx`, FFmpeg, ffprobe,
tar and Python 3 with NumPy and Pillow. The input folders under
`../../videos/neural-video-studio/experiments` are `ltx-enhanced` (original
passes and pairs.json), `mesh-pilot` (clay exports), `ltx-C` (built-in
references) and `ltx-D` (matching references and review footage).

```sh
python3 -B scripts/joyai/test_stream.py
node --import tsx scripts/joyai/prepare.ts
python3 ../../videos/neural-video-studio/experiments/joyai-E/bundle/run.py --check
```

Preparation writes `joyai-E/joyai-E.tar.gz` once and refuses to replace an
existing bundle. The local checks cover frame ordering, padding, counts and
input decoding. CUDA compilation and neural inference still require an
authorized GPU session. See the [pod instructions](scripts/joyai/HANDOFF.md).
After downloading all four verified MP4s into `joyai-E/renders`, run
`node --import tsx scripts/joyai/compare.ts`. Review the two silent cuts in
`joyai-E/review`. The top row shows JoyAI plain and clay. The bottom row
shows LTX clay and the retimed HappyWan original. Keep this review local.

Run `node --import tsx scripts/joyai/review.ts` from the repository root
for CPU diagnostics on the two HappyWan controls, D1–D8, and any downloaded
E clips. This uses the existing local Playwright setup, MediaPipe pose model,
`.venv-facepass/bin/python` with NumPy and OpenCV, and the YuNet ONNX file
under `../../assets/models/yunet`. Each run writes a fresh `review-DE-*`
folder under experiments with a Markdown table and per-frame JSON.

These two shots keep the lead in the middle. Other dancers are excluded.
The script compares visible major joints to the source rig at the same
frame (plain X-Bot for HappyWan and the two X-Bot variants, Jeniffer for
clay). Check coverage alongside the median pixel error. Profile turns,
cropping and occlusion can affect detections. Face jitter measures the
second difference of nose and mouth landmarks in eye-relative coordinates
over three consecutive detections. Neither jitter nor confidence reliably
identifies distorted faces. Always review the motion and clap visually.

### Enhanced X-Bot previs

On a shot using `models/mixamo/X-Bot.fbx`, add `"enhancedProxy": true` and set `cast` in rig order (lead, then one entry per extra). The available looks are `emma` (red), `scarlett` (striped) `isabella` (black and yellow) and `maya` (black and mustard). Use `yarn dev` to preview. Omit the flag for the original mannequin. The existing production files keep their original settings.

To export a local RGB test with the existing X-Bot and motion assets under `../../assets`, run

```sh
yarn export:passes --mode native --character models/mixamo/X-Bot.fbx \
  --animation animations/generated/kling-high-knees-jog-1.bvh \
  --animation-start 1.3 --animation-speed 0.965 --in-place true \
  --width 1280 --height 704 --fps 24 --frames 48 --camera push \
  --camera-amount 0.2 --distance 0.75 --azimuth 20 --lens 70 \
  --proxy-cast isabella --passes rgb
```

Remove `--proxy-cast isabella` for the matched control. For group shots pass comma-separated names and the usual `--extras` JSON. The exporter writes `rgb/rgb.mp4` and `ground-truth.json` in the printed directory. Compare joint coordinates across variants before testing a neural renderer. The procedural costume maps, waist insert, hair and static facial features in `src/characters/enhancedProxy.ts` are specific to X-Bot. They are applied after framing and grounding. Hair follows the head rigidly and there is no expression animation.

### First-frame alignment (Experiment C)

From this checkout, with the paired `ltx-enhanced` experiment under the media root, the original X-Bot assets and the local MediaPipe model installed, run

```sh
node --import tsx scripts/prepare-layout-stills.ts
D=../../videos/neural-video-studio/experiments/ltx-C/s05b
node --import tsx scripts/check-layout-still.ts "$D" "$D/layout.png" "$D/checks/geometry"
```

Preparation reads the pinned pass manifests, verifies frame zero against the archived PNG, and writes the layout, screen-ordered cast sheets, prompt and projected joints in each shot folder. It assumes the original asset paths in those manifests. Neither command calls a generation service. Replace the image argument with a candidate PNG or JPEG and use a new output prefix for each check.

The JSON report measures absolute errors in layout pixels. The overlay marks the rig in cyan and confident detections in pink. For these separated, front-facing performers the checker pairs by horizontal hip position, retrying in individual crops if needed. The provisional gate needs at least 10 of 12 major joints per person, median error ≤4% and maximum ≤10% of frame height, and aspect ratio within 1%. A missing actor or insufficient coverage needs manual review. A pass only checks pose. Review identity, style, occlusion and light separately.

### Face pass (full-body shots)

Full-body faces are ~35 px and smear on fast moves. Set `"facePass": true` on a full-body SCAIL shot: `shots:compile` adds a waist-up render of the same motion, and `shots:assemble` composites its face onto the full-body render (`scripts/facepass/composite.py`, aligned from the rig's ground truth, calibrated per render with the YuNet face detector). One-time setup:

```
python3 -m venv .venv-facepass && .venv-facepass/bin/pip install opencv-python-headless numpy
```

The detector model lives in `../../assets/models/yunet/` (see its README). Override the interpreter with `FACEPASS_PYTHON`.

## Setup and preview

Milestone 1 is implemented with React, Vite, strict TypeScript and Three.js. Use Node.js 22.20+ and Yarn; FFmpeg and ffprobe must be on PATH for export.

```sh
yarn install --frozen-lockfile
yarn dev
```

Open the localhost URL printed by Vite: the shot-list previs plays the production in `shots/` with the textured character and motion capture, exactly as the GPU passes will see it. The original milestone-1 step-touch proxy below is at `/steptouch.html`: play/pause, scrub individual frames, restart, change tempo (40–240 BPM), or choose fixed wide / gentle orbit. The default is 1280×720, 30 FPS, five seconds at an illustrative 126 BPM. The original eight-beat phrase loops; five seconds includes 10.5 beats.

## Export and validation

```sh
yarn build
yarn test
yarn check:preview
yarn export
```

Export uses installed Google Chrome on macOS, or Playwright Chromium elsewhere (`yarn playwright install chromium` if needed). Set `CHROMIUM_PATH` to an alternative browser executable. Browser checks require permission to launch a browser and bind a localhost port.

`yarn export` creates a fresh timestamped folder under `../../videos/neural-video-studio` containing `reference.mp4`, 150 numbered PNGs, a preview screenshot, and `manifest.json`. It renders frames **0–149** at `t = frame / 30`, encodes H.264/yuv420p with FFmpeg, checks the result with ffprobe, and verifies exact PNG hashes after out-of-order recapture of frames 0, 75 and 149. An error exits nonzero. No files are overwritten.

```sh
yarn export --width 1920 --height 1080 --fps 24 --duration 5 --bpm 110 --camera gentle-orbit --output /tmp/neural-video-studio
```

Dimensions must be positive even integers; duration must span a whole number of frames. `OUTPUT_ROOT` also overrides the output base directory. Environment variables must be exported in your shell; `.env.example` documents future asset/provider settings and is not automatically loaded by the CLI. Shared assets remain reserved at `../../assets`; none are needed for M1.

Production defaults live in [production.json](productions/aerobics/production.json). This milestone supports the single studio, origin-positioned actor and single shot in that file. CLI options override capture settings; interactive preview changes are not persisted to it.

## Design and limits

Scene, character, animation, camera, timeline, rendering and UI modules remain separate. Preview and export share the same pure time-based pose and camera evaluation. Preview uses wall time only to select an integer frame; offline capture explicitly requests every frame and never uses animation-frame stepping. Coordinates are meters, Y up, with the actor facing +Z. Foot targets keep the support sole at floor height, a smooth arc lifts the moving foot, and two-segment leg IK preserves leg lengths.

All M1 geometry, materials and choreography are authored procedurally in this project. The fictional adult proxy is about 1.75 m tall; no downloaded assets or external performer references were used for M1. This is a simple previsualization mannequin, without skinned meshes, facial animation, audio or mirrors. Pixel hashes demonstrate determinism on the same browser/GPU, not bit-identical rendering across different machines.

See [M1 validation](docs/M1_VALIDATION.md) for the artifact and checks. M2 requires an approved reference and explicit budget authorization before paid requests.

## M2: offline motion-transfer experiment

The offline `yarn experiment` CLI prepares a comparison of ordinary Kling image-to-video and Kling motion control through Fal. It makes **no network calls**, uploads nothing, and does not read API keys. A separate, Node-only `yarn experiment:fal` CLI runs explicitly approved jobs; credentials never enter the frontend.

```sh
yarn experiment prepare \
  --video ../../videos/neural-video-studio/reference-2026-12-06T13-17-49-707Z/reference.mp4 \
  --image ../../productions/golden-hour-aerobics/references/01-instructor-burgundy.png \
  --crop 610,0,340,941 \
  --provenance 'Approved fictional adult instructor; user-selected reference and front-panel crop'
```

`--crop` is `x,y,width,height` in original image pixels; omit it for a single-view image. This crop was explicitly approved for the supplied character sheet. Preparation preserves the original, extracts the front full-body panel, scales/letterboxes it to 1280×720, and uses that identical image for both tests. It also copies the untouched proxy clip and its adjacent M1 manifest if present. Media stays outside the repository. `--output` / `OUTPUT_ROOT` select the output base directory.

The new folder contains `plan.json`, `requests/*.json`, `MANUAL.md`, `scorecard.json`, `proxy-contact.png` and `inputs/`. Review the image and plan before requesting budget approval. Request URL placeholders are intentionally nonfunctional. `MANUAL.md` explains manual submission after approval, raw-result preservation, import, scoring and comparison.

```sh
yarn experiment import --experiment /absolute/experiment/path --kind image-to-video --take /absolute/raw-i2v.mp4 --request-id PROVIDER_REQUEST_ID
yarn experiment import --experiment /absolute/experiment/path --kind motion-control --take /absolute/raw-motion.mp4 --request-id PROVIDER_REQUEST_ID
yarn experiment report --experiment /absolute/experiment/path
yarn check:experiment
```

Imports are exclusive, retain raw bytes and metadata, and never submit generation. Reporting compares the proxy and available takes left-to-right; the review JSON lists the actual panel order. Edit the scorecard after watching the actual takes, then rerun the report. Unknown scores and actual costs remain null. The gate remains pending until both takes are reviewed, unless motion control has a terminal provider failure, which records no-go. `check:experiment` uses clearly identified synthetic fixtures in a temporary directory to test the pipeline; it is not neural validation.

See [M2 experiment status](docs/M2_EXPERIMENT.md) for current provider constraints, pricing, the prepared pack and remaining work.

The first approved run is **no-go**: Kling rejected the mannequin clip with “No complete upper body detected.” Ordinary I2V completed, but its sampled movement does not track the proxy precisely. The experiment folder contains the untouched I2V take, a proxy/I2V comparison, provider metadata and a provisional review. M3 remains gated on a convincing motion-transfer result.

## Approved Fal jobs

This chat authorized exactly two five-second takes with a US$1 total cap and zero retries. The experiment's external `approval.json` records that approval and the SHA-256 of its exact `plan.json`. Submission validates the plan, hashes, prices and budget, then persistently records the attempt before generation. A second submission for the same pack is blocked. A new pack is not authorization for more paid work.

```sh
# Requires a new explicit user approval matching that experiment's plan.
yarn experiment:fal submit --experiment /absolute/experiment/path --approval /absolute/approval.json --env-file /absolute/local.env

# Safe to repeat: checks/downloads existing jobs, never submits generation.
yarn experiment:fal collect --experiment /absolute/experiment/path --env-file /absolute/local.env
```

`--env-file` is optional if `FAL_KEY` is exported in the shell. Do not put keys in `VITE_*` variables, source files or command arguments. This run uses the existing sibling pipeline's environment file without copying it. The adapter blocks chargeable POST replays even if the SDK attempts a retry or backup host. An uncertain submission stays recorded and must be reconciled, never blindly retried.

Inputs are uploaded once before the two submissions. Queue responses, request IDs, exact inputs, collection errors/results and untouched generated MP4s stay in the external experiment folder. Reported costs remain estimates until actual Fal billing is available. `yarn test` exercises the retry guard using mocked failures without spending.

## Realistic humanoid references and local evaluation

The original mannequin UI and M2 artifacts remain available. The new headless reference pipeline loads textured, skinned FBX or GLB characters, maps anatomical joints, samples native skeletal tracks at absolute times, and applies custom two-bone IK choreography. It uses the supplied `jeniffer.fbx` and `Jumping Jacks.fbx` by default. The user approved Jumping Jacks as the native exercise substitute because `Female Dance Pose.fbx` contains only a static pose. Native timing is preserved; procedural step-touch runs at 126 BPM.

```sh
yarn install --frozen-lockfile
yarn export:realistic

# Use the absolute run directory printed above for RUN.
yarn pose:analyze --role reference --video RUN/native/reference.mp4 --truth RUN/native/ground-truth.json
yarn pose:analyze --role reference --video RUN/procedural/reference.mp4 --truth RUN/procedural/ground-truth.json
yarn report:realistic RUN

# Additional close reference, leaving the matched-camera pair untouched:
yarn export:realistic --mode procedural
```

Default external assets are under `../../assets` (override `ASSET_ROOT`). Default output is `../../videos/neural-video-studio` (override `OUTPUT_ROOT` or `--output`). Character/animation paths passed with `--character` and `--animation` are relative to the asset root. Each shot is exactly five seconds; `--width`, `--height` and integer `--fps` are configurable. Each export writes untouched RGB frames, MP4, a contact sheet, per-frame world/projected joints and explicit procedural contact states, manifests and deterministic recapture hashes. The default pair uses identical camera, studio and lighting. Selecting one mode fits a new stationary camera to that motion only; this deliberately differs from the matched pair's framing.

MediaPipe runs locally in Chrome using the CPU/WASM delegate; the browser is restricted to localhost requests. Install its free model once, outside the repository:

```sh
mkdir -p ../../assets/models/mediapipe
curl --fail --location https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task --output ../../assets/models/mediapipe/pose_landmarker_full.task
```

`pose:analyze` decodes every frame and reads actual presentation timestamps. It exports all landmarks/confidences, projected ground-truth overlays, original/overlay comparison video, synchronized contact sheet, metrics and a Markdown report. Reference mode verifies the video's hash against the ground-truth export and checks duration, encoding and frame count. Candidate mode evaluates an existing generated take without treating the reference's skeletal safety checks as validation of the generated body:

```sh
yarn pose:analyze --role candidate --video /absolute/generated.mp4 --truth RUN/procedural/ground-truth.json --output /absolute/new-analysis-folder
```

Metrics include confidence-filtered, torso-normalized and proportion-adjusted position errors, 2D elbow/knee angle errors, kinematic onset delay, a ±1 second phase-lag search, lateral pelvis travel and contact/sliding estimates. Missing values remain null. Ground-truth procedural support contacts are explicit; native mocap and RGB-only contact classification are approximate. Visual quality, identity and background review remain separate. MediaPipe success does not guarantee Kling compatibility or authorize paid work.

The capture/detector pages are local development tools served by Vite; the production build and main UI retain the original mannequin preview. No full editor or additional UI was introduced.

## Controlled realistic motion-transfer plan

The approved experiment completed two Kling 2.6 Standard Motion Control jobs: validated common-camera Jumping Jacks and validated tighter-camera procedural step-touch, each using the identical approved burgundy instructor crop, prompt and model settings. One generation per reference, zero retries and no fallback endpoints. Provider billable units imply $0.70 total against the $1 cap; the invoice was not independently reconciled. This approval is exhausted and cannot authorize another generation.

Procedural transfer passes every numeric criterion and provisional visual review. Native motion passes numerically but has cropped overhead hands. Human playback acceptance and repeatability remain pending; M3 stays deferred. See [controlled experiment results](docs/CONTROLLED_MOTION_RESULTS.md) for videos, metrics and experimental-condition differences.

```sh
yarn controlled:plan prepare
yarn controlled:plan verify /absolute/controlled-experiment-directory
```

Preparation is offline: it verifies existing reference exports/preflight, copies exact media/ground truth/camera metadata and the preserved I2V baseline, pins the detector model and evaluation-code hashes, and writes read-only `plan.json`, `plan.sha256`, `PLAN.md` and input snapshots outside the repository. Verify rejects changed plan/input bytes or changed evaluation code. New budget approval must bind the exact plan hash before uploads or paid submission. The old `experiment:fal` CLI runs the original I2V/mannequin pair and must **not** be used for this new plan.

The plan commits thresholds and interpretation before outputs are seen. Pose/kinematic metrics and photorealism/identity/anatomy/background review are separate. Historical I2V is a retrospective comparator with explicitly different endpoint, prompt and conditioning; it is not a new matched control. Two one-shot samples can show feasibility, not repeatability across random seeds. No automatic multi-actor or M3 progression follows.

The Node-only controlled runner records a persistent submission reservation before any paid POST and blocks resubmission. Collection preserves provider responses and untouched outputs without generating. Local evaluation uses the pinned model and evaluator, compares actual timestamps against the corresponding ground truth, and creates unshifted review videos and contact sheets. Credentials stay in the local environment file.

```sh
# Collection is read-only at the provider; it never creates jobs.
node --import tsx scripts/run-controlled-motion.ts collect /absolute/controlled-experiment-directory --env-file /absolute/local.env
# Reuse existing analyses or run the local detector and produce review artifacts.
node --import tsx scripts/evaluate-controlled-motion.ts /absolute/controlled-experiment-directory
```

`scripts/finalize-controlled-review.ts` records this particular experiment's provisional visual observations and reports; it is guarded by the exact plan hash and is not an automatic visual-quality scorer. Human playback approval remains separate.

## Procedural repeatability experiment

The approved repeatability batch completed two additional five-second procedural takes with zero retries. Provider units imply $0.70 against the $1 cap. Both requests used the exact previously successful image, motion video, prompt and endpoint settings; the original is included in the three-take review. Only **1/3 passes every numeric criterion**: new takes exceeded the 120% lateral-travel ceiling (122.3499% and 120.0291%). Pose/angle/timing criteria pass in all three. No environment, camera, choreography or model changes were included. See [repeatability results](docs/REPEATABILITY_EXPERIMENT.md).

```sh
# Offline preparation; never uploads, reads keys or generates.
node --import tsx scripts/prepare-repeatability.ts prepare
node --import tsx scripts/prepare-repeatability.ts verify /absolute/repeatability-directory
```

After explicit approval, the controlled runner also accepts this separate repeatability schema. Approval must bind its exact plan hash, two repeats and $1 cap. Its persistent batch reservation, two-file upload allowlist and transport retry guard apply to both new jobs. Collection uses the same `run-controlled-motion.ts collect` command. The original native/procedural plan remains verifiable and its prior approval remains exhausted.

Evaluation used the unchanged local pose pipeline against the same procedural ground truth, retaining each scheduled take and reporting failures rather than replacing them. The plan preregisters image-bound diagnostics for all three takes plus separate human playback review. Three successes would support initial consistency; they would not establish a general success rate. Environment-control preparation and paid testing are subsequent, separate decisions.

```sh
# Local evaluation/reporting only; reuses completed analyses and never generates.
node --import tsx scripts/evaluate-repeatability.ts /absolute/repeatability-directory
```

The resulting report includes all-frame image-bound diagnostics, synchronized four-panel video, overlays, contact sheets, metrics, three-take distributions, provider billable-unit evidence and duplicate-frame screening. All three pass provisional sampled visual review; human playback approval remains pending. `scripts/finalize-repeatability-review.ts` contains observations tied to this exact plan hash, not a generic visual scorer. Post-hoc lateral-scale sensitivity is labeled separately and does not change preregistered failures. Audit this measurement offline before spending on the next experiment; this batch authorizes no further generations.

## Offline lateral measurement calibration

Calibration is complete with six local five-second Mixamo clips (900 detected frames) plus ideal projected-joint controls, seeded pixel noise, missing peaks and initialization bias. It separates known world motion, projected/body-normalized travel and detector residuals. The baseline reproduces the original scene joints exactly. No paid calls or old-score changes were made. See [calibration findings](docs/LATERAL_CALIBRATION.md) and the [next studio-test draft](docs/ENVIRONMENT_EXPERIMENT_DRAFT.md).

```sh
# Render six local controls and analyze every frame; no keys/provider calls.
node --import tsx scripts/calibrate-lateral.ts run
# Reuse the printed run directory to produce the report and composition guide.
node --import tsx scripts/report-lateral-calibration.ts /absolute/calibration-directory
# Recompute analysis summaries from saved detector outputs, without new renders:
node --import tsx scripts/calibrate-lateral.ts report /absolute/calibration-directory
node --import tsx scripts/report-lateral-calibration.ts /absolute/calibration-directory
```

Capture uses local Chrome/Three.js and FFmpeg; the unchanged local MediaPipe pipeline supplies overlays and confidence. The read-only protocol pins code, source asset, camera, model and input hashes. Calibration clips deliberately include root translation and altered body proportions as measurement controls; they are not new approved motion references. The calibration page is a headless development diagnostic, with no editor or production UI changes.

The original first-torso score has measurable detector and body-proportion sensitivity. Median torso scaling fixes an injected first-frame bias but is not uniformly more accurate on rendered clips. Keep screen travel, torso scale, coverage and normalized travel separate in future plans; do not fit corrections to make old outputs pass. The original strict repeatability result remains 1/3. Offline studio composition materials are ready; no photorealistic target image or paid studio plan is approved yet.

## Studio keyframe conditioning tests

Three local Z-Image Turbo single-init candidates were generated with the existing cached model. They failed the combined instructor-identity/studio-layout requirement. An explicitly approved Fal follow-up used Nano Banana 2 with both references: two images, zero retries, $0.16 implied by provider units against a $0.20 cap. It produced convincing photographic instructor/studio combinations, but both fail the sealed performer-scale/pelvis-registration gate. No video jobs were submitted. See [studio keyframe results](docs/STUDIO_KEYFRAMES.md).

```sh
# Requires the existing cached model and img wrapper; fails offline if weights are missing.
node --import tsx scripts/prepare-studio-keyframes.ts
# Static diagnostics/reporting for a completed local or Fal image pack:
node --import tsx scripts/check-studio-keyframes.ts /absolute/image-test-directory
node --import tsx scripts/report-studio-keyframes.ts /absolute/image-test-directory
# Offline Fal plan preparation/verification; does not read keys, upload or generate:
node --import tsx scripts/fal-studio-keyframes.ts prepare
node --import tsx scripts/fal-studio-keyframes.ts verify /absolute/fal-image-directory
# Read/download existing jobs only; never generates:
node --import tsx scripts/fal-studio-keyframes.ts collect /absolute/fal-image-directory --env-file /absolute/local.env
```

Image submission requires a separate explicit approval bound to the exact sealed plan, price age, two test IDs and $0.20 cap. A persistent batch reservation and the existing transport guard prevent resubmission or SDK retries. The image approval is exhausted and cannot authorize corrections or video. Only the two reference PNGs are uploaded; scene truth, pose model and diagnostics stay local. Raw native output PNGs, full available provider/HTTP metadata, actual dimensions, hashes, pose overlays and review reports are preserved externally.

Static pose extraction resets model tracking between unrelated images. Full landmark confidence/low spatial error does not establish identity, room geometry or correct body registration. Magenta layout markers are reference hints, not automatic matches. `scripts/finalize-studio-keyframe-review.ts` contains byte-bound observations for these exact runs, not a generic visual-quality scorer. Human image approval and manual room-anchor validation remain separate. Existing motion experiments, model/rig assets and sealed core evaluator remain unchanged.

## Composition-correction image test

One separately approved Nano Banana 2 correction used an annotated target, the previous photographic studio and a face-only crop. It cost $0.08 implied by provider units against a $0.10 cap, with one native queue POST and no retries. The edit shrank the performer but overshot horizontally: +140.17 canonical pixels versus ±38.4 allowed; estimated body height 76.8% versus 80–85%. Vertical pelvis offset improved to -19.28 pixels and passes. The strict result is no-go; no video was generated. See [correction findings](docs/STUDIO_CORRECTION.md).

```sh
# Offline/local preparation; creates snapshots and annotated guide, no uploads:
node --import tsx scripts/studio-correction.ts prepare
node --import tsx scripts/studio-correction.ts verify /absolute/correction-directory
# Read/download the existing approved job; never generates:
node --import tsx scripts/studio-correction.ts collect /absolute/correction-directory --env-file /absolute/local.env
# Static diagnostics and the recorded exact-image review:
node --import tsx scripts/check-studio-keyframes.ts /absolute/correction-directory
node --import tsx scripts/report-studio-correction.ts /absolute/correction-directory
```

Submission requires a new approval matching the exact correction hash, one request and $0.10 maximum. This approval is exhausted. A persistent exclusive job reservation blocks resubmission; generation uses a single native POST with redirects disabled. Authenticated status/result URLs are restricted to the exact HTTPS queue origin. SDK storage uploads do not generate. The full-body identity image and all diagnostic evidence stay local; only three declared PNG references upload after approval.

This is a failed bounded repair experiment, not evidence that every editor fails. Stop prompt-only placement iteration here. The next proposed offline investigation is deterministic single-frame layout with a clean background and instructor matte, keeping identity/edges/shadows explicit; no compositing infrastructure or new downloads have been introduced. Earlier immutable plans and scores remain unchanged.

`yarn test` covers mapping, ambiguity rejection, IK reach/lengths, deterministic native seeks, timestamp/frame-rate differences, known delay, proportions, confidence, budget guards, local image arguments, queue URL restrictions and measurement calibration. `yarn check:preview` and `yarn check:experiment` verify the preserved M1/M2 paths. Optional GLB conversion/validation commands and asset provenance are in [asset provenance](docs/ASSET_PROVENANCE.md). See [realistic-proxy validation](docs/REALISTIC_PROXY_VALIDATION.md) for the original outputs, measurements and framing decision.

## License

The code is released under the [MIT License](LICENSE). Third-party assets (Mixamo characters and animations, CMU motion capture, model weights) are not included and keep their own terms; see [asset provenance](docs/ASSET_PROVENANCE.md).
