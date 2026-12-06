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

`--camera orbit --orbit-degrees 30` adds an eased azimuth arc around the subject, for camera-adherence tests.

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

Node IDs come from the exported workflow. Get API JSON by loading the official template in the pod's ComfyUI and choosing *Export (API)*; commit it under `workflows/`.

## GPU session runbook

Cost policy for occasional sessions (1–2 hours a week, irregular): **no persistent storage**. Network volumes bill per GB-hour from creation until deletion, and a stopped pod still bills its volume disk at a higher rate. So each session creates a pod, downloads weights (~80 GB for SCAIL-2 + VACE), works, then **terminates** it. At pod download speeds the re-download costs minutes of GPU time, less than a month of idle storage. Revisit if sessions become frequent.

1. Agree on GPU, price, duration and cap in chat. Claude creates the pod only after an explicit go.
2. Official ComfyUI template, container disk ≥150 GB, CUDA floor pinned. Prefer RTX PRO 6000 96 GB (no offloading at fp16); compare a 48 GB A40/A6000 later for cost per second.
3. Inside the pod: arm a stop timer, e.g. `nohup sh -c 'sleep 2h; runpodctl pod stop $RUNPOD_POD_ID' >/dev/null 2>&1 &` (REST has no stop-timer field), then run `bash pod/setup-models.sh all`.
4. Export API workflows, then run the benchmark with `yarn comfy:run`.
5. Download results (automatic), then **terminate** the pod and confirm with a fresh read that it is gone.

The ComfyUI proxy URL has no authentication. Keep sessions short, or use an SSH tunnel.

## First-session experiment plan

1. SCAIL-2 e2e: b1 `driving.mp4` + `driving_mask_e2e.mp4` + identity, 3 seeds, 8-step Lightx2v and 40-step base.
2. SCAIL-2 pose-driven: b1 `rendered_v2.mp4` + `rendered_mask_v2.mp4`, same seeds.
3. b3 (overhead hands) with the better mode.
4. VACE 14B depth + identity reference on b2 (orbit): camera adherence. VACE 1.3B for speed.
5. For every run: wall time → cost per generated second; pose metrics with `yarn pose:analyze --role candidate` against each shot's `ground-truth.json`.
