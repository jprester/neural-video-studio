import { test } from "node:test";
import assert from "node:assert/strict";
import {
  auditImageBounds,
  distribution,
  lateralScaleDiagnostic,
} from "../src/experiments/repeatabilityReview.server";
import type { PoseFrame, SkeletonFrame } from "../src/evaluation/types";
test("high-confidence off-image wrists flag cropping risk independently of missing/low-confidence landmarks", () => {
  const landmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    presence: 1,
    visibility: 1,
  }));
  landmarks[15]!.y = -0.05;
  landmarks[16]!.x = 1.1;
  landmarks[16]!.visibility = 0.1;
  landmarks[0]!.visibility = NaN;
  const frames: PoseFrame[] = [
    { frame: 12, time: 0.4, landmarks, worldLandmarks: [] },
    { frame: 13, time: 13 / 30, landmarks: [], worldLandmarks: [] },
  ];
  const result = auditImageBounds(frames);
  assert.deepEqual(result.perLandmark[15]!.outsideFrameIndices, [12]);
  assert.deepEqual(result.perLandmark[16]!.outsideFrameIndices, []);
  assert.deepEqual(result.perLandmark[16]!.unreliableFrameIndices, [12]);
  assert.deepEqual(result.perLandmark[0]!.unreliableFrameIndices, [12]);
  assert.deepEqual(result.perLandmark[15]!.missingFrameIndices, [13]);
  assert.deepEqual(result.groups.wrists!.outsideFrameIndices, [12]);
  assert.deepEqual(
    result.flaggedFrames.map((f) => f.frame),
    [12, 13],
  );
});

test("lateral sensitivity separates screen scaling from torso-normalized travel and exposes first-frame scale bias", () => {
  const keys = ["leftHip", "rightHip", "leftShoulder", "rightShoulder"],
    indices = [23, 24, 11, 12];
  const truth: SkeletonFrame[] = Array.from({ length: 3 }, (_, i) => ({
    frame: i,
    time: i,
    bounds: { min: [0, 0, 0], max: [1, 1, 1] },
    occupancy: 1,
    floorMin: 0,
    joints: Object.fromEntries(
      keys.map((k, j) => [
        k,
        {
          world: [0, 0, 0] as [number, number, number],
          image: [
            0.4 + i * 0.1 + (j % 2 ? 0.02 : -0.02),
            j < 2 ? 0.5 : 0.3,
            0,
          ] as [number, number, number],
        },
      ]),
    ),
  }));
  const candidate: PoseFrame[] = truth.map((t, i) => {
    const landmarks = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      presence: 1,
      visibility: 1,
    }));
    keys.forEach((k, j) => {
      const p = t.joints[k]!.image;
      landmarks[indices[j]!] = {
        x: p[0] * 2 - 0.5,
        y: p[1] * 2 - 0.5,
        z: 0,
        presence: 1,
        visibility: 1,
      };
    });
    return { frame: i, time: i, landmarks, worldLandmarks: [] };
  });
  const a = lateralScaleDiagnostic(candidate, truth, 16 / 9)!;
  assert.ok(Math.abs(a.screenTravelRatio - 2) < 1e-10);
  assert.ok(Math.abs(a.originalFirstTorsoRatio - 1) < 1e-10);
  assert.ok(Math.abs(a.posthocMedianTorsoRatio - 1) < 1e-10);
  candidate[0]!.landmarks[11]!.y -= 0.2;
  candidate[0]!.landmarks[12]!.y -= 0.2;
  const b = lateralScaleDiagnostic(candidate, truth, 16 / 9)!;
  assert.ok(Math.abs(b.originalFirstTorsoRatio - 2 / 3) < 1e-10);
  assert.ok(Math.abs(b.posthocMedianTorsoRatio - 1) < 1e-10);
});
test("three-take summary retains failed/missing takes rather than imputing zero or shrinking denominator", () => {
  assert.deepEqual(distribution([0.02, null, 0.06]), {
    available: 2,
    scheduled: 3,
    missing: 1,
    min: 0.02,
    max: 0.06,
    median: 0.04,
  });
  assert.deepEqual(distribution([null, null, null]), {
    available: 0,
    scheduled: 3,
    missing: 3,
    min: null,
    max: null,
    median: null,
  });
  assert.equal(distribution([0.03, 0.01, 0.02]).median, 0.02);
});
