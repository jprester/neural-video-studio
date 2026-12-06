import path from "node:path";
import { readFile, writeFile, copyFile } from "node:fs/promises";
import * as THREE from "three";
import { createStudio } from "../src/scenes/studio";
import {
  calibrationCamera,
  calibrationCases,
  type CameraSpec,
  type measureLateral,
} from "../src/evaluation/lateralCalibration";
import { auditImageBounds } from "../src/experiments/repeatabilityReview.server";
import { verifyRepeatabilityPlan } from "../src/experiments/repeatabilityPlan.server";
import type { PoseFrame, SkeletonFrame } from "../src/evaluation/types";
import { hash, probe } from "./lib/media";
import { digest } from "../src/experiments/controlledPlan.server";

if (!process.argv[2]) throw new Error("Provide calibration directory");
const dir = path.resolve(process.argv[2]);
const rel = path.relative(process.cwd(), dir);
if (!rel || (!rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)))
  throw new Error("Artifacts stay outside repository");
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
async function save(name: string, value: unknown) {
  await writeFile(path.join(dir, name), JSON.stringify(value, null, 2) + "\n");
}
type Measurement = ReturnType<typeof measureLateral>;
type Empirical = {
  worldTravelRatioToBaseline: number;
  idealVsBaseline: Measurement;
  detectorVsOwnTruth: Measurement;
  detectorVsBaseline: Measurement;
  confidence: { detectionRate: number; essentialCompleteRate: number };
  analysisFolder: string;
  videoSha256: string;
  landmarksSha256: string;
};
type Analytic = {
  runs?: Array<{ seed: number; measurement: Measurement }>;
  vsBaseline?: Measurement;
  vsOwnTruth?: Measurement;
};
const data = await json<{
  protocolSha256: string;
  empirical: Record<string, Empirical>;
  analytic: Record<string, Analytic>;
  originalExperiment: Record<string, unknown>;
}>(path.join(dir, "calibration.json"));
const protocolBytes = await readFile(path.join(dir, "protocol.json")),
  protocol = JSON.parse(protocolBytes.toString()) as {
    codeHashes: Record<string, string>;
    inputs: Record<string, string>;
  };
if (
  data.protocolSha256 !== digest(protocolBytes) ||
  (await readFile(path.join(dir, "protocol.sha256"), "utf8"))
    .trim()
    .split(/\s/)[0] !== data.protocolSha256
)
  throw new Error("Protocol mismatch");
for (const [file, expected] of Object.entries(protocol.codeHashes))
  if ((await hash(file)) !== expected)
    throw new Error("Calibration code changed; do not rewrite the run");
for (const [file, expected] of Object.entries(protocol.inputs))
  if ((await hash(path.join(dir, "inputs", file))) !== expected)
    throw new Error("Input changed");
const rows: Record<string, unknown> = {},
  artifacts: Record<string, string> = {
    "calibration.json": await hash(path.join(dir, "calibration.json")),
  };
for (const c of calibrationCases) {
  const e = data.empirical[c.id]!,
    video = path.join(dir, c.id, "reference.mp4"),
    landmarks = path.join(dir, e.analysisFolder, "landmarks.json"),
    pose = await json<{ frames: PoseFrame[] }>(landmarks);
  if (
    (await hash(video)) !== e.videoSha256 ||
    (await hash(landmarks)) !== e.landmarksSha256
  )
    throw new Error("Calibration evidence changed");
  const media = probe(video);
  if (
    media.durationSeconds !== 5 ||
    media.frames !== 150 ||
    media.fps !== "30/1" ||
    media.codec !== "h264" ||
    media.pixelFormat !== "yuv420p" ||
    media.width !== 1280 ||
    media.height !== 720
  )
    throw new Error("Unexpected media encoding");
  artifacts[path.relative(dir, video)] = e.videoSha256;
  artifacts[path.relative(dir, landmarks)] = e.landmarksSha256;
  artifacts[c.id + "/ground-truth.json"] = await hash(
    path.join(dir, c.id, "ground-truth.json"),
  );
  rows[c.id] = {
    knownWorldTravelRatio: e.worldTravelRatioToBaseline,
    idealFirstTorsoRatioToBaseline: e.idealVsBaseline.firstTorsoTravelRatio,
    detectedFirstTorsoRatioToBaseline:
      e.detectorVsBaseline.firstTorsoTravelRatio,
    detectorGainFirstTorso: e.detectorVsOwnTruth.firstTorsoTravelRatio,
    detectorGainMedianTorso: e.detectorVsOwnTruth.medianTorsoTravelRatio,
    detectedAbsoluteTravelMedianTorso:
      e.detectorVsOwnTruth.absoluteCandidateTravelMedianTorso,
    coverage: e.confidence,
    imageBounds: auditImageBounds(pose.frames),
    media,
  };
}
const oldTruth = await json<{ frames: SkeletonFrame[] }>(
    path.join(dir, "inputs/source-ground-truth.json"),
  ),
  baseline = await json<{ frames: SkeletonFrame[] }>(
    path.join(dir, "baseline/ground-truth.json"),
  );
