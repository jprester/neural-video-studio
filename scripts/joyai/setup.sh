#!/usr/bin/env bash
# Run only on an authorized disposable Linux GPU host. No provider API calls.
set -euo pipefail
cd "$(dirname "$0")"
sha256sum -c SHA256SUMS
[[ ${1:-} == --install ]] || { echo "Verified only. Use --install on the approved pod."; exit 0; }
for tool in git python3.10 nvcc g++ ffmpeg ffprobe; do command -v "$tool"; done
nvcc --list-gpu-code | grep 'sm_120'
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv
df -h .
rev=079ac87bd7532e1499ad668460e913c314f0e41d
if [[ ! -d joy/.git ]]; then
  git init -q joy
  git -C joy remote add origin https://github.com/jd-opensource/JoyAI-Video-Edit.git
fi
git -C joy fetch --depth 1 origin "$rev"
git -C joy checkout --detach "$rev"
python3.10 -m venv .venv
source .venv/bin/activate
python -m pip install -U pip 'setuptools<82' wheel
# Exclude the optional Qwen prompt enhancer and its dependencies.
sed '/^# Local Qwen/,$d' joy/deploy/requirements.txt > video-requirements.txt
python -m pip install -r video-requirements.txt
python -c 'import torch; assert torch.cuda.get_device_capability()==(12,0) and torch.cuda.get_device_properties(0).total_memory>90*1024**3'
# Official light build, BF16 instead of FP8. No CUTLASS checkout.
JOYOMNI_OPS_CUDA_ARCHS=120a JOYOMNI_OPS_NO_FP8=1 MAX_JOBS=4 python -m pip install --no-build-isolation ./joy/deploy/joyomni_ops
python run.py --check
PYTHONPATH="$PWD/joy/deploy" JOYOMNI_FP8_IMG=0 JOYOMNI_FP8_TXT=0 JOYOMNI_FA4_ATTN=0 JOYOMNI_SAGE_ATTN=0 python -c 'import torch, joyomni_ops; from xvideo.serving.joyomni_streaming import JoyOmniRuntime, StreamingSettings'
hf download jdopensource/JoyAI-Video-Edit --revision a70fc34d8dd8609cb25f458b2f48bb48b3c2fac6 --local-dir weights/joy --include 'dit/joyai_video_edit_dit_1101_face++.pth' 'vae/*'
hf download XiaomiMiMo/MiMo-VL-7B-RL-2508 --revision 576d4dd8f0501c1d00b386a46d3077f0b066c082 --local-dir weights/mimo
test -s weights/joy/dit/joyai_video_edit_dit_1101_face++.pth
test -s weights/joy/vae/diffusion_pytorch_model.safetensors
test -s weights/mimo/config.json
echo 'Setup complete. Inference has not started.'
