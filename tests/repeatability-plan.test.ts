import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parentPlanSha256,
  repeatIds,
  repeatabilityCriteria,
  validateRepeatabilityPlan,
  assertRepeatabilityApproval,
  type RepeatabilityPlan,
} from "../src/experiments/repeatabilityPlan.server";
import {
  controlledEndpoint,
  controlledPrompt,
} from "../src/experiments/controlledPlan.server";

function fixture(): RepeatabilityPlan {
  const assets: RepeatabilityPlan["assets"] = {};
  for (const key of [
    "identity",
    "procedural-video",
    "procedural-truth",
    "procedural-preflight",
    "procedural-rig",
    "pose-model",
    "parent-plan",
    "parent-seal",
    "original-output",
    "original-metadata",
    "original-landmarks",
    "original-metrics",
  ])
    assets[key] = {
      file: `inputs/${key}`,
      source: "Synthetic test only, never uploaded",
      sha256: "fixture",
      bytes: 1,
      role: "test",
      upload: ["identity", "procedural-video"].includes(key),
    };
  assets.identity!.sha256 =
    "1800f2d214ea674d77754681ef8e3c55fe297d8553d9815cd229407276d9ecba";
  assets["procedural-video"]!.sha256 =
    "765b27ab247d144f9a9cb1d8c4ab2718d549d9e63924cd2be0352b22fbf1f588";
  assets["original-output"]!.sha256 =
    "590c199a5c716df2f3e736a4fc0b606eb9c980824638cadc2bf96430aa1d4100";
  return {
    schemaVersion: 2,
    kind: "procedural-repeatability",
    parentPlanSha256,
    experimentId: "synthetic",
    createdAt: "2026-12-06T16:52:37Z",
    status: "awaiting-budget-approval",
    endpoint: controlledEndpoint,
    assets,
    pipelineFiles: {},
    tests: repeatIds.map((id) => ({
      id,
      imageAsset: "identity",
      videoAsset: "procedural-video",
      truthAsset: "procedural-truth",
      preflightAsset: "procedural-preflight",
      rigAsset: "procedural-rig",
      seconds: 5,
      generations: 1,
      estimatedUsd: 0.35,
      reservedUsd: 0.5,
      configuration: {
        prompt: controlledPrompt,
        character_orientation: "video",
        keep_original_sound: false,
        enable_safety_checker: true,
      },
    })),
    pricing: {
      checkedAt: "2026-12-06T16:52:37Z",
      source: "synthetic",
      schemaSource: "synthetic",
      usdPerOutputSecond: 0.07,
      quotedText: "synthetic",
      estimatedTotalUsd: 0.7,
      proposedMaximumBudgetUsd: 1,
      reservedTotalUsd: 1,
      actualBilledUsd: null,
      priceValidityHours: 24,
    },
    constraints: {
      totalGenerations: 2,
      generationsPerReference: 2,
      automaticRetries: 0,
      endpointFallbacks: 0,
      uploadsBeforeApproval: false,
      previousApprovalReusable: false,
      uncertainSubmission: "stop",
    },
    evaluation: structuredClone(repeatabilityCriteria),
    conditions: {},
    artifacts: [],
  };
}
test("repeat batch rejects changed motion/image bytes, extra parameters and upload expansion", () => {
  validateRepeatabilityPlan(fixture());
  const bytes = fixture();
  bytes.assets["procedural-video"]!.sha256 = "changed";
  assert.throws(() => validateRepeatabilityPlan(bytes), /hash changed/);
  const image = fixture();
  image.assets.identity!.sha256 = "changed";
  assert.throws(() => validateRepeatabilityPlan(image), /hash changed/);
  const seed = fixture();
  Object.assign(seed.tests[1]!.configuration, { seed: 123 });
  assert.throws(
    () => validateRepeatabilityPlan(seed),
    /configuration required/,
  );
  const upload = fixture();
  upload.assets["original-output"]!.upload = true;
  assert.throws(() => validateRepeatabilityPlan(upload), /Only identical/);
});
test("repeat batch cannot add attempts, enlarge spending or relax criteria", () => {
  const retries = fixture();
  Object.assign(retries.constraints, { automaticRetries: 1 });
  assert.throws(() => validateRepeatabilityPlan(retries), /zero retries/);
  const third = fixture();
  third.tests.push({ ...third.tests[0]! });
  assert.throws(() => validateRepeatabilityPlan(third), /Exactly two/);
  const budget = fixture();
  budget.pricing.proposedMaximumBudgetUsd = 2;
  assert.throws(() => validateRepeatabilityPlan(budget), /budget changed/);
  const metrics = fixture();
  Object.assign(metrics.evaluation.primaryMotion, {
    mean2DJointAngleErrorMaxDegrees: 30,
  });
  assert.throws(() => validateRepeatabilityPlan(metrics), /criteria changed/);
});
test("repeat submission requires fresh approval of this batch and a current price quote", () => {
  const plan = fixture(),
    approval = {
      approved: true as const,
      planSha256: "new-plan-hash",
      maximumBudgetUsd: 1,
      references: [...repeatIds],
      totalGenerations: 2 as const,
      automaticRetries: 0 as const,
      approvedBy: "Synthetic approval only",
    },
    now = Date.parse("2026-12-06T17:00:00Z");
  assertRepeatabilityApproval(plan, "new-plan-hash", approval, now);
  assert.throws(
    () => assertRepeatabilityApproval(plan, "another-hash", approval, now),
    /New explicit budget approval/,
  );
  assert.throws(
    () =>
      assertRepeatabilityApproval(
        plan,
        "new-plan-hash",
        { ...approval, maximumBudgetUsd: 0.7 },
        now,
      ),
    /New explicit budget approval/,
  );
  assert.throws(
    () =>
      assertRepeatabilityApproval(
        plan,
        "new-plan-hash",
        { ...approval, references: [repeatIds[0]] },
        now,
      ),
    /New explicit budget approval/,
  );
  assert.throws(
    () =>
      assertRepeatabilityApproval(
        plan,
        "new-plan-hash",
        approval,
        now + 48 * 3600000,
      ),
    /Pricing expired/,
  );
});
