"""Head-crop restoration: the cheaper alternative to a second render.

extract: cut a fixed-size window that follows the face (rig head mapped to
the rendered face, as in composite.py) out of a full-body render. Upscale that
crop with SeedVR2 at 4x, so the restorer sees the face at 4x instead of 2x.
paste: put the restored crop back into the 2x-upscaled full render, scaled to
2x, through a feathered face oval.

python headcrop.py extract FULL.mp4 FULL_GT.json CROP.mp4 --yunet yunet.onnx [--size 128]
python headcrop.py paste UP_FULL.mp4 CROP.json UP_CROP.mp4 OUT.mp4
"""
import argparse
import json
import subprocess

import cv2
import numpy as np

from composite import FEATHER, RADIUS_X, RADIUS_Y, face_frames, fit, read, rig_head


def encode(tmp, out):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", out], check=True)


def extract(a):
    frames = read(a.full)
    H, W = frames[0].shape[:2]
    rig = rig_head(a.gt, W, H)[: len(frames)]
    f = fit(frames, rig, a.yunet)
    c, up = face_frames(rig, *f[:4])
    vw = cv2.VideoWriter(a.out + ".tmp.mp4", cv2.VideoWriter_fourcc(*"mp4v"), 16, (a.size, a.size))
    for img, ci in zip(frames, c):
        vw.write(cv2.getRectSubPix(img, (a.size, a.size), (float(ci[0]), float(ci[1]))))
    vw.release()
    encode(a.out + ".tmp.mp4", a.out)
    json.dump({"size": a.size, "centre": c.tolist(), "up": up.tolist()}, open(a.out.rsplit(".", 1)[0] + ".json", "w"))
    print(a.out)


def paste(a):
    meta = json.load(open(a.meta))
    full, crop = read(a.full), read(a.crop)
    H, W = full[0].shape[:2]
    scale = 2.0  # the full render was upscaled 2x
    size = int(meta["size"] * scale)
    vw = cv2.VideoWriter(a.out + ".tmp.mp4", cv2.VideoWriter_fourcc(*"mp4v"), 16, (W, H))
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) - (size - 1) / 2
    for i, (base, patch) in enumerate(zip(full, crop)):
        cx, cy = (np.array(meta["centre"][i]) * scale)
        ux, uy = np.array(meta["up"][i])
        fh = np.hypot(ux, uy) * scale
        ux, uy = ux / np.hypot(ux, uy), uy / np.hypot(ux, uy)
        along, across = xx * ux + yy * uy, xx * uy - yy * ux
        d = np.sqrt((across / (RADIUS_X * fh)) ** 2 + (along / (RADIUS_Y * fh)) ** 2)
        alpha = np.clip((1 - d) / FEATHER + 0.5, 0, 1)[..., None]
        patch = cv2.resize(patch, (size, size), interpolation=cv2.INTER_AREA).astype(np.float32)
        # Sub-pixel placement: shift the patch so its centre lands on (cx, cy).
        x0, y0 = int(np.floor(cx - size / 2)), int(np.floor(cy - size / 2))
        shift = np.float32([[1, 0, cx - size / 2 - x0], [0, 1, cy - size / 2 - y0]])
        patch = cv2.warpAffine(patch, shift, (size, size), borderMode=cv2.BORDER_REPLICATE)
        alpha = cv2.warpAffine(alpha, shift, (size, size))[..., None]
        xa, ya, xb, yb = max(x0, 0), max(y0, 0), min(x0 + size, W), min(y0 + size, H)
        region = base[ya:yb, xa:xb].astype(np.float32)
        p = patch[ya - y0 : yb - y0, xa - x0 : xb - x0]
        al = alpha[ya - y0 : yb - y0, xa - x0 : xb - x0]
        wsum = al.sum() + 1e-6
        p = p + (region * al).sum((0, 1)) / wsum - (p * al).sum((0, 1)) / wsum
        base = base.copy()
        base[ya:yb, xa:xb] = (region * (1 - al) + np.clip(p, 0, 255) * al).astype(np.uint8)
        vw.write(base)
    vw.release()
    encode(a.out + ".tmp.mp4", a.out)
    print(a.out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("extract")
    e.add_argument("full"), e.add_argument("gt"), e.add_argument("out")
    e.add_argument("--yunet", required=True)
    e.add_argument("--size", type=int, default=128)
    p = sub.add_parser("paste")
    p.add_argument("full"), p.add_argument("meta"), p.add_argument("crop"), p.add_argument("out")
    a = ap.parse_args()
    extract(a) if a.cmd == "extract" else paste(a)
