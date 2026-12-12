# Experiment E · JoyAI-Video-Edit 1.1

This package does not authorize spending. Confirm an explicit session cap including setup and disk before renting. Use one RTX PRO 6000 96 GB with a Linux CUDA 12.8 development image, nvcc, g++, git, Python 3.10 with venv, FFmpeg with libx264, and ffprobe. Allow 200 GB of disposable disk. Check the actual rate, set a termination deadline allowing time for transfer, and terminate on completion or failure. No persistent volume. No public server.

Upload only joyai-E.tar.gz. Extract into a fresh directory on the pod. Use bash there.

```bash
set -eo pipefail
sha256sum -c SHA256SUMS
bash setup.sh --install 2>&1 | tee setup.log
.venv/bin/python -u run.py --run E1 E2 E3 E4 2>&1 | tee inference.log
sha256sum E*.mp4 > outputs.sha256
```

The installer pins the source and checkpoint revisions. It builds the upstream light CUDA extension for sm_120a and uses BF16 with PyTorch attention. This skips CUTLASS, Qwen prompt enhancement and the streaming web server. The first GPU run is experimental. The real-time FP8 benchmark does not predict this configuration's speed. Stop on errors and collect any completed clips and diagnostics. Do not retry beyond the authorized cap. A subset such as --run E2 is supported. Existing outputs and partial files block overwrite.

| Take | Source | Frames | Baseline in D |
|---|---|---:|---|
| E1 | Solo plain | 48 | D1 |
| E2 | Solo clay | 48 | D7 |
| E3 | Trio plain | 92 | D2 |
| E4 | Trio clay | 92 | D8 |

Check 1248×720 at 24 fps. Each input preserves the full frame with thin black bars above and below. Reference stills match D byte for byte. One reference per shot. Both layouts share prompts, seed 42 and two steps. The driver feeds all frames sequentially, flushes any partial chunk and checks returned frame indices. No LTX padding. Only the first 46 solo frames are in the edit.

Download E*.mp4, outputs.sha256 and logs to the local joyai-E/renders folder. Verify hashes before termination if time permits. Confirm deletion and record elapsed time and total spend. Keep logs private.

Watch at normal speed first. Compare with the retimed originals in ../ltx-D/happywan and the matching D renders. Pay attention to solo frames 13, 26, 34 and 42, then trio frames 42–46. Check facial continuity, hand contact, body shape, costume assignments, camera and beat timing. A visually broken take fails even when every pose matches.

Upstream source and installation instructions are in https://github.com/jd-opensource/JoyAI-Video-Edit/blob/079ac87bd7532e1499ad668460e913c314f0e41d/DEPLOYMENT.md