let maxWorldDifference = 0,
  maxProjectedDifference = 0;
for (let i = 0; i < 150; i++)
  for (const [key, joint] of Object.entries(oldTruth.frames[i]!.joints))
    for (let axis = 0; axis < 3; axis++) {
      const other = baseline.frames[i]!.joints[key]!;
      maxWorldDifference = Math.max(
        maxWorldDifference,
        Math.abs(joint.world[axis]! - other.world[axis]!),
      );
      maxProjectedDifference = Math.max(
        maxProjectedDifference,
        Math.abs(joint.image[axis]! - other.image[axis]!),
      );
    }
if (maxWorldDifference > 1e-8 || maxProjectedDifference > 1e-8)
  throw new Error("Baseline failed to reproduce exact original scene/camera");
const distribution = (values: Array<number | null>) => {
  const a = values
    .filter((x): x is number => x !== null && Number.isFinite(x))
    .sort((x, y) => x - y);
  return {
    n: a.length,
    min: a[0] ?? null,
    max: a.at(-1) ?? null,
    median: a.length
      ? (a[Math.floor((a.length - 1) / 2)]! + a[Math.floor(a.length / 2)]!) / 2
      : null,
  };
};
const stresses = Object.fromEntries(
  Object.entries(data.analytic)
    .filter(([, v]) => v.runs)
    .map(([id, a]) => [
      id,
      {
        samples: a.runs!.length,
        first: distribution(
          a.runs!.map((r) => r.measurement.firstTorsoTravelRatio),
        ),
        median: distribution(
          a.runs!.map((r) => r.measurement.medianTorsoTravelRatio),
        ),
        coverage: a.runs![0]!.measurement.coverage,
        referenceAmplitudeCoverage:
          a.runs![0]!.measurement.matchedReferenceAmplitudeCoverage,
      },
    ]),
);
const summary = {
  protocolSha256: data.protocolSha256,
  sourceReproduction: { maxWorldDifference, maxProjectedDifference },
  empirical: rows,
  analyticalStresses: stresses,
  oldNeuralScoresRewritten: false,
  newPaidRequests: 0,
  interpretation:
    "Initial-frame scale, body proportions, framing and detector errors are separable confounds. Median scale removes the injected first-frame bias but is not uniformly more accurate on rendered clips. Keep previous strict failures; no calibrated physical-travel or probability-of-success claim.",
  reportingCodeHashes: Object.fromEntries(
    await Promise.all(
      [
        "scripts/report-lateral-calibration.ts",
        "src/experiments/repeatabilityReview.server.ts",
      ].map(async (f) => [f, await hash(f)]),
    ),
  ),
};
await save("calibration-summary.json", summary);
await copyFile(
  path.join(dir, "baseline/frames/000000.png"),
  path.join(dir, "studio-composition-target.png"),
);
const rig = await json<{ camera: CameraSpec }>(
    path.join(dir, "inputs/source-rig.json"),
  ),
  camera = calibrationCamera(rig.camera, calibrationCases[0]!);
const project = (world: number[]) => {
  const p = new THREE.Vector3().fromArray(world).project(camera);
  return {
    world,
    image: [(p.x + 1) / 2, (1 - p.y) / 2],
    visible: Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1,
  };
};
const scene = createStudio(),
  anchors: unknown[] = [];
for (const object of scene.children)
  if (
    object instanceof THREE.Mesh &&
    object.geometry instanceof THREE.BoxGeometry
  ) {
    const params = object.geometry.parameters;
    if (
      Math.abs(params.width - 1.45) < 1e-9 &&
      Math.abs(params.height - 1.85) < 1e-9
    )
      for (const x of [-params.width / 2, params.width / 2])
        for (const y of [-params.height / 2, params.height / 2])
          anchors.push({
            kind: "window-frame-corner",
            ...project([
              object.position.x + x,
              object.position.y + y,
              object.position.z + params.depth / 2,
            ]),
          });
  }
