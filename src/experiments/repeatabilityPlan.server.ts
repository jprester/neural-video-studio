import path from "node:path";
import { readFile, stat } from "node:fs/promises";
import {
  digest,
  controlledAssetPath,
  controlledCriteria,
  controlledEndpoint,
  controlledPrompt,
  type ControlledPlan,
  type ControlledApproval,
} from "./controlledPlan.server";

export const parentPlanSha256 =
  "24014ce1e987b5551feac09fab85c9d23f8771cc56f75dfa774a384e07b02652";
export const repeatIds = [
  "procedural-repeat-2",
  "procedural-repeat-3",
] as const;
export const repeatabilityCriteria = {
  ...controlledCriteria,
  interpretation: {
    originalIncluded: true,
    totalTakesIncludingOriginal: 3,
    selection:
      "Report every scheduled take; failed or missing jobs remain in the denominator. No best-of selection or replacement.",
    required:
      "All three takes must pass the original numeric thresholds and separate visual/human-playback review for an initial consistency signal. Missing required evidence is inconclusive; any confirmed failure means inconsistent in this batch.",
    summary:
      "Report each value, range, median, numeric pass count, visual pass count and combined pass count out of three. Do not silently drop unreliable metrics or failed generations.",
    reliability:
      "Three takes, including a previously selected successful take, do not estimate a general success probability. Provider weights and random seeds are not pinned; these are repeated requests, not guaranteed independent samples.",
    progression:
      "Environment control is separately planned after review; no automatic generation, M3, camera or multi-actor expansion.",
  },
  imageBounds: {
    threshold: 0.5,
    landmarks:
      "All 33 predicted landmarks, with separate head, wrists, hands, ankles and feet summaries",
    report:
      "Count frames/timestamps outside normalized image bounds and missing landmarks; inspect RGB at flagged times and synchronized contact sheets. Confident extrapolation is not proof of visibility.",
    acceptance:
      "Entire body must remain visible throughout the take. Confirmed body cropping is a major visual artifact and fails visual acceptance. Detector flags alone require RGB review, not automatic rejection.",
    application:
      "Apply equally to the preserved original and both new takes; never replace the sealed original numeric scores.",
  },
} as const;

export type RepeatabilityPlan = Omit<
  ControlledPlan,
  "schemaVersion" | "tests" | "constraints" | "evaluation"
> & {
  schemaVersion: 2;
  kind: "procedural-repeatability";
  parentPlanSha256: typeof parentPlanSha256;
  tests: Array<
    Omit<ControlledPlan["tests"][number], "id"> & {
      id: (typeof repeatIds)[number];
    }
  >;
  constraints: Omit<
    ControlledPlan["constraints"],
    "generationsPerReference"
  > & { generationsPerReference: 2 };
  evaluation: typeof repeatabilityCriteria;
};
export type RepeatabilityApproval = Omit<ControlledApproval, "references"> & {
  references: Array<(typeof repeatIds)[number]>;
};

export function validateRepeatabilityPlan(plan: RepeatabilityPlan) {
  if (
    plan.schemaVersion !== 2 ||
    plan.kind !== "procedural-repeatability" ||
    plan.parentPlanSha256 !== parentPlanSha256 ||
    plan.endpoint !== controlledEndpoint ||
    plan.status !== "awaiting-budget-approval"
  )
    throw new Error("Unsupported repeatability plan or parent");
  if (
    JSON.stringify(plan.tests.map((t) => t.id)) !== JSON.stringify(repeatIds) ||
    plan.constraints.totalGenerations !== 2 ||
    plan.constraints.generationsPerReference !== 2 ||
    plan.constraints.automaticRetries !== 0 ||
    plan.constraints.endpointFallbacks !== 0 ||
    plan.constraints.uploadsBeforeApproval !== false ||
    plan.constraints.previousApprovalReusable !== false
  )
    throw new Error("Exactly two repeat requests with zero retries required");
  for (const test of plan.tests) {
    if (
      test.imageAsset !== "identity" ||
      test.videoAsset !== "procedural-video" ||
      test.truthAsset !== "procedural-truth" ||
      test.preflightAsset !== "procedural-preflight" ||
      test.rigAsset !== "procedural-rig" ||
      test.seconds !== 5 ||
      test.generations !== 1 ||
      test.estimatedUsd !== 0.35 ||
      test.reservedUsd !== 0.5
    )
      throw new Error("Repeated inputs or per-take budget changed");
    if (
      JSON.stringify(test.configuration) !==
      JSON.stringify({
        prompt: controlledPrompt,
        character_orientation: "video",
        keep_original_sound: false,
        enable_safety_checker: true,
      })
    )
      throw new Error(
        "Exact original configuration required; no seed or additional parameters",
      );
  }
  if (
    plan.pricing.usdPerOutputSecond !== 0.07 ||
    plan.pricing.estimatedTotalUsd !== 0.7 ||
    plan.pricing.reservedTotalUsd !== 1 ||
    plan.pricing.proposedMaximumBudgetUsd !== 1 ||
    plan.pricing.priceValidityHours !== 24
  )
    throw new Error("Repeatability budget changed");
  if (JSON.stringify(plan.evaluation) !== JSON.stringify(repeatabilityCriteria))
    throw new Error("Repeatability criteria changed");
  if (
    JSON.stringify(
      Object.entries(plan.assets)
        .filter(([, v]) => v.upload)
        .map(([k]) => k)
        .sort(),
    ) !== JSON.stringify(["identity", "procedural-video"])
  )
    throw new Error(
      "Only identical identity image and motion reference may be uploaded",
    );
  const hashes: Record<string, string> = {
    identity:
      "1800f2d214ea674d77754681ef8e3c55fe297d8553d9815cd229407276d9ecba",
    "procedural-video":
      "765b27ab247d144f9a9cb1d8c4ab2718d549d9e63924cd2be0352b22fbf1f588",
    "original-output":
      "590c199a5c716df2f3e736a4fc0b606eb9c980824638cadc2bf96430aa1d4100",
  };
  for (const [key, hash] of Object.entries(hashes))
    if (plan.assets[key]?.sha256 !== hash)
      throw new Error(`Original input/output hash changed: ${key}`);
  for (const key of [
    "parent-plan",
    "parent-seal",
    "procedural-truth",
    "procedural-preflight",
    "procedural-rig",
    "pose-model",
    "original-output",
    "original-metadata",
    "original-landmarks",
    "original-metrics",
  ])
    if (!plan.assets[key])
      throw new Error(`Missing preserved evidence: ${key}`);
}

