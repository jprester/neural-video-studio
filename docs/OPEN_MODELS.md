# Open-model neural rendering on rented GPUs

Direction since 6 December 2026: research cheap, controllable video from code-authored 3D scenes, using open video models on rented GPUs (RunPod) instead of per-generation APIs. Open models give seeds, several conditioning inputs and adjustable strength, so experiments become repeatable ablations. Kling/Fal remain a quality baseline. Stylized output is acceptable early if it buys control.

Rigor: every run is reproducible from its manifest (commit, inputs and hashes, workflow, overrides, seed, GPU, wall time, cost). Compare methods on a fixed benchmark set with automated metrics plus contact sheets, logged in [RESULTS_LOG.md](RESULTS_LOG.md). Confirm only headline claims across several seeds. No preregistration or per-job approval files; spending is capped per session.

## Candidate models (checked 6 December 2026)

| Model | Control inputs | Role here |
| --- | --- | --- |
| **SCAIL-2** (zai-org, Wan 2.1 14B) | Driving video (RGB or 3D-pose render) + per-person colored mask video + reference image; replacement mode; chunked long video | Primary character-animation test: we render its pose and mask inputs exactly |
| **Wan 2.1 VACE** (14B, 1.3B) | Depth, pose, reference, inpainting masks | Scene/camera control from our depth pass; 1.3B for cheap sweeps |
| Wan-Animate-2 (14B, Apache-2.0) | Raw RGB driving video + reference only | Later; no ComfyUI support yet; a real-time Lite variant was announced, not released |
| LTX-2 / 2.3 IC-LoRA union | Depth/pose/edge | Later, fast alternative |
| MiniMax H3 | — | Skipped: weights license excludes US/EU users and needs a paid commercial license |

Wan 3.0 is API-only. To watch: Mise-en-Video (3D-box layout control, no code yet), LiveAnimate and real-time VACE (toward a live neural layer over a 3D engine).

## Control passes (`yarn export:passes`)

One command renders synchronized passes from the exact scene state (default 832×480, 16 fps, 81 frames, the Wan native frame count):

| Pass | Content | Replaces upstream |
| --- | --- | --- |
| `rgb` | Textured proxy in the studio | — (end-to-end driving video) |
| `mask` | Character silhouette, person 0 = RGB (0,0,255) on black | SAM3 tracking (SCAIL e2e `rendered_mask_v2`) |
| `depth` | Inverse depth, white = near, fixed range per shot | Depth Anything / MiDaS |
| `scailPose` | SCAIL-Pose 3D capsules: radius 21.5 mm, palette P1, albedo c/300+0.15, view-axis diffuse + spec^32, depth fade | NLF + DWPose (`rendered_v2`) |
| `scailPoseMask` | Same capsules, flat person color | Pose-driven `rendered_mask_v2` |

Conventions come from the SCAIL-Pose source (`NLFPoseExtract/nlf_render.py`, `render_3d/taichi_cylinder.py`, `TrackSam3/track.py`). Differences from upstream: no 2D face/hand/cheek overlay yet (we have finger bones, so hands can be added), and our real scene camera replaces NLF's assumed 55° camera. The head slot is Head→HeadTop at 25%. Each export also writes `ground-truth.json` (world/projected joints for the pose evaluator), `contact.png`, `manifest.json`, and a `scail/` folder with SCAIL's file names.

`--camera orbit --orbit-degrees 30` adds an eased azimuth arc around the subject, for camera-adherence tests. `--framing medium` aims at the chest from 42% of the full distance with the camera near eye level (waist-up shot of the same performance). CMU motion capture (`.bvh`) is a drop-in `--animation`, see [MOTION_LIBRARY.md](MOTION_LIBRARY.md). Long shots: export N = 81 + 76·k frames and cut chunks at 76-frame steps (5-frame overlap), see `scail2-extend`.

## Benchmark set v1

`../../videos/neural-video-studio/benchmark-v1/`:

- **b1** procedural step-touch, static camera (comparable with the Kling takes)
- **b2** procedural step-touch, 30° orbit
- **b3** native Jumping Jacks, static, overhead hands (the hard case)
- `identity/instructor-burgundy-front.png`: approved fictional instructor, front panel crop (610,0,340,941)

## Running a workflow

`yarn comfy:run` queues an API-format workflow against any ComfyUI server, uploads files, applies overrides, downloads outputs and writes `run.json` (wall time and estimated cost from `--gpu-price`):

