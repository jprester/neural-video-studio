"""python3 -m unittest tests/test_smpl_to_bvh.py (numpy only)."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import smpl_to_bvh as s  # noqa: E402


def euler_to_matrix(deg):
    a, b, c = np.radians(deg)
    rz = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
    ry = np.array([[np.cos(b), 0, np.sin(b)], [0, 1, 0], [-np.sin(b), 0, np.cos(b)]])
    rx = np.array([[1, 0, 0], [0, np.cos(c), -np.sin(c)], [0, np.sin(c), np.cos(c)]])
    return rz @ ry @ rx


def synthetic(frames=90):
    """Jumping-jack pattern: arms down -> overhead, legs open, small hop."""
    t = np.linspace(0, 1, frames)
    swing = 0.5 - 0.5 * np.cos(2 * np.pi * 2 * t)  # 0..1, two reps
    poses = np.zeros((frames, 22, 3))
    arm = np.radians(-70 + 150 * swing)  # left arm angle about +z from T-pose
    poses[:, 16, 2] = arm  # L_shoulder
    poses[:, 17, 2] = -arm  # R_shoulder
    poses[:, 1, 2] = np.radians(18) * swing  # L_hip out
    poses[:, 2, 2] = -np.radians(18) * swing  # R_hip out
    trans = np.zeros((frames, 3))
    trans[:, 1] = 0.9 + 0.05 * swing
    return poses, trans


class SmplToBvh(unittest.TestCase):
    def test_euler_roundtrip(self):
        rng = np.random.default_rng(1)
        v = rng.normal(size=(500, 3)) * 1.2
        R = s.rotvec_to_matrix(v)
        for Ri, e in zip(R, s.matrix_to_zyx(R)):
            np.testing.assert_allclose(euler_to_matrix(e), Ri, atol=1e-9)

    def test_rodrigues_matches_known_rotation(self):
        R = s.rotvec_to_matrix(np.array([0, 0, np.pi / 2]))
        np.testing.assert_allclose(R @ [1, 0, 0], [0, 1, 0], atol=1e-12)

    def test_bvh_structure(self):
        poses, trans = synthetic(10)
        text = s.convert(poses, trans, 30)
        self.assertIn("ROOT Hips", text)
        for name in ["Spine1", "Neck1", "LeftForeArm", "RightToeBase", "LeftShoulder"]:
            self.assertIn(f"JOINT {name}", text)
        motion = text.split("MOTION\n")[1].splitlines()
        self.assertEqual(motion[0], "Frames: 10")
        self.assertEqual(len(motion[2].split()), 3 + 22 * 3)
        self.assertEqual(len(motion), 12)

    def test_z_up_is_rotated_to_y_up(self):
        poses = np.zeros((1, 22, 3))
        text = s.convert(poses, np.array([[0.0, 0.0, 1.0]]), 30, up="z")
        values = [float(v) for v in text.split("MOTION\n")[1].splitlines()[2].split()]
        np.testing.assert_allclose(values[:3], [0, 1, 0], atol=1e-9)


if __name__ == "__main__":
    unittest.main()
