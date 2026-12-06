import * as THREE from "three";
import { interpolateTruth } from "./metrics";
import { poseIndices, type SkeletonFrame, type PoseFrame } from "./types";

export const calibrationCases = [
  {
    id: "baseline",
    zoom: 1,
    cameraOffsetX: 0,
    travel: 1,
    torso: 1,
    static: false,
  },
  {
    id: "zoom-out",
    zoom: 0.8,
    cameraOffsetX: 0,
    travel: 1,
    torso: 1,
    static: false,
  },
  {
    id: "reframe",
    zoom: 1,
    cameraOffsetX: 0.25,
    travel: 1,
    torso: 1,
    static: false,
  },
  {
    id: "travel-125",
    zoom: 1,
    cameraOffsetX: 0,
    travel: 1.25,
    torso: 1,
    static: false,
  },
  {
    id: "short-torso",
    zoom: 1,
    cameraOffsetX: 0,
    travel: 1,
    torso: 0.85,
    static: false,
  },
  {
    id: "static",
    zoom: 1,
    cameraOffsetX: 0,
    travel: 1,
    torso: 1,
    static: true,
  },
] as const;
export type CalibrationCase = (typeof calibrationCases)[number];
export interface CameraSpec {
  position: number[];
  target: number[];
  fov: number;
  aspect: number;
  near: number;
  far: number;
}
export function calibrationCamera(spec: CameraSpec, c: CalibrationCase) {
  const camera = new THREE.PerspectiveCamera(
    spec.fov,
    spec.aspect,
    spec.near,
    spec.far,
  );
  camera.position.fromArray(spec.position);
  camera.position.x += c.cameraOffsetX;
  const target = new THREE.Vector3().fromArray(spec.target);
  target.x += c.cameraOffsetX;
  camera.lookAt(target);
  camera.zoom = c.zoom;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}
export function projectCalibrationTruth(
  frames: SkeletonFrame[],
  spec: CameraSpec,
  c: CalibrationCase,
): SkeletonFrame[] {
  const camera = calibrationCamera(spec, c);
  return frames.map((f, i) => {
    const source = c.static ? frames[0]! : f,
      rootX =
        (source.joints.leftHip!.world[0] + source.joints.rightHip!.world[0]) /
        2,
      hipY =
        (source.joints.leftHip!.world[1] + source.joints.rightHip!.world[1]) /
        2;
    const joints = Object.fromEntries(
      Object.entries(source.joints).map(([key, j]) => {
        const world = new THREE.Vector3().fromArray(j.world);
        world.x += rootX * (c.travel - 1);
        if (world.y > hipY) world.y = hipY + (world.y - hipY) * c.torso;
        const p = world.clone().project(camera);
        return [
          key,
          {
            world: world.toArray(),
            image: [(p.x + 1) / 2, (1 - p.y) / 2, p.z] as [
              number,
              number,
              number,
            ],
          },
        ];
      }),
    );
    return { ...f, frame: i, joints };
  });
}
export function idealPose(frames: SkeletonFrame[]): PoseFrame[] {
  return frames.map((f) => {
    const landmarks = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      presence: 0,
      visibility: 0,
    }));
    for (const [key, index] of Object.entries(poseIndices)) {
      const j = f.joints[key];
      if (j)
        landmarks[index] = {
          x: j.image[0],
          y: j.image[1],
          z: j.image[2],
          presence: 1,
          visibility: 1,
        };
    }
    return { frame: f.frame, time: f.time, landmarks, worldLandmarks: [] };
  });
}
const median = (values: number[]) => {
  const s = values.slice().sort((a, b) => a - b);
  return s.length
    ? (s[Math.floor((s.length - 1) / 2)]! + s[Math.floor(s.length / 2)]!) / 2
    : null;
};
const span = (v: number[]) =>
  v.length ? Math.max(...v) - Math.min(...v) : null;
