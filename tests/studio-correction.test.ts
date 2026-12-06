import { test } from "node:test";
import assert from "node:assert/strict";
import {
  correctionImageOrder,
  correctionConfig,
  correctionCriteria,
  validateCorrection,
  assertCorrectionApproval,
  queueUrl,
  type CorrectionPlan,
} from "../src/experiments/studioCorrection.server";
import { studioImageEndpoint } from "../src/experiments/studioImagePlan.server";
function fixture(): CorrectionPlan {
  return {
    schemaVersion: 1,
    kind: "studio-composition-correction",
    status: "awaiting-budget-approval",
    createdAt: "2026-12-06T18:01:36Z",
    parentPlanSha256:
      "500cb0b89882af18949d8b12e6a3d498b087c465fef58f56a6ad42efb1cefcfa",
    endpoint: studioImageEndpoint,
    assets: Object.fromEntries(
      [
        "guide",
        "base-photo",
        "identity-crop",
        "identity",
        "composition",
        "composition-spec",
        "truth",
        "pose-model",
      ].map((key) => [
        key,
        {
          file: `inputs/${key}`,
          source: "Synthetic test only",
          bytes: 1,
          sha256:
            key === "identity"
              ? "1800f2d214ea674d77754681ef8e3c55fe297d8553d9815cd229407276d9ecba"
              : key === "base-photo"
                ? "bcfc3b75152e2a5a3aa9e341fdaaa848f36be36f521b0baaddd60c368821f953"
                : "fixture",
          role: "test",
          upload: ([...correctionImageOrder] as string[]).includes(key),
        },
      ]),
    ),
    pipelineFiles: {},
    request: {
      id: "correction-61126",
      imageAssetOrder: [...correctionImageOrder],
      configuration: structuredClone(correctionConfig),
      generations: 1,
    },
    pricing: {
      checkedAt: "2026-12-06T18:01:36Z",
      validityHours: 24,
      usdPerImage: 0.08,
      estimatedTotalUsd: 0.08,
      maximumBudgetUsd: 0.1,
      source: "synthetic",
      actualInvoiceUsd: null,
    },
    automaticRetries: 0,
    endpointFallbacks: 0,
    criteria: structuredClone(correctionCriteria),
    crop: { sourceAsset: "identity", x: 565, y: 0, width: 150, height: 170 },
    target: {
      pelvis: [0.5591540648667701, 0.49371340955529697],
      box: [0.46, 0.08, 0.66, 0.91],
    },
    conditions: [],
  };
}
test("correction keeps one generation, three ordered image roles and unchanged quantitative limits", () => {
  validateCorrection(fixture());
  for (const change of [
    { num_images: 2 },
    { resolution: "2K" },
    { enable_web_search: true },
    { enable_image_search: true },
    { thinking_level: "high" },
  ]) {
    const p = fixture();
    Object.assign(p.request.configuration, change);
    assert.throws(() => validateCorrection(p), /Exactly one/);
  }
  const p = fixture();
  p.request.imageAssetOrder.reverse();
  assert.throws(() => validateCorrection(p), /Exactly one/);
  const upload = fixture();
  upload.assets.identity!.upload = true;
  assert.throws(() => validateCorrection(upload), /Only target guide/);
  const limits = fixture();
  Object.assign(limits.criteria.composition, {
    maxPelvisOffsetFractionEachAxis: 0.1,
  });
  assert.throws(() => validateCorrection(limits), /criteria changed/);
});
test("correction cannot expand the cap, reuse old approval or submit against expired prices", () => {
  const p = fixture(),
    approval = {
      approved: true as const,
      planSha256: "correction-hash",
      maximumBudgetUsd: 0.1,
      testId: "correction-61126",
      totalGenerations: 1 as const,
      automaticRetries: 0 as const,
      approvedBy: "Synthetic approval only",
    },
    now = Date.parse("2026-12-06T18:10:00Z");
  assertCorrectionApproval(p, "correction-hash", approval, now);
  assert.throws(
    () => assertCorrectionApproval(p, "different-hash", approval, now),
    /Fresh explicit/,
  );
  assert.throws(
    () =>
      assertCorrectionApproval(
        p,
        "correction-hash",
        { ...approval, maximumBudgetUsd: 0.2 },
        now,
      ),
    /Fresh explicit/,
  );
  assert.throws(
    () =>
      assertCorrectionApproval(
        p,
        "correction-hash",
        approval,
        now + 25 * 3600000,
      ),
    /expired/,
  );
  const cost = fixture();
  Object.assign(cost.pricing, { maximumBudgetUsd: 1 });
  assert.throws(() => validateCorrection(cost), /budget changed/);
});
test("queue URLs cannot send credentials to a foreign host, scheme, port or embedded user", () => {
  assert.equal(
    queueUrl("https://queue.fal.run/fal-ai/nano-banana-2/requests/id/status"),
    "https://queue.fal.run/fal-ai/nano-banana-2/requests/id/status",
  );
  for (const url of [
    "http://queue.fal.run/status",
    "https://example.com/status",
    "https://queue.fal.run:444/status",
    "https://user:password@queue.fal.run/status",
    "https://queue.fal.run.example.com/status",
  ])
    assert.throws(() => queueUrl(url), /Untrusted/);
});
