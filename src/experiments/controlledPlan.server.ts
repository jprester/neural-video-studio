import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
export const controlledEndpoint =
  "fal-ai/kling-video/v2.6/standard/motion-control";
export const controlledIds = [
  "native-jumping-jacks",
  "procedural-step-touch",
] as const;
export type ControlledId = (typeof controlledIds)[number];
export const controlledPrompt =
  "Photorealistic full-body video of the single fictional adult instructor in the reference image. Follow the reference video's body motion and timing. Preserve her facial identity, hairstyle, burgundy leotard, burgundy leg warmers, white athletic shoes, and the reference image's neutral background. Keep a stationary camera and the entire body visible. One continuous shot, no cuts, no extra people, no text.";
export const controlledCriteria = {
  version: 1,
  preregistered: true,
  thresholdsAre:
    "Engineering acceptance targets, not statistically calibrated perceptual scores",
  confidence: {
    landmark: 0.5,
    minimumPersonDetectionRate: 0.98,
    minimumCompleteEssentialRate: 0.95,
  },
  primaryMotion: {
    proportionAdjustedMeanJointErrorMaxTorsoLengths: 0.1,
    mean2DJointAngleErrorMaxDegrees: 15,
    absoluteKinematicOnsetDelayMaxSeconds: 0.2,
    absoluteBestPhaseLagMaxSeconds: 0.15,
  },
  lateral: {
    appliesIfReferenceAmplitudeAtLeastTorsoLengths: 0.15,
    correlationMin: 0.85,
    amplitudeRatioMin: 0.8,
    amplitudeRatioMax: 1.2,
    rmseMaxTorsoLengths: 0.15,
  },
  timing: {
    compareActualPresentationTimestamps: true,
    interpolateReference: true,
    primaryComparisonsTimeShifted: false,
    phaseSearchSeconds: [-1, 1],
    unknownRequiredMetrics: "inconclusive, never pass",
    periodicLag:
      "Report ambiguity; do not infer a unique delay from periodic phase alone",
  },
  contactAndSliding: {
    report: true,
    hardGate: false,
    reason:
      "RGB inference has a measured error floor even on ground-truth references; authored procedural contact and inferred native contact are distinguished",
  },
  separateVisualReview: {
    metrics: [
      "photorealism",
      "identity",
      "anatomy",
      "backgroundStability",
      "cameraStability",
    ],
    scale: "0 unusable to 5 excellent",
    minimumEach: 4,
    minimumUsableSeconds: 4,
    majorArtifactsAllowed: 0,
    requiresHumanPlaybackReview: true,
  },
  interpretation: {
    proceduralPassRequired: true,
    nativeIsPositiveControl: true,
    oneSamplePerConditionProvesReliability: false,
    success:
      "Evidence of feasibility; next action is another separately approved single-actor reproducibility check, not M3",
    failure:
      "Preserve results, diagnose, no automatic rerun or endpoint substitution",
  },
} as const;
export interface FrozenAsset {
  file: string;
  sha256: string;
  bytes: number;
  source: string;
  role: string;
  upload: boolean;
}
export interface ControlledPlan {
  schemaVersion: 1;
  experimentId: string;
  createdAt: string;
  status: "awaiting-budget-approval";
  endpoint: typeof controlledEndpoint;
  assets: Record<string, FrozenAsset>;
  pipelineFiles: Record<string, string>;
  tests: Array<{
    id: ControlledId;
    imageAsset: string;
    videoAsset: string;
    truthAsset: string;
    preflightAsset: string;
    rigAsset: string;
    seconds: 5;
    generations: 1;
    estimatedUsd: number;
    reservedUsd: number;
    configuration: {
      prompt: string;
      character_orientation: "video";
      keep_original_sound: false;
      enable_safety_checker: true;
    };
  }>;
  pricing: {
    checkedAt: string;
    source: string;
    schemaSource: string;
    usdPerOutputSecond: number;
    quotedText: string;
    estimatedTotalUsd: number;
    proposedMaximumBudgetUsd: number;
    reservedTotalUsd: number;
    actualBilledUsd: null;
    priceValidityHours: 24;
  };
  constraints: {
    totalGenerations: 2;
    generationsPerReference: 1;
    automaticRetries: 0;
    endpointFallbacks: 0;
    uploadsBeforeApproval: false;
    previousApprovalReusable: false;
    uncertainSubmission: string;
  };
  evaluation: typeof controlledCriteria;
  conditions: Record<string, unknown>;
  artifacts: string[];
}
export function digest(data: string | Buffer) {
  return createHash("sha256").update(data).digest("hex");
}
export interface ControlledApproval {
  approved: true;
  planSha256: string;
  maximumBudgetUsd: number;
  references: ControlledId[];
  totalGenerations: 2;
  automaticRetries: 0;
  approvedBy: string;
}
export function assertControlledApproval(
  plan: ControlledPlan,
  sha256: string,
  approval: ControlledApproval,
  now = Date.now(),
) {
  validateControlledPlan(plan);
  if (
    approval.approved !== true ||
    approval.planSha256 !== sha256 ||
    !approval.approvedBy ||
    approval.maximumBudgetUsd !== plan.pricing.proposedMaximumBudgetUsd ||
    approval.totalGenerations !== 2 ||
    approval.automaticRetries !== 0 ||
    JSON.stringify([...(approval.references || [])].sort()) !==
      JSON.stringify([...controlledIds].sort())
  )
    throw new Error(
      "New explicit approval must match this exact plan, budget, two references and zero retries",
    );
  const age = now - Date.parse(plan.pricing.checkedAt);
  if (
    !Number.isFinite(age) ||
    age < 0 ||
    age > plan.pricing.priceValidityHours * 3600000
  )
    throw new Error(
      "Price verification expired; recheck and obtain approval for a fresh plan",
    );
}
export function validateControlledPlan(plan: ControlledPlan) {
  if (
    plan.schemaVersion !== 1 ||
    plan.endpoint !== controlledEndpoint ||
    plan.status !== "awaiting-budget-approval"
  )
    throw new Error("Unsupported controlled plan");
  if (
    plan.tests.length !== 2 ||
    new Set(plan.tests.map((t) => t.id)).size !== 2 ||
    controlledIds.some((id) => !plan.tests.some((t) => t.id === id))
  )
    throw new Error("Exactly one test per approved reference is required");
  if (
    plan.constraints.totalGenerations !== 2 ||
    plan.constraints.generationsPerReference !== 1 ||
    plan.constraints.automaticRetries !== 0 ||
    plan.constraints.endpointFallbacks !== 0 ||
    plan.constraints.uploadsBeforeApproval !== false ||
    plan.constraints.previousApprovalReusable !== false
  )
    throw new Error("One-shot constraints changed");
  if (
    plan.pricing.usdPerOutputSecond !== 0.07 ||
    !Number.isFinite(plan.pricing.proposedMaximumBudgetUsd) ||
    plan.pricing.proposedMaximumBudgetUsd <= 0 ||
    plan.pricing.proposedMaximumBudgetUsd > 1
  )
    throw new Error("Unapproved pricing or proposed budget");
  let estimate = 0,
    reserve = 0;
  const first = plan.tests[0]!;
  if (
    new Set(plan.tests.map((t) => t.videoAsset)).size !== 2 ||
    new Set(plan.tests.map((t) => plan.assets[t.videoAsset]?.sha256)).size !== 2
  )
    throw new Error(
      "The two distinct reference videos must each be tested once",
    );
  for (const test of plan.tests) {
    if (
      test.seconds !== 5 ||
      test.generations !== 1 ||
      test.estimatedUsd !== 0.35 ||
      test.reservedUsd !== 0.5
    )
      throw new Error("Test cost or generation limit changed");
    if (
      test.imageAsset !== first.imageAsset ||
      JSON.stringify(test.configuration) !==
        JSON.stringify(first.configuration) ||
      test.configuration.prompt !== controlledPrompt ||
      test.configuration.character_orientation !== "video" ||
      test.configuration.keep_original_sound !== false ||
      test.configuration.enable_safety_checker !== true
    )
      throw new Error(
        "Both tests must use the exact same image/prompt/model settings",
      );
    for (const key of [
      test.imageAsset,
      test.videoAsset,
      test.truthAsset,
      test.preflightAsset,
      test.rigAsset,
    ])
      if (!plan.assets[key]) throw new Error(`Missing pinned asset ${key}`);
    estimate += test.estimatedUsd;
    reserve += test.reservedUsd;
  }
  if (
    estimate !== plan.pricing.estimatedTotalUsd ||
    reserve !== plan.pricing.reservedTotalUsd ||
    reserve > plan.pricing.proposedMaximumBudgetUsd
  )
    throw new Error("Plan exceeds proposed maximum budget");
  if (JSON.stringify(plan.evaluation) !== JSON.stringify(controlledCriteria))
    throw new Error("Evaluation criteria changed");
  const uploads = Object.entries(plan.assets)
    .filter(([, asset]) => asset.upload)
    .map(([key]) => key)
    .sort();
  const expectedUploads = [
    first.imageAsset,
    ...plan.tests.map((t) => t.videoAsset),
  ].sort();
  if (JSON.stringify(uploads) !== JSON.stringify(expectedUploads))
    throw new Error(
      "Only the approved identity image and two motion clips may be uploaded",
    );
}
export function controlledAssetPath(directory: string, asset: FrozenAsset) {
  const file = path.resolve(directory, asset.file),
    relative = path.relative(directory, file);
  if (
    !relative ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  )
    throw new Error("Asset escapes experiment directory");
  return file;
}
export async function verifyControlledPlan(
  directory: string,
  repository = process.cwd(),
) {
  const bytes = await readFile(path.join(directory, "plan.json"));
  for (const name of ["plan.json", "plan.sha256"])
    if ((await stat(path.join(directory, name))).mode & 0o222)
      throw new Error(`Plan must be read-only: ${name}`);
  const expected = (await readFile(path.join(directory, "plan.sha256"), "utf8"))
    .trim()
    .split(/\s/)[0];
  if (digest(bytes) !== expected)
    throw new Error("Immutable plan checksum mismatch");
  const plan = JSON.parse(bytes.toString()) as ControlledPlan;
  validateControlledPlan(plan);
  for (const asset of Object.values(plan.assets)) {
    const file = controlledAssetPath(directory, asset);
    if ((await stat(file)).mode & 0o222)
      throw new Error(`Pinned asset must be read-only: ${asset.file}`);
    const bytes = await readFile(file);
    if (bytes.length !== asset.bytes || digest(bytes) !== asset.sha256)
      throw new Error(`Pinned asset changed: ${asset.file}`);
  }
  for (const [file, expected] of Object.entries(plan.pipelineFiles))
    if (digest(await readFile(path.resolve(repository, file))) !== expected)
      throw new Error(
        `Pinned evaluation pipeline changed: ${file}; make a new plan`,
      );
  return { plan, sha256: digest(bytes) };
}