export function assertRepeatabilityApproval(
  plan: RepeatabilityPlan,
  sha256: string,
  approval: RepeatabilityApproval,
  now = Date.now(),
) {
  validateRepeatabilityPlan(plan);
  if (
    approval.approved !== true ||
    approval.planSha256 !== sha256 ||
    approval.maximumBudgetUsd !== 1 ||
    approval.totalGenerations !== 2 ||
    approval.automaticRetries !== 0 ||
    !approval.approvedBy ||
    JSON.stringify([...(approval.references || [])].sort()) !==
      JSON.stringify([...repeatIds].sort())
  )
    throw new Error(
      "New explicit budget approval must bind this exact plan, two repeats, $1 cap and zero retries",
    );
  const age = now - Date.parse(plan.pricing.checkedAt);
  if (!Number.isFinite(age) || age < 0 || age > 24 * 3600000)
    throw new Error("Pricing expired; prepare and approve a refreshed plan");
}

export async function verifyRepeatabilityPlan(
  directory: string,
  repository = process.cwd(),
) {
  for (const name of ["plan.json", "plan.sha256", "PLAN.md"])
    if ((await stat(path.join(directory, name))).mode & 0o222)
      throw new Error(`Plan must be read-only: ${name}`);
  const bytes = await readFile(path.join(directory, "plan.json")),
    sha256 = digest(bytes);
  if (
    (await readFile(path.join(directory, "plan.sha256"), "utf8"))
      .trim()
      .split(/\s/)[0] !== sha256
  )
    throw new Error("Plan checksum mismatch");
  const plan = JSON.parse(bytes.toString()) as RepeatabilityPlan;
  validateRepeatabilityPlan(plan);
  for (const asset of Object.values(plan.assets)) {
    const file = controlledAssetPath(directory, asset),
      bytes = await readFile(file);
    if (
      (await stat(file)).mode & 0o222 ||
      bytes.length !== asset.bytes ||
      digest(bytes) !== asset.sha256
    )
      throw new Error(`Pinned asset changed or writable: ${asset.file}`);
  }
  // Tie all original snapshots to their sealed parent instead of merely accepting new hashes.
  const parentBytes = await readFile(
    controlledAssetPath(directory, plan.assets["parent-plan"]!),
  );
  if (
    digest(parentBytes) !== parentPlanSha256 ||
    (
      await readFile(
        controlledAssetPath(directory, plan.assets["parent-seal"]!),
        "utf8",
      )
    )
      .trim()
      .split(/\s/)[0] !== parentPlanSha256
  )
    throw new Error("Parent seal changed");
  const parent = JSON.parse(parentBytes.toString()) as ControlledPlan;
  for (const [key, parentKey] of Object.entries({
    identity: "identity",
    "procedural-video": "procedural-step-touch-video",
    "procedural-truth": "procedural-step-touch-truth",
    "procedural-preflight": "procedural-step-touch-preflight",
    "procedural-rig": "procedural-step-touch-rig",
    "pose-model": "pose-model",
  }))
    if (plan.assets[key]!.sha256 !== parent.assets[parentKey]!.sha256)
      throw new Error(`Parent snapshot mismatch: ${key}`);
  const configuration = parent.tests.find(
    (t) => t.id === "procedural-step-touch",
  )!.configuration;
  if (
    plan.tests.some(
      (t) => JSON.stringify(t.configuration) !== JSON.stringify(configuration),
    )
  )
    throw new Error("Parent configuration mismatch");
  for (const [file, hash] of Object.entries(plan.pipelineFiles))
    if (digest(await readFile(path.resolve(repository, file))) !== hash)
      throw new Error(`Pinned pipeline changed: ${file}`);
  return { plan, sha256 };
}
