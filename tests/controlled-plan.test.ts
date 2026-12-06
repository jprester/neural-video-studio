import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, chmod } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  controlledCriteria,
  controlledIds,
  controlledEndpoint,
  controlledPrompt,
  validateControlledPlan,
  verifyControlledPlan,
  digest,
  assertControlledApproval,
  type ControlledPlan,
} from "../src/experiments/controlledPlan.server";
function fixture(): ControlledPlan {
  const assets: ControlledPlan["assets"] = {};
  for (const key of [
    "identity",
    ...controlledIds.flatMap((id) => [
      id + "-video",
      id + "-truth",
      id + "-preflight",
      id + "-rig",
    ]),
  ])
    assets[key] = {
      file: "inputs/" + key,
      source: "Synthetic test fixture, never submitted",
      bytes: Buffer.byteLength(key),
      sha256: digest(key),
      role: "test",
      upload: key === "identity" || key.endsWith("-video"),
    };
  return {
    schemaVersion: 1,
    experimentId: "synthetic",
    createdAt: "2026-12-06T00:00:00Z",
    status: "awaiting-budget-approval",
    endpoint: controlledEndpoint,
    assets,
    pipelineFiles: {},
    tests: controlledIds.map((id) => ({
      id,
      imageAsset: "identity",
      videoAsset: id + "-video",
      truthAsset: id + "-truth",
      preflightAsset: id + "-preflight",
      rigAsset: id + "-rig",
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
      checkedAt: "2026-12-06T00:00:00Z",
      source: "https://example.invalid",
      schemaSource: "https://example.invalid",
      usdPerOutputSecond: 0.07,
      quotedText: "fixture",
      estimatedTotalUsd: 0.7,
      proposedMaximumBudgetUsd: 1,
      reservedTotalUsd: 1,
      actualBilledUsd: null,
      priceValidityHours: 24,
    },
    constraints: {
      totalGenerations: 2,
      generationsPerReference: 1,
      automaticRetries: 0,
      endpointFallbacks: 0,
      uploadsBeforeApproval: false,
      previousApprovalReusable: false,
      uncertainSubmission: "stop",
    },
    evaluation: structuredClone(controlledCriteria),
    conditions: {},
    artifacts: [],
  };
}
test("submission approval cannot reuse another plan or an expired price snapshot", () => {
  const plan = fixture(),
    approval = {
      approved: true as const,
      planSha256: "exact-hash",
      maximumBudgetUsd: 1,
      references: [...controlledIds],
      totalGenerations: 2 as const,
      automaticRetries: 0 as const,
      approvedBy: "Synthetic test approval; no network calls",
    };
  assertControlledApproval(
    plan,
    "exact-hash",
    approval,
    Date.parse("2026-12-06T01:00:00Z"),
  );
  assert.throws(
    () =>
      assertControlledApproval(
        plan,
        "new-hash",
        approval,
        Date.parse("2026-12-06T01:00:00Z"),
      ),
    /New explicit approval/,
  );
  assert.throws(
    () =>
      assertControlledApproval(
        plan,
        "exact-hash",
        approval,
        Date.parse("2026-12-08T01:00:00Z"),
      ),
    /expired/,
  );
  assert.throws(
    () =>
      assertControlledApproval(
        plan,
        "exact-hash",
        { ...approval, references: [controlledIds[0]] },
        Date.parse("2026-12-06T01:00:00Z"),
      ),
    /two references/,
  );
});
test("controlled plan fixes two distinct references, one identity, one configuration and no retries", () => {
  validateControlledPlan(fixture());
  const duplicate = fixture();
  duplicate.tests[1]!.videoAsset = duplicate.tests[0]!.videoAsset;
  assert.throws(() => validateControlledPlan(duplicate), /distinct/);
  const changed = fixture();
  changed.tests[1]!.configuration.prompt = "different choreography text";
  assert.throws(() => validateControlledPlan(changed), /exact same/);
  const secondImage = fixture();
  secondImage.tests[1]!.imageAsset = "another-image";
  assert.throws(() => validateControlledPlan(secondImage), /exact same/);
  const retry = fixture();
  (retry.constraints as { automaticRetries: number }).automaticRetries = 1;
  assert.throws(() => validateControlledPlan(retry), /One-shot/);
});
test("budget reservations and upload allowlist cannot silently expand", () => {
  const lowerBudget = fixture();
  lowerBudget.pricing.proposedMaximumBudgetUsd = 0.9;
  assert.throws(() => validateControlledPlan(lowerBudget), /exceeds/);
  const largerBudget = fixture();
  largerBudget.pricing.proposedMaximumBudgetUsd = 2;
  assert.throws(() => validateControlledPlan(largerBudget), /budget/);
  const extraUpload = fixture();
  extraUpload.assets[controlledIds[0] + "-truth"]!.upload = true;
  assert.throws(() => validateControlledPlan(extraUpload), /Only the approved/);
  const changedCriteria = fixture();
  (
    changedCriteria.evaluation.primaryMotion as {
      mean2DJointAngleErrorMaxDegrees: number;
    }
  ).mean2DJointAngleErrorMaxDegrees = 30;
  assert.throws(
    () => validateControlledPlan(changedCriteria),
    /criteria changed/,
  );
});
test("read-only plan seal detects plan bytes, snapshot bytes and evaluator drift without network access", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "nvs-plan-fixture-"));
  await mkdir(path.join(root, "inputs"));
  const plan = fixture();
  plan.pipelineFiles = { "evaluator.ts": digest("pinned code") };
  await writeFile(path.join(root, "evaluator.ts"), "pinned code");
  for (const [key, asset] of Object.entries(plan.assets))
    await writeFile(path.join(root, asset.file), key, { mode: 0o444 });
  const bytes = JSON.stringify(plan) + "\n";
  await writeFile(path.join(root, "plan.json"), bytes, { mode: 0o444 });
  await writeFile(
    path.join(root, "plan.sha256"),
    digest(bytes) + "  plan.json\n",
    { mode: 0o444 },
  );
  assert.equal((await verifyControlledPlan(root, root)).sha256, digest(bytes));
  const file = path.join(root, plan.assets.identity!.file);
  await chmod(file, 0o644);
  await assert.rejects(verifyControlledPlan(root, root), /read-only/);
  await writeFile(file, "tampered");
  await chmod(file, 0o444);
  await assert.rejects(
    verifyControlledPlan(root, root),
    /Pinned asset changed/,
  );
  await chmod(file, 0o644);
  await writeFile(file, "identity");
  await chmod(file, 0o444);
  await writeFile(path.join(root, "evaluator.ts"), "new code");
  await assert.rejects(verifyControlledPlan(root, root), /pipeline changed/);
  await writeFile(path.join(root, "evaluator.ts"), "pinned code");
  await chmod(path.join(root, "plan.json"), 0o644);
  await writeFile(path.join(root, "plan.json"), bytes + " ");
  await chmod(path.join(root, "plan.json"), 0o444);
  await assert.rejects(verifyControlledPlan(root, root), /checksum/);
  assert.notEqual(await readFile(path.join(root, "plan.json"), "utf8"), bytes);
});
