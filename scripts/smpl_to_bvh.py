"""Convert SMPL motion (video-to-motion output or AIST++) to a BVH clip.

The BVH uses the CMU joint names, so the result drops straight into the
motion library and the direction-based retargeter (src/animation/bvhMotion.ts).

  python3 scripts/smpl_to_bvh.py INPUT OUTPUT.bvh [--fps 30] [--up y|z]

INPUT formats:
  .npz  arrays global_orient (F,3), body_pose (F,63|69), transl (F,3)
        or poses (F,>=66) + trans (F,3) (AMASS-style; use --up z for AMASS)
  .pt   GVHMR results (hmr4d_results.pt, needs torch): smpl_params_global
  .pkl  AIST++ motion: smpl_poses (F,72), smpl_trans (F,3), smpl_scaling (1,)

Rest offsets are approximate mean-shape SMPL joint positions (meters). They
only need to point the right way: the retargeter uses segment directions and
keeps the character's own proportions. Needs numpy only (torch for .pt).
"""
import argparse
import pickle
import sys
from pathlib import Path

import numpy as np

# SMPL joint index -> (BVH name, parent index, approximate rest offset in m).
# Y up, the body faces +Z, the person's left is +X. The spine, neck and head
# offsets are vertical on purpose: SMPL's zero pose stands upright, and the
# retargeter aims the rig's neck along neck->head, so SMPL's anatomical forward
# lean of the head joint (~29 deg) would tip every head down (session 3).
JOINTS = [
    ("Hips", -1, (0.0, 0.0, 0.0)),
    ("LeftUpLeg", 0, (0.058, -0.082, -0.018)),
    ("RightUpLeg", 0, (-0.060, -0.091, -0.014)),
    ("LowerBack", 0, (0.0, 0.130, 0.0)),
    ("LeftLeg", 1, (0.043, -0.386, 0.008)),
    ("RightLeg", 2, (-0.043, -0.383, -0.005)),
    ("Spine", 3, (0.0, 0.140, 0.0)),
    ("LeftFoot", 4, (-0.015, -0.427, -0.037)),
    ("RightFoot", 5, (0.019, -0.420, -0.035)),
    ("Spine1", 6, (0.0, 0.056, 0.0)),
    ("LeftToeBase", 7, (0.041, -0.060, 0.122)),
    ("RightToeBase", 8, (-0.035, -0.062, 0.130)),
    ("Neck1", 9, (0.0, 0.215, 0.0)),
    ("LeftShoulder", 9, (0.072, 0.114, -0.019)),
    ("RightShoulder", 9, (-0.083, 0.112, -0.024)),
    ("Head", 12, (0.0, 0.102, 0.0)),
    ("LeftArm", 13, (0.123, 0.045, -0.019)),
    ("RightArm", 14, (-0.113, 0.047, -0.009)),
    ("LeftForeArm", 16, (0.255, -0.016, -0.023)),
    ("RightForeArm", 17, (-0.260, -0.014, -0.031)),
    ("LeftHand", 18, (0.266, 0.011, -0.006)),
    ("RightHand", 19, (-0.269, 0.007, -0.006)),
]
END_SITES = {
    "LeftToeBase": (0.0, 0.0, 0.05), "RightToeBase": (0.0, 0.0, 0.05),
    "Head": (0.0, 0.12, 0.0),
    "LeftHand": (0.08, 0.0, 0.0), "RightHand": (-0.08, 0.0, 0.0),
}


def rotvec_to_matrix(v):
    """Rodrigues: (..., 3) axis-angle -> (..., 3, 3)."""
    theta = np.linalg.norm(v, axis=-1, keepdims=True)
    axis = np.where(theta > 1e-12, v / np.maximum(theta, 1e-12), np.array([1.0, 0, 0]))
    x, y, z = axis[..., 0], axis[..., 1], axis[..., 2]
    c, s = np.cos(theta[..., 0]), np.sin(theta[..., 0])
    C = 1 - c
    return np.stack([
        np.stack([c + x * x * C, x * y * C - z * s, x * z * C + y * s], -1),
        np.stack([y * x * C + z * s, c + y * y * C, y * z * C - x * s], -1),
        np.stack([z * x * C - y * s, z * y * C + x * s, c + z * z * C], -1),
    ], -2)


def matrix_to_zyx(R):
    """R = Rz(a) @ Ry(b) @ Rx(c) -> degrees (a, b, c), BVH 'Zrotation Yrotation Xrotation'."""
    b = np.arcsin(np.clip(-R[..., 2, 0], -1, 1))
    a = np.arctan2(R[..., 1, 0], R[..., 0, 0])
    c = np.arctan2(R[..., 2, 1], R[..., 2, 2])
    # Gimbal lock (|b| = 90°): fold the roll into a.
    lock = np.abs(np.cos(b)) < 1e-6
    a = np.where(lock, np.arctan2(-R[..., 0, 1], R[..., 1, 1]), a)
    c = np.where(lock, 0.0, c)
    return np.degrees(np.stack([a, b, c], -1))