type Point = [number, number];
function body(points: Point[], aspect: number) {
  const root: [number, number] = [
      (points[0]![0] + points[1]![0]) / 2,
      (points[0]![1] + points[1]![1]) / 2,
    ],
    shoulder: [number, number] = [
      (points[2]![0] + points[3]![0]) / 2,
      (points[2]![1] + points[3]![1]) / 2,
    ];
  return {
    x: root[0] * aspect,
    torso: Math.hypot((root[0] - shoulder[0]) * aspect, root[1] - shoulder[1]),
  };
}
export function measureLateral(
  candidate: PoseFrame[],
  truth: SkeletonFrame[],
  aspect: number,
) {
  const paired: Array<{
    time: number;
    c: { x: number; torso: number };
    r: { x: number; torso: number };
  }> = [];
  let lowConfidence = 0,
    unmatched = 0,
    invalid = 0;
  for (const f of candidate) {
    const ref = interpolateTruth(truth, f.time);
    if (!ref) {
      unmatched++;
      continue;
    }
    const points = [23, 24, 11, 12].map((i) => f.landmarks[i]);
    if (
      points.some(
        (p) =>
          !p ||
          !Number.isFinite(p.x) ||
          !Number.isFinite(p.y) ||
          !Number.isFinite(p.visibility) ||
          !Number.isFinite(p.presence),
      )
    ) {
      invalid++;
      continue;
    }
    if (points.some((p) => Math.min(p!.presence, p!.visibility) < 0.5)) {
      lowConfidence++;
      continue;
    }
    const c = body(
        points.map((p) => [p!.x, p!.y]),
        aspect,
      ),
      r = body(
        ["leftHip", "rightHip", "leftShoulder", "rightShoulder"].map((k) => [
          ref.joints[k]!.image[0],
          ref.joints[k]!.image[1],
        ]),
        aspect,
      );
    if (c.torso < 1e-5 || r.torso < 1e-5) {
      invalid++;
      continue;
    }
    paired.push({ time: f.time, c, r });
  }
  const ca = span(paired.map((p) => p.c.x)),
    ra = span(paired.map((p) => p.r.x)),
    cs = median(paired.map((p) => p.c.torso)),
    rs = median(paired.map((p) => p.r.torso)),
    first = paired[0];
  // Evaluate the reference on all its timestamps too: excluding peaks must be visible.
  const all = truth.map((f) =>
    body(
      ["leftHip", "rightHip", "leftShoulder", "rightShoulder"].map((k) => [
        f.joints[k]!.image[0],
        f.joints[k]!.image[1],
      ]),
      aspect,
    ),
  );
  const fullReferenceAmplitude = span(all.map((p) => p.x)),
    fullReferenceScale = median(all.map((p) => p.torso));
  const rawRatio = ca !== null && ra !== null && ra > 1e-6 ? ca / ra : null;
  return {
    frames: candidate.length,
    comparedFrames: paired.length,
    coverage: candidate.length ? paired.length / candidate.length : 0,
    lowConfidenceFrames: lowConfidence,
    invalidFrames: invalid,
    unmatchedFrames: unmatched,
    firstValidTime: first?.time ?? null,
    screenAmplitudeCandidate: ca,
    screenAmplitudeReferenceMatched: ra,
    screenAmplitudeReferenceFull: fullReferenceAmplitude,
    matchedReferenceAmplitudeCoverage:
      ra !== null &&
      fullReferenceAmplitude !== null &&
      fullReferenceAmplitude > 1e-6
        ? ra / fullReferenceAmplitude
        : null,
    screenTravelRatio: rawRatio,
    firstTorsoCandidate: first?.c.torso ?? null,
    firstTorsoReference: first?.r.torso ?? null,
    medianTorsoCandidate: cs,
    medianTorsoReference: rs,
    firstTorsoTravelRatio:
      rawRatio !== null && first
        ? (rawRatio * first.r.torso) / first.c.torso
        : null,
    medianTorsoTravelRatio:
      rawRatio !== null && cs !== null && rs !== null
        ? (rawRatio * rs) / cs
        : null,
    absoluteCandidateTravelMedianTorso:
      ca !== null && cs !== null ? ca / cs : null,
    absoluteReferenceTravelMedianTorso:
      fullReferenceAmplitude !== null && fullReferenceScale !== null
        ? fullReferenceAmplitude / fullReferenceScale
        : null,
    referenceMotionMeaningful:
      fullReferenceAmplitude !== null &&
      fullReferenceScale !== null &&
      fullReferenceAmplitude / fullReferenceScale >= 0.15,
    series: paired.map((p) => ({
      time: p.time,
      candidateX: p.c.x,
      referenceX: p.r.x,
      candidateTorso: p.c.torso,
      referenceTorso: p.r.torso,
    })),
  };
}
export function perturbIdeal(
  frames: PoseFrame[],
  kind:
    | "first-torso-bias"
    | "pixel-noise-2"
    | "pixel-noise-6"
    | "peak-outlier"
    | "missing-peaks",
  width: number,
  height: number,
  seed = 1,
): PoseFrame[] {
  let state = seed >>> 0;
  const rng = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const roots = frames.map(
      (f) => (f.landmarks[23]!.x + f.landmarks[24]!.x) / 2,
    ),
    lo = Math.min(...roots),
    hi = Math.max(...roots);
  const peakIndex = roots.indexOf(hi);
  return frames.map((f, i) => {
    const next = structuredClone(f),
      p = next.landmarks;
    if (kind === "first-torso-bias" && i === 0) {
      const hip = (p[23]!.y + p[24]!.y) / 2;
      for (const k of [11, 12]) p[k]!.y = hip + (p[k]!.y - hip) * 0.85;
    }
    if (kind.startsWith("pixel-noise")) {
      const pixels = kind === "pixel-noise-2" ? 2 : 6;
      for (const k of [11, 12, 23, 24]) {
        p[k]!.x += ((rng() * 2 - 1) * pixels) / width;
        p[k]!.y += ((rng() * 2 - 1) * pixels) / height;
      }
    }
    if (kind === "peak-outlier" && i === peakIndex)
      for (const k of [23, 24]) p[k]!.x += 24 / width;
    if (
      kind === "missing-peaks" &&
      (roots[i]! < lo + (hi - lo) * 0.1 || roots[i]! > hi - (hi - lo) * 0.1)
    )
      for (const k of [23, 24]) p[k]!.visibility = 0.1;
    return next;
  });
}
