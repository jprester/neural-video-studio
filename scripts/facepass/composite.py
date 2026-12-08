"""Paste the face from a closer render of the same motion onto a full-body render.

Full-body SCAIL renders give the face only ~35 px, so fast moves smear it. A
second render of the same skeleton framed waist-up has a face about 2.5x
larger. export-passes writes every joint's image position per frame
(ground-truth.json), but SCAIL draws the performer with the reference's
proportions (about 18% larger than the rig), so the rig's head is not where
the rendered face is. Per render we therefore fit one mapping from rig head to
rendered face (scale + offset, least squares over the frames where YuNet finds
the face, which is nearly all of them), then take every frame's face position
from the rig. That is smooth and exact in time, unlike raw detections.
Per frame, a similarity transform from the two face frames (centre plus the
scaled head -> headTop vector) warps the close render onto the full one; only a
feathered face oval is pasted (the hair moves differently in the two renders),
colour-matched to the full-body frame.

Needs opencv-python-headless and the YuNet model
(opencv_zoo face_detection_yunet_2023mar.onnx).

python composite.py FULL.mp4 FULL_GT.json CLOSE.mp4 CLOSE_GT.json OUT.mp4 --yunet yunet.onnx [--gt-offset N] [--debug]

--gt-offset: the clips are a chunk starting at this frame of the ground truth.
"""
import argparse
import json

import cv2
import numpy as np

RADIUS_X, RADIUS_Y = 0.40, 0.50  # face oval, in units of the detected face height
FEATHER = 0.12


def read(path):
    cap = cv2.VideoCapture(path)
    out = []
    while True:
        ok, f = cap.read()
        if not ok:
            return out
        out.append(f)


def rig_head(gt_path, w, h):
    rows = []
    for f in json.load(open(gt_path))["frames"]:
        j = f["joints"]
        rows.append([j["head"]["image"][0] * w, j["head"]["image"][1] * h, j["headTop"]["image"][0] * w, j["headTop"]["image"][1] * h])
    return np.array(rows)


def fit(frames, rig, yunet):
    """Per-render mapping rig head -> rendered face centre, and face height per rig head length."""
    h, w = frames[0].shape[:2]
    det = cv2.FaceDetectorYN.create(yunet, "", (w * 2, h * 2), 0.6)
    A, b, ratio = [], [], []
    for f, r in zip(frames, rig):
        _, faces = det.detect(cv2.resize(f, (w * 2, h * 2), interpolation=cv2.INTER_CUBIC))
        if faces is None:
            continue
        x, y, fw, fh = faces[0][:4] / 2
        A += [[r[0], 1, 0], [r[1], 0, 1]]
        b += [x + fw / 2, y + fh / 2]
        ratio.append(fh / np.hypot(r[2] - r[0], r[3] - r[1]))
    if len(ratio) < len(frames) // 3:
        raise SystemExit(f"face found in only {len(ratio)}/{len(frames)} frames")
    (s, tx, ty), res, *_ = np.linalg.lstsq(np.array(A), np.array(b), rcond=None)
    rms = float(np.sqrt(res[0] / len(b))) if len(res) else 0.0
    return s, tx, ty, float(np.median(ratio)), len(ratio), rms


def face_frames(rig, s, tx, ty, ratio):
    """Per frame: face centre and an 'up' vector whose length is the face height."""
    c = np.stack([s * rig[:, 0] + tx, s * rig[:, 1] + ty], 1)
    up = rig[:, 2:4] - rig[:, 0:2]
    up = up / np.linalg.norm(up, axis=1, keepdims=True) * (ratio * np.linalg.norm(rig[:, 2:4] - rig[:, 0:2], axis=1, keepdims=True))
    return c, up


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("full"), ap.add_argument("full_gt"), ap.add_argument("close"), ap.add_argument("close_gt"), ap.add_argument("out")
    ap.add_argument("--yunet", required=True)
    ap.add_argument("--gt-offset", type=int, default=0)
    ap.add_argument("--debug", action="store_true")
    a = ap.parse_args()
    full, close = read(a.full), read(a.close)
    n = min(len(full), len(close))
    H, W = full[0].shape[:2]
    ch, cw = close[0].shape[:2]
    o = a.gt_offset
    rf, rc = rig_head(a.full_gt, W, H)[o : o + n], rig_head(a.close_gt, cw, ch)[o : o + n]
    if len(rf) < n or len(rc) < n:
        raise SystemExit(f"ground truth has too few frames for offset {o} + {n}")
    ff, fc = fit(full[:n], rf, a.yunet), fit(close[:n], rc, a.yunet)
    print(f"full fit: scale {ff[0]:.3f}, face/head {ff[3]:.2f}, {ff[4]}/{n} detections, rms {ff[5]:.1f}px")
    print(f"close fit: scale {fc[0]:.3f}, face/head {fc[3]:.2f}, {fc[4]}/{n} detections, rms {fc[5]:.1f}px")
    cF, uF = face_frames(rf, *ff[:4])
    cC, uC = face_frames(rc, *fc[:4])
    vw = cv2.VideoWriter(a.out + ".tmp.mp4", cv2.VideoWriter_fourcc(*"mp4v"), 16, (W, H))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    for i in range(n):
        # Similarity mapping the full frame's face (centre, up) onto the close one's.
        zf, zc = complex(*uF[i]), complex(*uC[i])
        k = zc / zf
        m = complex(*cC[i]) - k * complex(*cF[i])
        M = np.float32([[k.real, -k.imag, m.real], [k.imag, k.real, m.imag]])
        warped = cv2.warpAffine(close[i], M, (W, H), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
        fh = abs(zf)
        # Oval aligned with the head axis.
        ux, uy = uF[i] / fh
        dx, dy = xx - cF[i][0], yy - cF[i][1]
        along, across = -(dx * ux + dy * uy), dx * uy - dy * ux
        d = np.sqrt((across / (RADIUS_X * fh)) ** 2 + (along / (RADIUS_Y * fh)) ** 2)
        alpha = np.clip((1 - d) / FEATHER + 0.5, 0, 1)[..., None]
        patch, base = warped.astype(np.float32), full[i].astype(np.float32)
        wsum = alpha.sum() + 1e-6
        patch += (base * alpha).sum((0, 1)) / wsum - (patch * alpha).sum((0, 1)) / wsum
        out = base * (1 - alpha) + np.clip(patch, 0, 255) * alpha
        out = out.astype(np.uint8)
        if a.debug:
            cv2.ellipse(out, (int(cF[i][0]), int(cF[i][1])), (int(RADIUS_X * fh), int(RADIUS_Y * fh)),
                        float(np.degrees(np.arctan2(ux, -uy))), 0, 360, (0, 255, 0), 1)
        vw.write(out)
    vw.release()
    import subprocess
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", a.out + ".tmp.mp4", "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", a.out], check=True)
    import os
    os.remove(a.out + ".tmp.mp4")
    print(a.out)


if __name__ == "__main__":
    main()
