# GVHMR on a RunPod pod (video → SMPL motion)

Tested 7 December 2026 on an A100 SXM 80 GB (any pre-Blackwell GPU with ≥ 16 GB works; GVHMR pins torch 2.3 + cu121, which has no Blackwell kernels). Image: `runpod/pytorch:2.2.0-py3.10-cuda12.1.1-devel-ubuntu22.04`, port `8000/http`. Setup took 3 min, extraction about 55 s per 5 s clip.

1. Start the file server (token in env, never committed): `XFER_TOKEN=… nohup python xfer.py &`. It serves `/workspace/x` at `https://<pod>-8000.proxy.runpod.net`; PUT uploads, GET downloads, header `X-Token`.
2. `bash setup.sh` installs GVHMR and its checkpoints (Hugging Face mirror `ryanrudes/gvhmr`).
3. Upload the clips to `clips/` and the SMPL/SMPL-X models (from `../../assets/body-models/gvhmr/`) to `body_models/{smpl,smplx}/`, then `ln -sfn /workspace/x/body_models /workspace/GVHMR/inputs/checkpoints/body_models`.
4. `bash extract.sh` (static camera, `-s`), then `cd GVHMR && python /workspace/x/topnz.py` writes one `.npz` per clip.
5. Download `out/<clip>.npz` and `out/<clip>-<clip>_3_incam_global_horiz.mp4` (the overlay, saved at 30 fps regardless of the source rate), terminate the pod, and convert locally:
   `yarn motion:from-smpl raw/<clip>.npz ../../assets/animations/generated/kling-<clip>.bvh --fps 24`.
