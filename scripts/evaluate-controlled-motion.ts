import path from "node:path";
import { readFile, writeFile, mkdir, readdir, access } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import {
  verifyControlledPlan,
  controlledAssetPath,
  type ControlledId,
} from "../src/experiments/controlledPlan.server";
import { hash, ffmpeg, probe } from "./lib/media";
import type { evaluateMotion } from "../src/evaluation/metrics";

const directory = process.argv[2];
if (!directory) throw new Error("Provide controlled experiment directory");
const dir = path.resolve(directory),
  { plan, sha256 } = await verifyControlledPlan(dir);
async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}
const analyses = path.join(dir, "analyses");
await mkdir(analyses, { recursive: true });
interface Analysis {
  folder: string;
  video: string;
  videoSha256: string;
  truthAsset: string;
  modelSha256: string;
  planSha256: string;
  status: string;
}
const indexFile = path.join(dir, "analysis-index.json");
const index: Record<string, Analysis> = (await exists(indexFile))
  ? await json<Record<string, Analysis>>(indexFile)
  : {};
async function analyze(id: string, video: string, truthAsset: string) {
  const videoSha256 = await hash(video),
    modelSha256 = plan.assets["pose-model"]!.sha256;
  if (
    index[id] &&
    index[id]!.videoSha256 === videoSha256 &&
    index[id]!.truthAsset === truthAsset &&
    index[id]!.planSha256 === sha256 &&
    (await exists(path.join(dir, index[id]!.folder, "metrics.json")))
  )
    return;
  const out = path.join(analyses, id);
  await mkdir(out, { recursive: true });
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
      controlledAssetPath(dir, plan.assets[truthAsset]!),
      "--model",
      plan.assets["pose-model"]!.file,
      "--output",
      out,
    ],
    { stdio: "inherit", env: { ...process.env, ASSET_ROOT: dir } },
  );
  const folder = (await readdir(out))
    .filter((name) => name.startsWith("pose-"))
    .sort()
    .at(-1);
  if (!folder) throw new Error("Missing analysis output");
  const landmarks = await json<{ model: { sha256: string } }>(
    path.join(out, folder, "landmarks.json"),
  );
  if (landmarks.model.sha256 !== modelSha256)
    throw new Error("Pose-model fingerprint mismatch");
  index[id] = {
    folder: path.relative(dir, path.join(out, folder)),
    video,
    videoSha256,
    truthAsset,
    modelSha256,
    planSha256: sha256,
    status: "complete",
  };
  await writeFile(indexFile, JSON.stringify(index, null, 2) + "\n");
}
for (const test of plan.tests) {
  const jobFile = path.join(dir, "jobs", `${test.id}.json`);
  if (!(await exists(jobFile))) continue;
  const job = await json<{
    status: string;
    raw?: { file: string; sha256: string };
  }>(jobFile);
  if (job.status === "downloaded" && job.raw) {
    const video = path.join(dir, job.raw.file);
    if ((await hash(video)) !== job.raw.sha256)
      throw new Error(`Raw output changed: ${test.id}`);
    await analyze(test.id, video, test.truthAsset);
  }
}
await analyze(
  "ordinary-i2v-baseline",
  controlledAssetPath(dir, plan.assets.baseline!),
  plan.tests.find((t) => t.id === "procedural-step-touch")!.truthAsset,
);

