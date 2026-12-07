#!/bin/bash
# GVHMR install on runpod/pytorch:2.2.0-py3.10-cuda12.1.1-devel-ubuntu22.04
set -ex
cd /workspace
apt-get update -qq && apt-get install -y -qq ffmpeg python3-tk > /dev/null  # demo.py imports tkinter
git clone -q https://github.com/zju3dv/GVHMR
cd GVHMR
pip install -q -r requirements.txt
pip install -q -e .
pip install -q -U "huggingface_hub[cli]"
python - <<'PY'
from huggingface_hub import snapshot_download
snapshot_download("ryanrudes/gvhmr", local_dir="inputs/checkpoints", allow_patterns=["gvhmr/*","hmr2/*","vitpose/*","yolo/*"])
PY
ls -laR inputs/checkpoints
echo SETUP-DONE
