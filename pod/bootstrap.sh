#!/usr/bin/env bash
# First command on a fresh ComfyUI pod (template 7x39cme9m8). Run from /workspace
# after unpacking the bundle from `yarn session pack` there:
#   echo "$B" | base64 -d | tar xzf - --no-same-owner   (the volume refuses chown)
#   bash bootstrap.sh PROFILE STOP_MINUTES [post]
# Arms the auto-stop, starts the file server, downloads weights for PROFILE
# (see setup-models.sh) and, with "post", installs SeedVR2 + RIFE for post.sh.
# Everything long runs detached; progress goes to /workspace/*.log.
set -euo pipefail
profile="$1"; minutes="$2"; post="${3:-}"
cd /workspace
nohup sh -c "sleep $((minutes * 60)); runpodctl pod stop \$RUNPOD_POD_ID || runpodctl stop pod \$RUNPOD_POD_ID" > /workspace/stop.log 2>&1 &
echo "auto-stop in $minutes min"
nohup python3 xfer.py > /workspace/xfer.log 2>&1 &
nohup bash setup-models.sh "$profile" > /workspace/setup.log 2>&1 &
if [[ "$post" == post ]]; then
  nohup sh -c '
    git clone -q --depth 1 https://github.com/Fannovel16/ComfyUI-Frame-Interpolation /workspace/ComfyUI-Frame-Interpolation &&
    curl -sSfL -o /workspace/rife47.pth https://huggingface.co/marduk191/rife/resolve/main/rife47.pth &&
    cd /workspace/runpod-slim/ComfyUI/custom_nodes &&
    git clone -q --depth 1 https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler &&
    ../.venv-cu132/bin/python -m pip install -q -r ComfyUI-SeedVR2_VideoUpscaler/requirements.txt &&
    mkdir -p /local/seedvr2 && echo POST-TOOLS-OK' > /workspace/post-setup.log 2>&1 &
fi
echo "bootstrap started: profile=$profile post=${post:-no}"
