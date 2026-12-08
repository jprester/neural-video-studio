"""Double a video's frame rate with RIFE 4.7, on the GPU pod.

Runs with the pod's ComfyUI Python, reusing the RIFE architecture from
ComfyUI-Frame-Interpolation (MIT, cloned outside custom_nodes so ComfyUI does
not load it). At cut boundaries the in-between frame repeats the outgoing
frame instead of morphing one shot into the next.

  /workspace/runpod-slim/ComfyUI/.venv-cu132/bin/python interp.py IN.mp4 OUT.mp4 --cuts 61,122 [--comfy DIR] [--node DIR] [--weights rife47.pth]

Audio, if any, is copied from IN. Weights: https://huggingface.co/marduk191/rife/resolve/main/rife47.pth
"""
import argparse
import json
import subprocess
import sys

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("src")
ap.add_argument("dst")
ap.add_argument("--cuts", default="", help="comma-separated frame indices where a new shot starts")
ap.add_argument("--comfy", default="/workspace/runpod-slim/ComfyUI")
ap.add_argument("--node", default="/workspace/ComfyUI-Frame-Interpolation")
ap.add_argument("--weights", default="/workspace/rife47.pth")
args = ap.parse_args()

sys.path.insert(0, args.comfy)
sys.path.insert(0, args.node)
import torch  # noqa: E402
from vfi_models.rife.rife_arch import IFNet  # noqa: E402

probe = json.loads(subprocess.check_output([
    "ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames",
    "-show_entries", "stream=width,height,r_frame_rate,nb_read_frames", "-of", "json", args.src,
]))["streams"][0]
w, h = probe["width"], probe["height"]
num, den = map(int, probe["r_frame_rate"].split("/"))
cuts = {int(c) for c in args.cuts.split(",") if c}

frames = np.frombuffer(
    subprocess.check_output(["ffmpeg", "-v", "error", "-i", args.src, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]),
    np.uint8,
).reshape(-1, h, w, 3)

device = torch.device("cuda")
model = IFNet(arch_ver="4.7")
model.load_state_dict(torch.load(args.weights, map_location="cpu", weights_only=False))
model.eval().to(device)
scale_list = [8, 4, 2, 1]

enc = subprocess.Popen([
    "ffmpeg", "-v", "error", "-y",
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", f"{num * 2}/{den}", "-i", "-",
    "-i", args.src, "-map", "0:v", "-map", "1:a?", "-c:a", "copy",
    "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", args.dst,
], stdin=subprocess.PIPE)


def tensor(a):
    return torch.from_numpy(a).permute(2, 0, 1)[None].float().div(255).to(device)


with torch.inference_mode():
    for i in range(len(frames)):
        enc.stdin.write(frames[i].tobytes())
        if i + 1 == len(frames) or (i + 1) in cuts:
            mid = frames[i]  # hold across cuts and at the end
        else:
            t = torch.full((1, 1, 1, 1), 0.5, device=device)
            out = model(tensor(frames[i]), tensor(frames[i + 1]), t, scale_list, True, False)
            mid = (out.clamp(0, 1)[0, :, :h, :w].permute(1, 2, 0).mul(255).round().byte().cpu().numpy())
        enc.stdin.write(np.ascontiguousarray(mid).tobytes())
enc.stdin.close()
sys.exit(enc.wait())
