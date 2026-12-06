import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Bone,
  Group,
  VectorKeyframeTrack,
  AnimationClip,
  Vector3,
} from "three";
import {
  mapHumanoid,
  joints,
  jointAliases,
  normalizeBoneName,
} from "../src/characters/boneMap";
import { nativeMotion, solveLimb } from "../src/animation/skinnedMotion";
import type { Character } from "../src/characters/skinned";
import {
  detectionSummary,
  evaluateMotion,
  interpolateTruth,
} from "../src/evaluation/metrics";
import {
  poseIndices,
  type SkeletonFrame,
  type PoseFrame,
} from "../src/evaluation/types";

test("canonical mapping handles namespaces and FBX skin helpers without confusing clavicles", () => {
  const root = new Group();
  for (const key of joints) {
    const bone = new Bone();
    bone.name = `mixamorig1${jointAliases[key]}`;
    root.add(bone);
    if (key === "chest") {
      const helper = new Bone();
      helper.name = bone.name;
      bone.add(helper);
    }
  }
  const map = mapHumanoid(root);
  assert.equal(map.leftShoulder!.name, "mixamorig1LeftArm");
  assert.equal(map.leftClavicle!.name, "mixamorig1LeftShoulder");
  assert.equal(normalizeBoneName("mixamorig1:LeftForeArm"), "leftforearm");
  assert.equal(map.chest!.parent, root);
  const duplicate = new Bone();
  duplicate.name = "mixamorig2Hips";
  root.add(duplicate);
  assert.throws(() => mapHumanoid(root), /Ambiguous hips/);
  assert.equal(
    mapHumanoid(root, { hips: "mixamorig1Hips" }).hips!.name,
    "mixamorig1Hips",
  );
  assert.throws(() => mapHumanoid(new Group()), /Missing humanoid/);
});
test("native track seeking writes the same pose after repeats, reverse seeks and external reset", () => {
  const root = new Group(),
    bone = new Bone();
  bone.name = "hip";
  root.add(bone);
  const clip = new AnimationClip("native", 2, [
    new VectorKeyframeTrack(
      "hip.position",
      [0, 1, 2],
      [0, 0, 0, 1, 0, 0, 0, 0, 0],
    ),
  ]);
  const evaluate = nativeMotion(
    {
      root,
      group: root,
      reset() {
        bone.position.set(0, 0, 0);
        root.updateMatrixWorld(true);
      },
    } as Character,
    clip,
  );
  evaluate(0.5);
  assert.equal(bone.position.x, 0.5);
  evaluate(0.5);
  assert.equal(bone.position.x, 0.5);
  evaluate(1.7);
  evaluate(0.5);
  assert.equal(bone.position.x, 0.5);
  evaluate(2.5);
  assert.equal(bone.position.x, 0.5);
});
test("two-bone solver reaches world targets and preserves bone lengths", () => {
  const root = new Group(),
    upper = new Bone(),
    lower = new Bone(),
    end = new Bone();
  root.add(upper);
  upper.add(lower);
  lower.add(end);
  lower.position.y = -0.45;
  end.position.y = -0.43;
  root.updateMatrixWorld(true);
  const target = new Vector3(0.2, -0.75, 0.05);
  solveLimb(upper, lower, end, target, new Vector3(0, 0, 1));
  assert.ok(end.getWorldPosition(new Vector3()).distanceTo(target) < 1e-10);
  assert.ok(
    Math.abs(
      lower
        .getWorldPosition(new Vector3())
        .distanceTo(upper.getWorldPosition(new Vector3())) - 0.45,
    ) < 1e-10,
  );
  assert.throws(
    () =>
      solveLimb(upper, lower, end, new Vector3(0, -2, 0), new Vector3(0, 0, 1)),
    /Unreachable/,
  );
});
function truth(time: number, frame = 0): SkeletonFrame {
  const t = Math.max(0, time - 0.4),
    wave = Math.sin(t * 2.7) * 0.035,
    root = Math.sin(t * 1.3) * 0.035;
  const points: Record<string, [number, number]> = {
    leftHip: [0.55 + root, 0.58],
    rightHip: [0.45 + root, 0.58],
    leftShoulder: [0.59 + root, 0.32],
    rightShoulder: [0.41 + root, 0.32],
    leftElbow: [0.64 + root + wave, 0.44],
    rightElbow: [0.36 + root - wave, 0.44],
    leftWrist: [0.65 + root + 2 * wave, 0.56],
    rightWrist: [0.35 + root - 2 * wave, 0.56],
    leftKnee: [0.56 + root + wave, 0.75],
    rightKnee: [0.44 + root - wave, 0.75],
    leftAnkle: [0.57 + root + wave, 0.93],
    rightAnkle: [0.43 + root - wave, 0.93],
  };
  return {
    time,
    frame,
    joints: Object.fromEntries(
      Object.entries(points).map(([k, p]) => [
        k,
        { image: [...p, 0], world: [p[0], 1 - p[1], 0] },
      ]),
    ),
    bounds: { min: [0, 0, 0], max: [1, 1, 1] },
    occupancy: 0.83,
    floorMin: 0,
  };
}
function pose(
  time: number,
  sourceTime = time,
  scale = 1,
  offset = 0,
): PoseFrame {
  const sample = truth(sourceTime),
    landmarks = Array.from({ length: 33 }, () => ({
      x: 0,
      y: 0,
      z: 0,
      presence: 0,
      visibility: 0,
    }));
  for (const [k, p] of Object.entries(sample.joints)) {
    const i = poseIndices[k];
    if (i !== undefined)
      landmarks[i] = {
        x: (p.image[0] - 0.5) * scale + 0.5 + offset,
        y: (p.image[1] - 0.5) * scale + 0.5 - offset,
        z: 0,
        visibility: 1,
        presence: 1,
      };
  }
  return { time, frame: Math.round(time * 24), landmarks, worldLandmarks: [] };
}
test("motion metrics use timestamps and remove framing/scale without hiding lateral motion", () => {
  const reference = Array.from({ length: 61 }, (_, i) => truth(i / 30, i)),
    candidate = Array.from({ length: 49 }, (_, i) =>
      pose(i / 24, i / 24, 0.7, 0.08),
    );
  const report = evaluateMotion(reference, candidate, 16 / 9);
  assert.ok(
    report.normalizedJointPositionError.proportionAdjustedWeightedMean! < 0.001,
  );
  assert.ok(report.lateralMovement.rmseTorsoLengths! < 0.001);
  assert.ok(report.jointAngleDeviation2DDegrees.mean! < 0.1);
  assert.equal(report.detection.essentialCompleteRate, 1);
  assert.equal(interpolateTruth(reference, 3), null);
});
test("known delay is recovered across different frame rates, and unreliable landmarks remain missing", () => {
  const reference = Array.from({ length: 91 }, (_, i) => truth(i / 30, i)),
    candidate = Array.from({ length: 73 }, (_, i) =>
      pose(i / 24, Math.max(0, i / 24 - 0.2)),
    );
  const report = evaluateMotion(reference, candidate, 16 / 9);
  assert.ok(
    Math.abs(report.temporalSynchronization.bestLag!.lagSeconds - 0.2) < 0.04,
  );
  assert.ok(Math.abs(report.motionOnset.delaySeconds! - 0.2) < 0.08);
  for (const frame of candidate) frame.landmarks[13]!.visibility = 0.1;
  assert.equal(
    detectionSummary(candidate).perJoint.leftElbow.missingFrames.length,
    73,
  );
  for (const frame of candidate)
    for (const p of frame.landmarks) p.presence = 0;
  const empty = evaluateMotion(reference, candidate, 16 / 9);
  assert.equal(
    empty.normalizedJointPositionError.proportionAdjustedWeightedMean,
    null,
  );
  assert.equal(empty.temporalSynchronization.bestLag, null);
  assert.equal(empty.detection.detectionRate, 1);
  assert.equal(empty.detection.essentialCompleteRate, 0);
});

