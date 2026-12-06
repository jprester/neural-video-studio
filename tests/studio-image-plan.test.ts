import { test } from "node:test";
import assert from "node:assert/strict";
import {
  studioImageEndpoint,
  studioImageSeeds,
  studioImageConfiguration,
  studioImageCriteria,
  validateStudioImagePlan,
  assertStudioImageApproval,
  type StudioImagePlan,
} from "../src/experiments/studioImagePlan.server";
function fixture(): StudioImagePlan {
  return {
    schemaVersion: 1,
    kind: "studio-keyframes",
    createdAt: "2026-12-06T17:43:58Z",
    status: "awaiting-budget-approval",
    endpoint: studioImageEndpoint,
    assets: Object.fromEntries(
      [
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
              : "fixture",
          role: "test",
          upload: ["identity", "composition"].includes(key),
        },
      ]),
    ),
    pipelineFiles: {},
    tests: studioImageSeeds.map((seed) => ({
      id: `studio-${seed}`,
      imageAssetOrder: ["composition", "identity"],
      configuration: studioImageConfiguration(seed),
      estimatedUsd: 0.08,
      reservedUsd: 0.1,
    })),
    pricing: {
      checkedAt: "2026-12-06T17:43:58Z",
      validityHours: 24,
      source: "synthetic",
      schemaSource: "synthetic",
      quotedUsdPerImage: 0.08,
      estimatedTotalUsd: 0.16,
      maximumBudgetUsd: 0.2,
      actualInvoiceUsd: null,
    },
    automaticRetries: 0,
    endpointFallbacks: 0,
    criteria: structuredClone(studioImageCriteria),
    conditions: [],
  };
}
test("studio images cannot silently enable search, higher resolution, extra generations or swap reference roles", () => {
  validateStudioImagePlan(fixture());
  for (const change of [
    { enable_web_search: true },
    { enable_image_search: true },
    { resolution: "2K" },
    { num_images: 2 },
    { thinking_level: "high" },
    { history: [{ role: "user" }] },
  ]) {
    const p = fixture();
    Object.assign(p.tests[0]!.configuration, change);
    assert.throws(() => validateStudioImagePlan(p), /Exact image/);
  }
  const swapped = fixture();
  swapped.tests[1]!.imageAssetOrder.reverse();
  assert.throws(() => validateStudioImagePlan(swapped), /Exact image/);
  const upload = fixture();
  upload.assets.truth!.upload = true;
  assert.throws(() => validateStudioImagePlan(upload), /Only composition/);
  const identity = fixture();
  identity.assets.identity!.sha256 = "different";
  assert.throws(() => validateStudioImagePlan(identity), /identity changed/);
});
test("studio budget approval cannot reuse another experiment, expand spending or outlive price verification", () => {
  const p = fixture(),
    a = {
      approved: true as const,
      planSha256: "image-plan",
      maximumBudgetUsd: 0.2,
      testIds: p.tests.map((t) => t.id),
      totalGenerations: 2 as const,
      automaticRetries: 0 as const,
      approvedBy: "Synthetic approval only",
    },
    now = Date.parse("2026-12-06T18:00:00Z");
  assertStudioImageApproval(p, "image-plan", a, now);
  assert.throws(
    () => assertStudioImageApproval(p, "another-plan", a, now),
    /Explicit approval/,
  );
  assert.throws(
    () =>
      assertStudioImageApproval(
        p,
        "image-plan",
        { ...a, maximumBudgetUsd: 1 },
        now,
      ),
    /Explicit approval/,
  );
  assert.throws(
    () => assertStudioImageApproval(p, "image-plan", a, now + 25 * 3600000),
    /pricing expired/,
  );
  const cost = fixture();
  cost.pricing.maximumBudgetUsd = 1;
  assert.throws(() => validateStudioImagePlan(cost), /budget changed/);
  const count = fixture();
  count.tests.push({ ...count.tests[0]! });
  assert.throws(() => validateStudioImagePlan(count), /Exactly two/);
});