const reviewDir = path.join(dir, "review");
await mkdir(reviewDir, { recursive: true });
function comparison(inputs: string[], output: string) {
  const filters = inputs.map(
    (_, i) =>
      `[${i}:v]scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,setpts=PTS-STARTPTS[p${i}]`,
  );
  filters.push(
    inputs.map((_, i) => `[p${i}]`).join("") +
      `hstack=inputs=${inputs.length}:shortest=1[out]`,
  );
  ffmpeg([
    ...inputs.flatMap((file) => ["-i", file]),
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
    output,
  ]);
  ffmpeg([
    "-i",
    output,
    "-vf",
    `fps=2,scale=${inputs.length * 384}:216,tile=2x5`,
    "-frames:v",
    "1",
    output.replace(/\.mp4$/, "-contact.png"),
  ]);
}
type Metrics = {
  coverage: { detectionRate: number; essentialCompleteRate: number };
  evaluation: ReturnType<typeof evaluateMotion>;
};
function assess(metrics: Metrics) {
  const e = metrics.evaluation,
    c = plan.evaluation;
  const checks: Array<{
    name: string;
    actual: number | null;
    passed: boolean | null;
    target: string;
  }> = [];
  const minimum = (name: string, actual: number | null, value: number) =>
    checks.push({
      name,
      actual,
      passed: actual === null ? null : actual >= value,
      target: `>=${value}`,
    });
  const maximum = (
    name: string,
    actual: number | null,
    value: number,
    absolute = false,
  ) =>
    checks.push({
      name,
      actual,
      passed:
        actual === null
          ? null
          : (absolute ? Math.abs(actual) : actual) <= value,
      target: `${absolute ? "absolute " : ""}<=${value}`,
    });
  minimum(
    "personDetectionRate",
    metrics.coverage.detectionRate,
    c.confidence.minimumPersonDetectionRate,
  );
  minimum(
    "completeEssentialRate",
    metrics.coverage.essentialCompleteRate,
    c.confidence.minimumCompleteEssentialRate,
  );
  maximum(
    "normalizedJointErrorTorsoLengths",
    e.normalizedJointPositionError.proportionAdjustedWeightedMean,
    c.primaryMotion.proportionAdjustedMeanJointErrorMaxTorsoLengths,
  );
  maximum(
    "mean2DJointAngleErrorDegrees",
    e.jointAngleDeviation2DDegrees.mean,
    c.primaryMotion.mean2DJointAngleErrorMaxDegrees,
  );
  maximum(
    "kinematicOnsetDelaySeconds",
    e.motionOnset.delaySeconds,
    c.primaryMotion.absoluteKinematicOnsetDelayMaxSeconds,
    true,
  );
  maximum(
    "bestPhaseLagSeconds",
    e.temporalSynchronization.bestLag?.lagSeconds ?? null,
    c.primaryMotion.absoluteBestPhaseLagMaxSeconds,
    true,
  );
  if (
    e.lateralMovement.referenceAmplitudeTorsoLengths >=
    c.lateral.appliesIfReferenceAmplitudeAtLeastTorsoLengths
  ) {
    minimum(
      "lateralCorrelation",
      e.lateralMovement.correlation,
      c.lateral.correlationMin,
    );
    minimum(
      "lateralAmplitudeRatioMinimum",
      e.lateralMovement.amplitudeRatio,
      c.lateral.amplitudeRatioMin,
    );
    maximum(
      "lateralAmplitudeRatioMaximum",
      e.lateralMovement.amplitudeRatio,
      c.lateral.amplitudeRatioMax,
    );
    maximum(
      "lateralRmseTorsoLengths",
      e.lateralMovement.rmseTorsoLengths,
      c.lateral.rmseMaxTorsoLengths,
    );
  }
  const minimumError = e.temporalSynchronization.bestLag?.error;
  const nearBest =
    minimumError === null || minimumError === undefined
      ? []
      : e.temporalSynchronization.lagScores.filter(
          (row, i, all) =>
            row.error !== null &&
            row.error <= minimumError * 1.05 &&
            row.error <= (all[i - 1]?.error ?? Infinity) &&
            row.error <= (all[i + 1]?.error ?? Infinity),
        );
  const phaseAmbiguityDiagnostic = nearBest.some((a) =>
    nearBest.some((b) => Math.abs(a.lagSeconds - b.lagSeconds) > 0.2),
  );
  return {
    numericOutcome: checks.some((c) => c.passed === false)
      ? "fail"
      : checks.some((c) => c.passed === null) || phaseAmbiguityDiagnostic
        ? "inconclusive"
        : "pass",
    checks,
    phaseAmbiguityDiagnostic,
    nearBestPhaseMinima: nearBest,
    phaseNote:
      "5%-near-best local minima are an ambiguity diagnostic, not a new acceptance threshold. Primary comparisons remain unshifted.",
    lateralGateApplied:
      e.lateralMovement.referenceAmplitudeTorsoLengths >=
      c.lateral.appliesIfReferenceAmplitudeAtLeastTorsoLengths,
  };
}
const summary: Record<string, unknown> = {
  planSha256: sha256,
  criteria: plan.evaluation,
  analyses: index,
  automaticRetries: 0,
  tests: {},
  historicalBaseline: plan.conditions.baseline,
};
const rows: string[] = [];
for (const test of plan.tests) {
  const a = index[test.id];
  if (!a) {
    (summary.tests as Record<string, unknown>)[test.id] = {
      status: "no-generated-take",
      note: "See provider job record; no retries or visual scores invented",
    };
    continue;
  }
  const metrics = await json<Metrics>(path.join(dir, a.folder, "metrics.json")),
    assessment = assess(metrics);
  (summary.tests as Record<string, unknown>)[test.id] = {
    metrics,
    assessment,
    visualReviewStatus: "Awaiting separate review and human playback approval",
  };
  const comparisonFile = path.join(
    reviewDir,
    `${test.id}-reference-vs-generated.mp4`,
  );
  if (!(await exists(comparisonFile)))
    comparison(
      [controlledAssetPath(dir, plan.assets[test.videoAsset]!), a.video],
      comparisonFile,
    );
  const overlayComparison = path.join(
    reviewDir,
    `${test.id}-reference-generated-overlay.mp4`,
  );
  if (!(await exists(overlayComparison)))
    comparison(
      [
        controlledAssetPath(dir, plan.assets[test.videoAsset]!),
        a.video,
        path.join(dir, a.folder, "skeleton-overlay.mp4"),
      ],
      overlayComparison,
    );
  const e = metrics.evaluation;
  rows.push(
    `| ${test.id} | ${e.normalizedJointPositionError.proportionAdjustedWeightedMean?.toFixed(4) ?? "unknown"} | ${e.jointAngleDeviation2DDegrees.mean?.toFixed(2) ?? "unknown"} | ${e.motionOnset.delaySeconds?.toFixed(3) ?? "unknown"} | ${e.temporalSynchronization.bestLag?.lagSeconds.toFixed(3) ?? "unknown"} | ${(metrics.coverage.essentialCompleteRate * 100).toFixed(1)}% | ${assessment.numericOutcome} |`,
  );
}
const procedural = index["procedural-step-touch"],
  baseline = index["ordinary-i2v-baseline"];