test("proportion adjustment removes limb length differences while preserving joint angles", () => {
  const reference = Array.from({ length: 61 }, (_, i) => truth(i / 30, i));
  const candidate = Array.from({ length: 61 }, (_, i) => pose(i / 30));
  for (const frame of candidate)
    for (const chain of [
      [11, 13, 15],
      [12, 14, 16],
      [23, 25, 27],
      [24, 26, 28],
    ]) {
      const [a, b, c] = chain.map((i) => ({ ...frame.landmarks[i]! }));
      const lower = frame.landmarks[chain[1]!]!,
        end = frame.landmarks[chain[2]!]!;
      lower.x = a!.x + (b!.x - a!.x) * 1.15;
      lower.y = a!.y + (b!.y - a!.y) * 1.15;
      end.x = lower.x + (c!.x - b!.x) * 1.15;
      end.y = lower.y + (c!.y - b!.y) * 1.15;
    }
  const report = evaluateMotion(reference, candidate, 16 / 9);
  assert.ok(
    report.normalizedJointPositionError.torsoNormalizedWeightedMean! > 0.03,
  );
  assert.ok(
    report.normalizedJointPositionError.proportionAdjustedWeightedMean! < 1e-10,
  );
  assert.ok(report.jointAngleDeviation2DDegrees.mean! < 1e-6);
});