for (const x of [-1, 0, 1])
  anchors.push({ kind: "floor-wall-line", ...project([x, 0.12, -2.89]) });
const lights = scene.children
  .filter((o) => o instanceof THREE.Light)
  .map((o) => ({
    type: o.type,
    position: o.position.toArray(),
    ...("color" in o ? { color: (o.color as THREE.Color).getHexString() } : {}),
    ...("intensity" in o ? { intensity: o.intensity } : {}),
  }));
await save("studio-composition.json", {
  status:
    "Offline composition guide only; no approved photorealistic keyframe or paid experiment yet",
  camera: rig.camera,
  width: 1280,
  height: 720,
  firstFrameTime: 0,
  actorTruth: baseline.frames[0],
  anchors,
  lights,
  sourceSceneSha256: await hash("src/scenes/studio.ts"),
  image: "studio-composition-target.png",
  imageSha256: await hash(path.join(dir, "studio-composition-target.png")),
  note: "Proxy composition/lighting guide; the Mixamo identity is not the approved burgundy instructor. A future target image must preserve that approved identity and pass composition/pose review.",
});
const n = (x: number | null | undefined, d = 4) =>
  x == null ? "n/a" : x.toFixed(d);
const table = calibrationCases
  .map((c) => {
    const e = data.empirical[c.id]!;
    return `| ${c.id} | ${n(e.worldTravelRatioToBaseline, 3)} | ${n(e.idealVsBaseline.firstTorsoTravelRatio)} | ${n(e.detectorVsBaseline.firstTorsoTravelRatio)} | ${n(e.detectorVsOwnTruth.firstTorsoTravelRatio)} | ${n(e.detectorVsOwnTruth.medianTorsoTravelRatio)} |`;
  })
  .join("\n");