def load(path: Path):
    """-> (poses (F,22,3) axis-angle, trans (F,3) meters)."""
    if path.suffix == ".pkl":
        with open(path, "rb") as f:
            d = pickle.load(f)
        poses = np.asarray(d["smpl_poses"], dtype=np.float64).reshape(len(d["smpl_poses"]), -1, 3)
        trans = np.asarray(d["smpl_trans"], dtype=np.float64) / float(np.asarray(d.get("smpl_scaling", [1.0])).ravel()[0])
        return poses[:, :22], trans
    if path.suffix == ".pt":
        import torch  # only needed for GVHMR output

        d = torch.load(path, map_location="cpu")
        p = d.get("smpl_params_global", d)
        d = {k: v.numpy() for k, v in p.items() if hasattr(v, "numpy")}
    elif path.suffix == ".npz":
        d = dict(np.load(path))
    else:
        raise SystemExit(f"Unsupported input {path.suffix}")
    if "global_orient" in d:
        body = np.asarray(d["body_pose"], dtype=np.float64).reshape(len(d["body_pose"]), -1, 3)[:, :21]
        root = np.asarray(d["global_orient"], dtype=np.float64).reshape(-1, 1, 3)
        return np.concatenate([root, body], 1), np.asarray(d["transl"], dtype=np.float64)
    poses = np.asarray(d["poses"], dtype=np.float64)
    return poses.reshape(len(poses), -1, 3)[:, :22], np.asarray(d["trans"], dtype=np.float64)


def convert(poses, trans, fps, up="y"):
    """-> BVH text. Rotations are local (relative to the parent), as in SMPL."""
    poses = np.asarray(poses, dtype=np.float64)
    trans = np.asarray(trans, dtype=np.float64)
    if poses.shape[1:] != (22, 3) or trans.shape != (len(poses), 3):
        raise ValueError(f"expected poses (F,22,3) and trans (F,3), got {poses.shape} {trans.shape}")
    R = rotvec_to_matrix(poses)
    if up == "z":  # z-up world (AMASS) -> y-up: rotate -90° about X
        fix = np.array([[1.0, 0, 0], [0, 0, 1], [0, -1, 0]])
        R[:, 0] = fix @ R[:, 0]
        trans = trans @ fix.T
    euler = matrix_to_zyx(R)  # (F, 22, 3)

    children = {i: [j for j, (_, p, _) in enumerate(JOINTS) if p == i] for i in range(len(JOINTS))}
    lines = ["HIERARCHY"]

    def emit(i, depth):
        name, parent, offset = JOINTS[i]
        pad = "  " * depth
        lines.append(f"{pad}{'ROOT' if parent < 0 else 'JOINT'} {name}")
        lines.append(f"{pad}{{")
        lines.append(f"{pad}  OFFSET {offset[0]:.5f} {offset[1]:.5f} {offset[2]:.5f}")
        lines.append(f"{pad}  CHANNELS {6 if parent < 0 else 3} "
                     f"{'Xposition Yposition Zposition ' if parent < 0 else ''}Zrotation Yrotation Xrotation")
        for c in children[i]:
            emit(c, depth + 1)
        if not children[i]:
            e = END_SITES.get(name, (0.0, 0.05, 0.0))
            lines.append(f"{pad}  End Site")
            lines.append(f"{pad}  {{")
            lines.append(f"{pad}    OFFSET {e[0]:.5f} {e[1]:.5f} {e[2]:.5f}")
            lines.append(f"{pad}  }}")
        lines.append(f"{pad}}}")

    order = []

    def visit(i):
        order.append(i)
        for c in children[i]:
            visit(c)

    emit(0, 0)
    visit(0)
    lines += ["MOTION", f"Frames: {len(poses)}", f"Frame Time: {1.0 / fps:.7f}"]
    for f in range(len(poses)):
        values = list(trans[f])
        for i in order:
            values += list(euler[f, i])
        lines.append(" ".join(f"{v:.5f}" for v in values))
    return "\n".join(lines) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input", type=Path)
    ap.add_argument("output", type=Path)
    ap.add_argument("--fps", type=float, default=None, help="default: 60 for .pkl (AIST++), else 30")
    ap.add_argument("--up", choices=["y", "z"], default="y")
    a = ap.parse_args(argv)
    poses, trans = load(a.input)
    fps = a.fps or (60.0 if a.input.suffix == ".pkl" else 30.0)
    a.output.write_text(convert(poses, trans, fps, a.up))
    print(f"{a.output}: {len(poses)} frames at {fps:g} fps ({len(poses) / fps:.1f} s)")


if __name__ == "__main__":
    sys.exit(main())