```sh
yarn comfy:run --server https://POD_ID-8188.proxy.runpod.net \
  --workflow workflows/scail2.api.json \
  --upload 12.inputs.video=/abs/benchmark-v1/passes-b1.../scail/driving.mp4 \
  --set 3.inputs.seed=1 --gpu-price 2.69 --label b1-scail-e2e-s1
```

Workflows in `workflows/` are flat API graphs built from the official templates (no subgraphs). The RunPod ComfyUI template protects its proxy with `COMFYUI_PASSWORD`; put it in `COMFY_TOKEN` (sent as a Bearer header), e.g. from a mode-600 file outside the repo.

| Workflow | Use | Key inputs (node.inputs.x) |
| --- | --- | --- |
| `scail2-animate` | SCAIL-2 animation mode | `1.file` driving RGB, `3.file` mask (person 0 blue on black), `5.image` reference, `11.text` prompt, `23.noise_seed` |
| `scail2-animate-multiview` | + extra reference views | adds `40/41/42.image` (side, back, close-up) |
| `scail2-extend` | next chunk from the previous one | adds `30.file` previous chunk; drop its first 5 frames when joining |
| `scail2-extend-multiview` | extend with 4 reference views | multiview inputs plus `30.file` |
| `scail2-replace(-multiview)` | replace the person in an existing video | `1.file` scene video, `3.file` mask blue on **white** |
| `vace-depth` / `vace-depth-noref` | VACE depth control (+ reference) | `1.file` depth, `3.image` reference, `8.text` prompt, `4.unet_name` 14B or 1.3B |
| `qwen-edit-turnaround` | Qwen-Image-Edit-2511 turnaround sheet | `1.image` concept art (full body), `8.prompt` |

Resolution: 832×480 by default; for 720p set `20.inputs.width=1280`, `20.inputs.height=704` (multiples of 32). References should match the output aspect: pad with edge smear (`fillborders mode=smear`), not flat bars.

## GPU session runbook

Pod session runner (since 8 December 2026). After a quoted go: create the pod from template `7x39cme9m8` (ports 8188, 8000; env `COMFYUI_PASSWORD`, `XFER_TOKEN`), unpack `yarn session pack` into `/workspace` (`base64 -d | tar xzf - --no-same-owner`) and run `bash bootstrap.sh PROFILE MINUTES post` (auto-stop, file server, weights, SeedVR2 + RIFE), then `COMFY_TOKEN=… XFER_TOKEN=… yarn session run shots/NAME.json --pod ID`, then terminate. The template's `/workspace` volume has a 50 GB quota, so the I2V model goes to the container disk. Client calls time out and retry (except queueing), because the RunPod proxy occasionally drops connections.

Cost policy for occasional sessions (1–2 hours a week, irregular): **no persistent storage**. Network volumes bill per GB-hour from creation until deletion, and a stopped pod still bills its volume disk at a higher rate. So each session creates a pod, downloads weights (~80 GB for SCAIL-2 + VACE), works, then **terminates** it. At pod download speeds the re-download costs minutes of GPU time, less than a month of idle storage. Revisit if sessions become frequent.

1. Agree on GPU, price, duration and cap in chat. Claude creates the pod only after an explicit go.
2. Official ComfyUI template, container disk ≥150 GB, CUDA floor pinned. Prefer RTX PRO 6000 96 GB (no offloading at fp16); compare a 48 GB A40/A6000 later for cost per second.
3. Inside the pod: arm a stop timer, e.g. `nohup sh -c 'sleep 2h; runpodctl pod stop $RUNPOD_POD_ID' >/dev/null 2>&1 &` (REST has no stop-timer field), then run `bash pod/setup-models.sh all`.
4. Run the session plan in one go: `yarn comfy:batch sessions/session-N.json --server URL` (validate first with `--dry-run`; `--only label,label` reruns single jobs). Single jobs: `yarn comfy:run`.
5. Download results (automatic), then **terminate** the pod and confirm with a fresh read that it is gone.

The template's proxy needs the `COMFYUI_PASSWORD` set at pod creation. Keep sessions short anyway.

## First-session experiment plan

1. SCAIL-2 e2e: b1 `driving.mp4` + `driving_mask_e2e.mp4` + identity, 3 seeds, 8-step Lightx2v and 40-step base.
2. SCAIL-2 pose-driven: b1 `rendered_v2.mp4` + `rendered_mask_v2.mp4`, same seeds.
3. b3 (overhead hands) with the better mode.
4. VACE 14B depth + identity reference on b2 (orbit): camera adherence. VACE 1.3B for speed.
5. For every run: wall time → cost per generated second; pose metrics with `yarn pose:analyze --role candidate` against each shot's `ground-truth.json`.