const staticMeasurement = data.empirical.static!.detectorVsOwnTruth;
const markdown = `# Offline lateral-travel calibration — 6 December 2026\n\n**The existing lateral score combines projected travel, body proportions and detector error.** Calibration supports reporting these separately; it does not justify changing old scores or claiming accurate physical travel from monocular video. **No paid requests.**\n\n## Controlled evidence\n\nSix deterministic five-second Jeniffer clips, each 1280×720, 30 FPS, 150 frames, H.264/yuv420p. Same studio/light and the exact tight procedural camera unless the named framing control changes it. Detector/model/evaluator versions match the prior experiments. All 900 frames have person detection and confident essential landmarks; image-bound flags are in calibration-summary.json. Baseline reproduces the original exported joints exactly: maximum world difference ${maxWorldDifference}, projected difference ${maxProjectedDifference}. Pixel recaptures at frames 0, 75 and 149 match after reverse seeks.\n\nWorld travel is the actual pelvis-span ratio to baseline. Ideal ratio uses exported joints without detection. Detected ratio uses the same original first-frame torso normalization. Detector gain compares each detected clip to **its own** scene truth, isolating measurement residuals.\n\n| Case | World travel | Ideal ratio to baseline | Detected ratio to baseline | Detector gain, first torso | Detector gain, median torso |\n| --- | --- | --- | --- | --- | --- |\n${table}\n\nWider framing is camera zoom 0.8; reframe translates camera and target 0.25 m horizontally without animation. Travel control translates the whole actor to amplify root motion by 25%; it is deliberately a calibration stress clip, not new foot-grounded choreography. Short-torso scales spine rest offsets by 0.85: world travel is unchanged, but ideal normalized travel rises about 11.4%. This rig edit differs from the analytic control that compresses all above-hip Y coordinates. Static repeats the same pose at 150 increasing timestamps.\n\nFor unchanged world motion in baseline/zoom/reframe, detector gain is about **1.035–1.056**. A known 1.25 world-travel control measures about 1.303 relative to baseline. Median torso scaling is not uniformly more accurate: baseline bias increases from 3.47% to 4.98%. Static detection shows ${n(staticMeasurement.absoluteCandidateTravelMedianTorso, 5)} torso lengths of peak-to-peak jitter (about ${n((staticMeasurement.screenAmplitudeCandidate ?? 0) * 720, 2)} pixels); its ratio to static truth is correctly undefined, rather than infinite or a fictitious pass.\n\n## Ideal-landmark stress tests\n\nThese apply known 3D projections or deterministic observation perturbations, independently of RGB detection. Uniform camera zoom and framing preserve ideal normalized travel; +25% world travel is recovered. Shortening the analytic torso by 15% raises normalized travel to 1/0.85 with unchanged root travel: normalization defines a body-relative quantity, not physical meters.\n\n| Observation perturbation | Samples | First-torso ratio range | Median-torso ratio range | Valid frames | Matched reference amplitude coverage |\n| --- | --- | --- | --- | --- | --- |\n${Object.entries(
  stresses,
)
  .map(
    ([id, s]) =>
      `| ${id} | ${s.samples} | ${n(s.first.min)}–${n(s.first.max)} | ${n(s.median.min)}–${n(s.median.max)} | ${n(s.coverage * 100, 1)}% | ${n((s.referenceAmplitudeCoverage ?? 0) * 100, 1)}% |`,
  )
  .join(
    "\n",
  )}\n\nA 15% first-frame torso underestimate produces a **17.65% false increase**; median scaling removes this injected initialization bias. Noise cases use 20 fixed seeds and bounded independent uniform ±2 or ±6 pixel offsets per hip/shoulder coordinate; these ranges are sensitivity samples, **not confidence intervals** for MediaPipe. The outlier shifts both hips 24 pixels in one peak frame; the changed torso geometry also affects median normalization. Missing-peaks retains an apparent ratio of 1 despite only 70% valid frames and about 79.7% reference-amplitude coverage. Report coverage of extrema and absolute travel, not just a filtered ratio.\n\n## Implication for the paid results\n\nThe previous strict gate stays **1/3 numeric passes**: 1.128717, 1.223499 and 1.200291. The borderline 0.029 percentage-point overrun is smaller than the controlled measurement sensitivities here, so it is weak evidence of a practically meaningful precision failure. It still fails its preregistered threshold. The larger overrun also combines projected travel and body proportions; these tests do not establish the true physical error of either generated take.\n\nDo not divide photorealistic Kling scores by the Mixamo detector gain: different anatomy, appearance and landmark semantics can change the bias. Do not select the new metric that makes old outputs pass. Median torso, screen-space travel, torso-scale ratio, valid/extrema coverage and static jitter should be separate prospective diagnostics. Exact 3D travel remains unidentifiable without additional camera/body-scale assumptions.\n\n## Next experiment\n\nProceed with **offline studio-keyframe preparation**, keeping one performer, the successful step-touch and stationary camera. [Composition proxy](studio-composition-target.png) and [camera/layout/light anchors](studio-composition.json) are prepared from the exact baseline. They are guides, not approved photorealistic inputs. A future matched neutral/studio pair should use the same scene-neutral prompt, endpoint and motion; review the target identity, pose, scale and layout before sealing a separate paid plan. Geometry/environment fidelity is a new criterion; preserve the historical motion criteria and label any future revised metrics before generation. No budget or automatic transition to M3 is implied.\n\n## Artifacts and reproduction\n\n- [Synchronized six-panel video](calibration-comparison.mp4): top = baseline / wider framing / reframe; bottom = +25% travel / shorter torso / static.\n- [Contact sheet](calibration-contact.png).\n- [Concise machine-readable summary](calibration-summary.json), [complete calibration data](calibration.json), [read-only protocol](protocol.json).\n- Each case contains source RGB frames, exact world/projected joints, MP4, deterministic hashes and a pose analysis with landmarks, overlays, comparison video and contact sheet.\n\n\`\`\`sh\nnode --import tsx scripts/calibrate-lateral.ts run\n# Reuse this run without rendering or re-detecting:\nnode --import tsx scripts/calibrate-lateral.ts report ${dir}\nnode --import tsx scripts/report-lateral-calibration.ts ${dir}\n\`\`\`\n\nAll-frame landmark data is local, with no paid API or key reads. Model hash, protocol hash, source-asset hash and source-code hashes are retained. The immutable earlier plans remain verifiable. This finite set calibrates engineering sensitivities on this fixture, not a population-wide detector error distribution or calibrated perceptual tolerance.\n`;
await writeFile(path.join(dir, "REPORT.md"), markdown);
for (const file of [
  "calibration-summary.json",
  "studio-composition-target.png",
  "studio-composition.json",
  "calibration-comparison.mp4",
  "REPORT.md",
])
  artifacts[file] = await hash(path.join(dir, file));
await save("artifact-manifest.json", {
  protocolSha256: data.protocolSha256,
  sha256: artifacts,
  generatedAt: new Date().toISOString(),
  note: "Report/summary hashes are a record of these outputs; this manifest is not a paid approval.",
});
await verifyRepeatabilityPlan(
  path.resolve(
    "../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6",
  ),
);
console.log(
  `Calibration report and studio composition guide: ${dir}/REPORT.md`,
);
