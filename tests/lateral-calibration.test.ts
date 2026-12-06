import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calibrationCases,
  projectCalibrationTruth,
  idealPose,
  measureLateral,
  perturbIdeal,
  type CameraSpec,
} from "../src/evaluation/lateralCalibration";
import type { SkeletonFrame } from "../src/evaluation/types";
const camera: CameraSpec = {
  position: [0, 1, 5],
  target: [0, 1, 0],
  fov: 32,
  aspect: 16 / 9,
  near: 0.1,
  far: 50,
};
const frames: SkeletonFrame[] = Array.from({ length: 150 }, (_, i) => ({
  frame: i,
  time: i / 30,
  bounds: { min: [-1, 0, 0], max: [1, 2, 0] },
  occupancy: 0.8,
  floorMin: 0,
  joints: Object.fromEntries(
    ["leftHip", "rightHip", "leftShoulder", "rightShoulder"].map((k, j) => [
      k,
      {
        world: [
          Math.sin((i / 150) * Math.PI * 4) * 0.25 + (j % 2 ? 0.1 : -0.1),
          j < 2 ? 0.9 : 1.4,
          0,
        ] as [number, number, number],
        image: [0, 0, 0] as [number, number, number],
      },
    ]),
  ),
}));
const project = (id: string) =>
  projectCalibrationTruth(
    frames,
    camera,
    calibrationCases.find((c) => c.id === id)!,
  );
test("known 3D projection separates travel from uniform zoom, reframe and torso proportions", () => {
  const baseline = project("baseline"),
    original = structuredClone(frames);
  for (const id of ["baseline", "zoom-out", "reframe"]) {
    const m = measureLateral(idealPose(project(id)), baseline, 16 / 9);
    assert.ok(Math.abs(m.firstTorsoTravelRatio! - 1) < 1e-10);
    assert.ok(Math.abs(m.medianTorsoTravelRatio! - 1) < 1e-10);
  }
  const travel = measureLateral(
    idealPose(project("travel-125")),
    baseline,
    16 / 9,
  );
  assert.ok(Math.abs(travel.firstTorsoTravelRatio! - 1.25) < 1e-10);
  const torso = measureLateral(
    idealPose(project("short-torso")),
    baseline,
    16 / 9,
  );
  assert.ok(Math.abs(torso.screenTravelRatio! - 1) < 1e-10);
  assert.ok(Math.abs(torso.medianTorsoTravelRatio! - 1 / 0.85) < 1e-10);
  assert.deepEqual(frames, original);
});
test("first-frame measurement error changes the original estimate while median scale remains stable", () => {
  const truth = project("baseline"),
    pose = perturbIdeal(idealPose(truth), "first-torso-bias", 1280, 720),
    m = measureLateral(pose, truth, 16 / 9);
  assert.ok(Math.abs(m.firstTorsoTravelRatio! - 1 / 0.85) < 1e-10);
  assert.ok(Math.abs(m.medianTorsoTravelRatio! - 1) < 1e-10);
});
test("missing peaks expose incomplete amplitude coverage rather than concealing it behind a unit ratio", () => {
  const truth = project("baseline"),
    m = measureLateral(
      perturbIdeal(idealPose(truth), "missing-peaks", 1280, 720),
      truth,
      16 / 9,
    );
  assert.ok(m.coverage < 0.95);
  assert.ok(m.matchedReferenceAmplitudeCoverage! < 0.85);
  assert.equal(m.lowConfidenceFrames, 150 - m.comparedFrames);
  assert.ok(Math.abs(m.firstTorsoTravelRatio! - 1) < 1e-10);
});
test("static motion does not produce infinite ratios and deterministic noise retains seeds", () => {
  const truth = project("static"),
    m = measureLateral(idealPose(truth), truth, 16 / 9);
  assert.equal(m.firstTorsoTravelRatio, null);
  assert.equal(m.medianTorsoTravelRatio, null);
  assert.equal(m.referenceMotionMeaningful, false);
  const moving = idealPose(project("baseline"));
  assert.deepEqual(
    perturbIdeal(moving, "pixel-noise-2", 1280, 720, 3),
    perturbIdeal(moving, "pixel-noise-2", 1280, 720, 3),
  );
  assert.notDeepEqual(
    perturbIdeal(moving, "pixel-noise-2", 1280, 720, 3),
    perturbIdeal(moving, "pixel-noise-2", 1280, 720, 4),
  );
  const noData = measureLateral([], truth, 16 / 9);
  assert.equal(noData.coverage, 0);
  assert.equal(noData.firstTorsoTravelRatio, null);
});