## Session 1 findings (6 December 2026, RTX PRO 6000 96 GB, $2.69/h)

Full table in [RESULTS_LOG.md](RESULTS_LOG.md); curated clips in `../../videos/neural-video-studio/highlights/2026-12-06/index.html`.

- **SCAIL-2 e2e (our RGB render + mask), 6-step Lightx2v:** about 55 s and $0.04 per 5 s clip. Angle error 2.3–3.3° (Kling: 3.1–4.6° at $0.35), strong identity. The 40-step base costs 11× more with no visible gain. Pose-capsule mode tracks worse (3.9–4.7°), so e2e is the default.
- **VACE 14B + CausVid, 4 steps, depth only:** 48 s, $0.036; best accuracy (0.019 / 2.6°), follows the orbit camera and builds a full studio from the prompt. Outfit carries over from the reference, the face does not.
- **Two-pass (VACE scene + SCAIL-2 replacement):** about $0.08 per 5 s; camera, scene and exact identity together.
- **Chunking:** a second chunk continued from the first's last 5 frames joins with no visible seam (10 s tested).
- **Two performers:** per-person mask colors (blue/red) keep identity and motion separate. Use a shared backdrop in the reference.
- **Multi-view references:** no visible effect at a ±15° orbit; test with larger turns.
- **Qwen-Image-Edit-2511** makes a usable 4-view turnaround from a full-body concept image in about 50 s; from a face close-up it invents the outfit.
- **Style prompts with 4-step CausVid are ignored** (generic CG look); see the 20-step retry in the log.
- **Faces at 480p full body are about 30 px tall and come out vague; 720p fixes it at ~4× cost** (236 s, $0.18). Try a face-detail pass as the cheaper alternative.
- **The proxy's flaws transfer:** the Mixamo rig's flared elbows, bent wrists and muscular build show up in the output. Fix them in the animation layer before rendering.
- **15 s in three chunks** also joins cleanly (seams 4.1 vs 3.0 typical frame change); the face softens slightly by the third chunk.
- **At a 90° orbit, multi-view references matter:** front-only leaks background from the driving render and loses stability side-on; front + side + back + close-up stays clean.
- **Arm fix:** the procedural arms used the knees' forward IK pole. Relaxed targets with a backward pole (`src/animation/skinnedMotion.ts`) remove the flared, flexed look in the output too; tracking unchanged.
- **Medium framing** gives a recognizable face at 480p cost; the gaze read slightly downward with the camera at chest height. Fixed afterwards: the camera now sits near eye level and the medium-shot depth pass uses the envelope's real near distance (it was clamped to 0.1 m and almost black).
- **Stylized looks need the full sampler:** anime without the speed LoRA (20 steps, cfg 5, ~$0.23 per clip) is genuinely cel-shaded.
- **Qwen two-image edit:** refer to inputs as "Picture 1/2" in the prompt; with "image 1/2" it duplicated one person.
- Setup: ~80 GB of weights in 336 s; the first job after a model switch spends extra time loading.

## Session 2 findings (7 December 2026, RTX PRO 6000, $2.69/h, $2.83 total)

Curated clips in `../../videos/neural-video-studio/highlights/2026-12-07/index.html`.

- **First complete shot-list routine:** `shots/golden-hour-v1.json` (5 shots, 28 s) went from previs to an assembled neural cut in one batch (6 chunks, about 13 min of GPU). Identity stayed consistent across all shots, and the auto-chained extend chunk joined cleanly.
- **SCAIL-2 takes its framing from the reference images, not the driving video.** A medium driving shot with full-body references came out full body, both with 4 views and with the front view only. Waist-up cropped references gave a proper medium shot with a large face. Rule: reference framing must match the shot's framing (compiler to crop references for medium shots).
- **CMU mocap vs Mixamo (jumping jacks, same identity and seed):** comparable render quality, with more natural arm shapes and transitions. The real gain is variety (107 clips), not quality.
- **Multiview SCAIL chunks cost about 80 s** at 480p (estimate was 160 s); 720p took 409 s.
- **A white blob appears on frame 0** in multiview runs, probably leaking from the close-up reference view. Trim the first frame or fix the close-up image.
- **Plain backdrops hide camera moves:** orbits were invisible on the gray backdrop. Use a textured set (the VACE two-pass or a studio reference plate) when the camera moves.
- **Weight download took 30 min** this time (US-MO-2) against 6 min in session 1. Budget for it, or pick a data center that downloaded fast before.