if (procedural && baseline) {
  const output = path.join(
    reviewDir,
    "procedural-reference-i2v-motion-control.mp4",
  );
  if (!(await exists(output)))
    comparison(
      [
        controlledAssetPath(
          dir,
          plan.assets[
            plan.tests.find((t) => t.id === "procedural-step-touch")!.videoAsset
          ]!,
        ),
        baseline.video,
        procedural.video,
      ],
      output,
    );
}
await writeFile(
  path.join(reviewDir, "quantitative-summary.json"),
  JSON.stringify(summary, null, 2) + "\n",
);
const visual = path.join(reviewDir, "visual-scorecard.json");
if (!(await exists(visual)))
  await writeFile(
    visual,
    JSON.stringify(
      Object.fromEntries(
        plan.tests.map((t) => [
          t.id,
          {
            scores: {
              photorealism: null,
              identity: null,
              anatomy: null,
              backgroundStability: null,
              cameraStability: null,
            },
            usableSeconds: null,
            majorArtifacts: [],
            observations: [],
            reviewMethod: null,
            humanPlaybackApproved: false,
          },
        ]),
      ),
      null,
      2,
    ) + "\n",
  );
await writeFile(
  path.join(reviewDir, "QUANTITATIVE.md"),
  `# Controlled motion-transfer: quantitative review\n\nPlan: ${sha256}. Original plan and assets remain sealed. No primary temporal alignment was applied.\n\n| Test | Adjusted joint error (torso lengths) | Mean angle error (degrees) | Kinematic onset delay (s) | Best phase lag (s) | Complete essential joints | Numeric criteria |\n| --- | --- | --- | --- | --- | --- | --- |\n${rows.join("\n")}\n\nPer-frame landmarks, full metric distributions, per-joint failures, raw torso-normalized error, lag-search curves, lateral motion and contact estimates are in each analysis folder. qualitative scores are separate in visual-scorecard.json. Phase of repetitive motion can be ambiguous; do not treat a lag minimum as a uniquely identified onset.\n\nVideo panel order: reference-vs-generated = reference LEFT, generated RIGHT; reference-generated-overlay = reference LEFT, generated CENTER, candidate overlay RIGHT. Overlay: confident MediaPipe landmarks green, corresponding projected ground truth cyan. All comparisons retain time zero, normalize playback to 30 FPS, preserve aspect ratio and stop at the shorter input up to five seconds. Raw video bytes are untouched.\n\nProcedural retrospective panel order: tight reference LEFT / historical ordinary I2V CENTER / new motion control RIGHT. Historical conditions: ${plan.conditions.baseline}\n\n${plan.conditions.differences}\n\nNo inference of statistical reliability or permission to expand to multiple actors follows from one take per condition. See separate final experiment report for visual review and interpretation.\n`,
);
console.log(`Controlled evaluation and synchronized artifacts: ${reviewDir}`);
