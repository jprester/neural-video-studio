import path from "node:path";
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  copyFile,
  chmod,
  access,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  calibrationCases,
  projectCalibrationTruth,
  idealPose,
  measureLateral,
  perturbIdeal,
  type CameraSpec,
} from "../src/evaluation/lateralCalibration";
import type { SkeletonFrame, PoseFrame } from "../src/evaluation/types";
import { verifyRepeatabilityPlan } from "../src/experiments/repeatabilityPlan.server";
import { digest } from "../src/experiments/controlledPlan.server";
import { localBrowser, assetUrl } from "./lib/localBrowser";
import { ffmpeg, probe, hash } from "./lib/media";

const command = process.argv[2];
if (!["run", "report"].includes(command || ""))
  throw new Error(
    "Use run [external output base] or report CALIBRATION_DIRECTORY",
  );
const parentDir = path.resolve(
  "../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6",
);
const parent = await verifyRepeatabilityPlan(parentDir);
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
async function save(file: string, value: unknown) {
  await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}
async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
const base = path.resolve(
    process.argv[3] || "../../videos/neural-video-studio",
  ),
  relative = path.relative(process.cwd(), base);
if (
  !relative ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Calibration media must stay outside repository");
const dir =
  command === "run"
    ? path.join(
        base,
        `lateral-calibration-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
      )
    : base;
const modelRoot = path.resolve(process.env.ASSET_ROOT || "../../assets"),
  character = path.join(modelRoot, "models/mixamo/jeniffer.fbx");
if (command === "run") {
  await mkdir(path.join(dir, "inputs"), { recursive: true });
  for (const [key, name] of [
    ["procedural-truth", "source-ground-truth.json"],
    ["procedural-rig", "source-rig.json"],
    ["pose-model", "pose_landmarker_full.task"],
  ]) {
    const asset = parent.plan.assets[key!]!;
    await copyFile(
      path.join(parentDir, asset.file),
      path.join(dir, "inputs", name!),
    );
    await chmod(path.join(dir, "inputs", name!), 0o444);
  }
  const files = [
    ...Object.keys(parent.plan.pipelineFiles),
    "src/evaluation/lateralCalibration.ts",
    "src/rendering/calibrationPage.ts",
    "src/rendering/realistic.ts",
    "src/characters/skinned.ts",
    "src/characters/boneMap.ts",
    "src/animation/skinnedMotion.ts",
    "src/animation/stepTouch.ts",
    "src/scenes/studio.ts",
    "scripts/calibrate-lateral.ts",
    "calibration.html",
  ];
  const protocol = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    parentPlanSha256: parent.sha256,
    paidRequests: 0,
    scope:
      "Offline measurement calibration, not neural validation or revised scoring of old outputs",
    cases: calibrationCases,
    media: { width: 1280, height: 720, fps: 30, frames: 150, seconds: 5 },
    analyticalPerturbations: [
      "first-torso-bias",
      "pixel-noise-2",
      "pixel-noise-6",
      "peak-outlier",
      "missing-peaks",
    ],
    noiseSeeds: Array.from({ length: 20 }, (_, i) => i + 1),
    comparisons:
      "Ideal projected landmarks vs projected truth; detector vs its own corresponding truth; detector/ideal vs common baseline. No fitted correction or new pass thresholds.",
    limitations:
      "Finite fixtures; synthetic/rig torso edits differ in geometry; RGB detector bias on this Mixamo model cannot calibrate a photorealistic performer. No bootstrap/general-population confidence claims.",
    sourceCharacter: { file: character, sha256: await hash(character) },
    inputs: Object.fromEntries(
      await Promise.all(
        (await readdir(path.join(dir, "inputs"))).map(async (f) => [
          f,
          await hash(path.join(dir, "inputs", f)),
        ]),
      ),
    ),
    codeHashes: Object.fromEntries(
      await Promise.all(
        [...new Set(files)].map(async (f) => [f, await hash(f)]),
      ),
    ),
  };
  const bytes = JSON.stringify(protocol, null, 2) + "\n";
  await writeFile(path.join(dir, "protocol.json"), bytes, {
    flag: "wx",
    mode: 0o444,
  });
  await writeFile(
    path.join(dir, "protocol.sha256"),
    digest(bytes) + "  protocol.json\n",
    { flag: "wx", mode: 0o444 },
  );
  console.log(
    `Offline calibration: ${dir}\nProtocol ${digest(bytes)}. No provider calls or keys.`,
  );
}
const protocol = await json<{
  codeHashes: Record<string, string>;
  inputs: Record<string, string>;
  sourceCharacter: { file: string; sha256: string };
  parentPlanSha256: string;
}>(path.join(dir, "protocol.json"));
if (
  digest(await readFile(path.join(dir, "protocol.json"))) !==
  (await readFile(path.join(dir, "protocol.sha256"), "utf8"))
    .trim()
    .split(/\s/)[0]
)
  throw new Error("Calibration protocol changed");
for (const [f, h] of Object.entries(protocol.codeHashes))
  if ((await hash(f)) !== h)
    throw new Error(`Calibration code changed: ${f}; create a new run`);
for (const [f, h] of Object.entries(protocol.inputs))
  if ((await hash(path.join(dir, "inputs", f))) !== h)
    throw new Error("Calibration input changed");
if (
  protocol.parentPlanSha256 !== parent.sha256 ||
  (await hash(protocol.sourceCharacter.file)) !==
    protocol.sourceCharacter.sha256
)
  throw new Error("Calibration source changed");
const source = await json<{ frames: SkeletonFrame[] }>(
    path.join(dir, "inputs/source-ground-truth.json"),
  ),
  rig = await json<{ camera: CameraSpec }>(
    path.join(dir, "inputs/source-rig.json"),
  );
if (command === "run") {
  const session = await localBrowser();
  try {
    const page = await session.context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(session.url + "calibration.html");
    await page.waitForFunction(() => !!window.lateralCalibration);
    const info = await page.evaluate(
      (opts) => window.lateralCalibration!.init(opts),
      {
        character: assetUrl(modelRoot, "models/mixamo/jeniffer.fbx"),
        camera: rig.camera,
        width: 1280,
        height: 720,
        fps: 30,
      },
    );
    await save(path.join(dir, "rig.json"), info);
    for (const c of calibrationCases) {
      const out = path.join(dir, c.id);
      await mkdir(path.join(out, "frames"), { recursive: true });
      const frames: SkeletonFrame[] = [],
        samples: Record<number, string> = {};
      for (let frame = 0; frame < 150; frame++) {
        const value = await page.evaluate(
            ({ frame, c }) => window.lateralCalibration!.render(frame, c),
            { frame, c },
          ),
          bytes = Buffer.from(value.png.split(",")[1]!, "base64");
        frames.push(value.skeleton);
        await writeFile(
          path.join(out, "frames", String(frame).padStart(6, "0") + ".png"),
          bytes,
        );
        if ([0, 75, 149].includes(frame)) samples[frame] = digest(bytes);
        if (frame % 50 === 0) console.log(`${c.id}: ${frame + 1}/150`);
      }
      for (const frame of [149, 0, 75]) {
        const value = await page.evaluate(
          ({ frame, c }) => window.lateralCalibration!.render(frame, c),
          { frame, c },
        );
        if (
          digest(Buffer.from(value.png.split(",")[1]!, "base64")) !==
          samples[frame]
        )
          throw new Error("Non-deterministic calibration render");
      }
      if (errors.length) throw new Error(errors.join("\n"));
      await save(path.join(out, "ground-truth.json"), {
        schemaVersion: 1,
        fps: 30,
        duration: 5,
        coordinateSystem: "Y up, meters; normalized top-left image",
        frames,
      });
      ffmpeg([
        "-framerate",
        "30",
        "-i",
        path.join(out, "frames/%06d.png"),
        "-frames:v",
        "150",
        "-c:v",
        "libx264",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        path.join(out, "reference.mp4"),
      ]);
      const media = probe(path.join(out, "reference.mp4"));
      if (
        media.durationSeconds !== 5 ||
        media.frames !== 150 ||
        media.fps !== "30/1"
      )
        throw new Error("Calibration encoding mismatch");
      await save(path.join(out, "manifest.json"), {
        calibration: c,
        referenceSha256: await hash(path.join(out, "reference.mp4")),
        deterministicSamples: samples,
        media,
        scope:
          "Calibration stress clip; foot contact can deliberately change when root travel is amplified",
      });
    }
  } finally {
    await session.close();
  }
}

const baseline = (
  await json<{ frames: SkeletonFrame[] }>(
    path.join(dir, "baseline/ground-truth.json"),
  )
).frames;
const indexFile = path.join(dir, "analysis-index.json"),
  index: Record<string, string> = (await exists(indexFile))
    ? await json(indexFile)
    : {};
const empirical: Record<string, unknown> = {};
const worldSpan = (frames: SkeletonFrame[]) => {
  const xs = frames.map(
    (f) => (f.joints.leftHip!.world[0] + f.joints.rightHip!.world[0]) / 2,
  );
  return Math.max(...xs) - Math.min(...xs);
};
for (const c of calibrationCases) {
  const out = path.join(dir, c.id),
    truth = (
      await json<{ frames: SkeletonFrame[] }>(
        path.join(out, "ground-truth.json"),
      )
    ).frames,
    video = path.join(out, "reference.mp4");
  const manifest = await json<{ referenceSha256: string }>(
    path.join(out, "manifest.json"),
  );
  if ((await hash(video)) !== manifest.referenceSha256)
    throw new Error("Calibration video changed");
  if (!index[c.id]) {
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/analyze-pose.ts",
        "--role",
        "candidate",
        "--video",
        video,
        "--truth",
        path.join(out, "ground-truth.json"),
        "--model",
        "inputs/pose_landmarker_full.task",
        "--output",
        out,
      ],
      { stdio: "inherit", env: { ...process.env, ASSET_ROOT: dir } },
    );
    const folder = (await readdir(out))
      .filter((n) => n.startsWith("pose-"))
      .sort()
      .at(-1);
    if (!folder) throw new Error("Missing detector analysis");
    index[c.id] = path.join(c.id, folder);
    await save(indexFile, index);
  }
  const landmarkFile = path.join(dir, index[c.id]!, "landmarks.json"),
    pose = await json<{ model: { sha256: string }; frames: PoseFrame[] }>(
      landmarkFile,
    ),
    metrics = await json<{ coverage: unknown }>(
      path.join(dir, index[c.id]!, "metrics.json"),
    );
  if (pose.model.sha256 !== protocol.inputs["pose_landmarker_full.task"])
    throw new Error("Wrong detector model");
  empirical[c.id] = {
    configuration: c,
    worldPelvisSpanMeters: worldSpan(truth),
    worldTravelRatioToBaseline: worldSpan(truth) / worldSpan(baseline),
    idealVsBaseline: measureLateral(idealPose(truth), baseline, 16 / 9),
    detectorVsOwnTruth: measureLateral(pose.frames, truth, 16 / 9),
    detectorVsBaseline: measureLateral(pose.frames, baseline, 16 / 9),
    confidence: metrics.coverage,
    analysisFolder: index[c.id],
    videoSha256: await hash(video),
    landmarksSha256: await hash(landmarkFile),
  };
}
const oracle = projectCalibrationTruth(
  source.frames,
  rig.camera,
  calibrationCases[0]!,
);
const analytic: Record<string, unknown> = {};
for (const c of calibrationCases) {
  const changed = projectCalibrationTruth(source.frames, rig.camera, c);
  analytic[c.id] = {
    scope: "Known 3D joints, ideal image landmarks; no detector",
    configuration: c,
    worldTravelRatio: worldSpan(changed) / worldSpan(oracle),
    vsBaseline: measureLateral(idealPose(changed), oracle, 16 / 9),
    vsOwnTruth: measureLateral(idealPose(changed), changed, 16 / 9),
  };
}
for (const kind of [
  "first-torso-bias",
  "pixel-noise-2",
  "pixel-noise-6",
  "peak-outlier",
  "missing-peaks",
] as const) {
  const seeds = kind.startsWith("pixel-noise")
    ? Array.from({ length: 20 }, (_, i) => i + 1)
    : [1];
  analytic[kind] = {
    scope:
      "Perturb ideal observed landmarks only; world motion remains identical",
    runs: seeds.map((seed) => ({
      seed,
      measurement: measureLateral(
        perturbIdeal(idealPose(oracle), kind, 1280, 720, seed),
        oracle,
        16 / 9,
      ),
    })),
  };
}
const old = await json<{
  takes: Record<
    string,
    {
      values: { lateralAmplitudeRatio: number };
      posthocLateralScaleSensitivity: unknown;
    }
  >;
}>(path.join(parentDir, "review/summary.json"));
const inherited = Object.fromEntries(
  Object.entries(old.takes).map(([id, t]) => [
    id,
    {
      sealedFirstTorsoRatio: t.values.lateralAmplitudeRatio,
      existingPosthocSensitivity: t.posthocLateralScaleSensitivity,
      oldScoresUnchanged: true,
    },
  ]),
);
await save(path.join(dir, "calibration.json"), {
  protocolSha256: digest(await readFile(path.join(dir, "protocol.json"))),
  empirical,
  analytic,
  originalExperiment: inherited,
  paidRequests: 0,
  conclusion:
    "Measurement diagnostics only. No replacement scores, fitted correction or new acceptance thresholds.",
  completedAt: new Date().toISOString(),
});
const comparison = path.join(dir, "calibration-comparison.mp4");
if (!(await exists(comparison))) {
  const filters = calibrationCases.map(
    (_, i) => `[${i}:v]scale=640:360,setpts=PTS-STARTPTS[p${i}]`,
  );
  filters.push(
    "[p0][p1][p2]hstack=inputs=3[top]",
    "[p3][p4][p5]hstack=inputs=3[bottom]",
    "[top][bottom]vstack=inputs=2[out]",
  );
  ffmpeg([
    ...calibrationCases.flatMap((c) => [
      "-i",
      path.join(dir, c.id, "reference.mp4"),
    ]),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[out]",
    "-t",
    "5",
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "18",
    "-movflags",
    "+faststart",
    comparison,
  ]);
  ffmpeg([
    "-i",
    comparison,
    "-vf",
    "fps=1,scale=1440:540,tile=1x5",
    "-frames:v",
    "1",
    path.join(dir, "calibration-contact.png"),
  ]);
}
console.log(
  `Calibration complete: ${dir}\nSee calibration.json; six encoded videos, all-frame detector analyses and synchronized comparison. No paid calls.`,
);