## Session 3 findings (7 December 2026, RTX PRO 6000, $2.69/h, $1.01 total)

Curated clips in `../../videos/neural-video-studio/highlights/2026-12-07-s3/index.html`.

- **First routine with generated choreography:** `shots/golden-hour-v2.json` uses six moves from Kling clips that went through GVHMR and the converter. 27 s, 6 chunks, about 8 min of GPU, assembled with no manual steps. The motion reads as 80s aerobics, and identity stays stable.
- **Auto-cropped medium references work in production:** both medium shots came out waist-up with no manual crops. Medium framing is wrong for overhead-arm moves, though: the hands leave the frame.
- **The head-down bug was in the converter:** SMPL's head joint sits forward of the neck, and the retargeter aims the neck along neck→head, which tipped every head down about 29°. `smpl_to_bvh.py` now uses upright spine, neck and head offsets. The renders above predate the fix.
- **Lead-frame skip:** the white blob is gone from the shot starts.
- **Timing:** downloading only the 7 SCAIL files took 6.5 min (US-NE-1). Four-view 480p chunks took about 61 s and 720p about 223 s, roughly half of session 2's times.

## Session 4 findings (7 December 2026, RTX PRO 6000, $2.69/h, $0.74 total)

- **Routine v3, cut to music:** 8 two-bar shots over 16 bars of the user's track, 30.4 s, final.mp4 with AAC audio. The whole session took 17 min of pod time (5.5 min of weight downloads, then about 61 s per chunk).
- **The head-tilt fix holds in SCAIL renders:** both medium shots face the camera.
- **Retimed motion (speed 0.83 to 1.16) renders cleanly:** no new artefacts.

## Session 5 findings (7 December 2026, RTX PRO 6000 in CA-MTL-3, $1.48)

- **Routine v4** (24 bars, 12 shots) rendered. Jumping jacks and medium cross punches replace the hamstring curls and read well.
- **Floor moves levitate.** Glute bridges and side-leg lifts render with a good body and pose, but she floats in empty space with no floor or mat, and her ponytail hangs down. The floor-level camera shows no floor plane, and the skeleton conditioning carries no ground cue. Next: an elevated camera for floor shots, and a mat in the scene.
- **Host speed varies about 2×** between data centres for the same GPU (CA-MTL-3 ~110 s/chunk, US-NE-1 ~61 s). Put US-NE-1 first in `dataCenterIds`, and budget for slow hosts in the cap.

## Session 6 findings (7 December 2026, RTX PRO 6000 in CA-MTL-3, $4.64)

- **Routine v5** (28 bars, 15 shots, 1280×704) rendered: a calm warm-up intro, three chest-up close-ups and a close-up ending. 720p is clearly sharper; the face is detailed in close-ups. Host pace ~284 s per 720p chunk.
- **Reference shot:** v5 s08 (medium cross punches, `"smiling at the camera"` in the action) is the target look: correct, smooth motion and a natural smile. Medium framing plus an explicit expression cue works best.
- **The previs character barely matters.** v4 s03 driven by X Bot vs by jeniffer (same seed and references) rendered almost identically (PSNR ~30 dB, same poses and timing). SCAIL reads the pose, not the look. Exception: close-ups where hands touch the head need a realistic head size (X Bot's oversized head swallows the hand), so close-ups use jeniffer.
- **Floor shots need a floor in the references.** With a 20° raised camera and the standing studio references, glute bridges rendered her standing still (both characters), and side-leg lifts moved correctly but floated. With a floor-level reference (her lying on a mat) and "lying on a blue exercise mat on the floor" in the prompt, both render grounded on a mat with correct motion. The outfit then follows that reference image (no white piping), so floor references should match the main outfit.
- **Remaining artefacts** (user review): fast arm swings smear at 16 fps; extracted motion has no fingers, so hands look like stiff paddles in close-ups; GVHMR depth error put the hair-tuck hand in front of the face; small extraction jitter looks twitchy in close-ups. Fixes in the previs: relaxed finger curl (which only took effect from 9 December 2026, see [MOTION_LIBRARY.md](MOTION_LIBRARY.md)), a smoothing window for close-ups (`smooth`), and later frame interpolation in assembly.
