import path from "node:path";
import { readFile, stat } from "node:fs/promises";
import {
  digest,
  controlledAssetPath,
  type FrozenAsset,
} from "./controlledPlan.server";
export const studioImageEndpoint = "fal-ai/nano-banana-2/edit";
export const studioImageSeeds = [61124, 61125] as const;
export const studioImagePrompt =
  "Create exactly one photorealistic full-body studio photograph using both references. Image 1 is the composition and pose blueprint: preserve its stationary camera, perspective, performer position and scale, full-body framing, initial standing pose, floor-wall boundary, window-frame locations and floor-line directions. Image 2 is the identity and wardrobe reference: use that same fictional adult woman, face, brown high ponytail with bangs, burgundy sleeveless leotard, burgundy wristbands and leg warmers, and white athletic sneakers. Replace only the CGI performer's identity and clothing with this approved instructor; do not retain the CGI face, black-and-red bodysuit, boots or logo. Do not transfer Image 2's neutral background, padded side panels or larger body scale. Render the entire room with realistic plaster, pale teal window frames and light wood flooring while keeping Image 1's layout. Soft daylight from upper camera left and a coherent contact shadow toward the right. Keep the entire head, hands and both shoes visible with the same margins as Image 1, approximately 83 percent body-height occupancy. One adult performer, no extra people, no mirrors, no text, no logos, no new objects or architectural redesign. Preserve plausible hands, anatomy and grounded feet.";
export const studioImageCriteria = {
  version: 1,
  identity:
    "Separate RGB review against approved instructor; recognizable face/hairstyle, realism and identity each >=4/5, all specified outfit elements retained. No automatic face-identity claim.",
  composition: {
    fullBodyVisible: true,
    bodyHeightFraction: [0.8, 0.85],
    maxPelvisOffsetFractionEachAxis: 0.03,
    floorWallYFraction: 0.7,
    floorWallTolerance: 0.02,
    minimumManuallyMatchedVisibleAnchors: 6,
    anchorRmsNormalizedMax: 0.02,
    anchorMaximumNormalizedError: 0.04,
  },
  pose: "All 12 essential pose landmarks confident at >=0.5; report static proportion-adjusted position/angle diagnostics and landmark bounds. These are not motion or identity acceptance.",
  lighting:
    "Image 1's light direction and coherent floor contact/shadow; natural room/materials, no major anatomy, framing or floating-foot artifacts.",
  review:
    "Human image approval required before treating an output as an approved video input. Report both seeds, failures and differences; do not treat two images as proof of reliability.",
  continuation:
    "No video generation, additional images, endpoint fallback or automatic retries. Any motion-control test requires a separate plan and budget. Prior strict 1/3 motion result is unchanged.",
} as const;
export function studioImageConfiguration(seed: number) {
  return {
    prompt: studioImagePrompt,
    num_images: 1,
    resolution: "1K",
    aspect_ratio: "16:9",
    output_format: "png",
    seed,
    safety_tolerance: "4",
    thinking_level: "minimal",
    include_thoughts: false,
    return_history: false,
    sync_mode: false,
    limit_generations: true,
    enable_web_search: false,
    enable_image_search: false,
  } as const;
}
export interface StudioImagePlan {
  schemaVersion: 1;
  kind: "studio-keyframes";
  createdAt: string;
  status: "awaiting-budget-approval";
  endpoint: typeof studioImageEndpoint;
  assets: Record<string, FrozenAsset>;
  pipelineFiles: Record<string, string>;
  tests: Array<{
    id: string;
    imageAssetOrder: string[];
    configuration: ReturnType<typeof studioImageConfiguration>;
    estimatedUsd: number;
    reservedUsd: number;
  }>;
  pricing: {
    checkedAt: string;
    validityHours: 24;
    source: string;
    schemaSource: string;
    quotedUsdPerImage: number;
    estimatedTotalUsd: number;
    maximumBudgetUsd: number;
    actualInvoiceUsd: null;
  };
  automaticRetries: 0;
  endpointFallbacks: 0;
  criteria: typeof studioImageCriteria;
  conditions: string[];
}
export function validateStudioImagePlan(p: StudioImagePlan) {
  if (
    p.schemaVersion !== 1 ||
    p.kind !== "studio-keyframes" ||
    p.status !== "awaiting-budget-approval" ||
    p.endpoint !== studioImageEndpoint ||
    p.automaticRetries !== 0 ||
    p.endpointFallbacks !== 0
  )
    throw new Error("Invalid image experiment or retry/endpoint constraints");
  if (p.tests.length !== 2)
    throw new Error("Exactly two image requests allowed");
  p.tests.forEach((t, i) => {
    if (
      t.id !== `studio-${studioImageSeeds[i]}` ||
      JSON.stringify(t.imageAssetOrder) !==
        JSON.stringify(["composition", "identity"]) ||
      JSON.stringify(t.configuration) !==
        JSON.stringify(studioImageConfiguration(studioImageSeeds[i]!)) ||
      t.estimatedUsd !== 0.08 ||
      t.reservedUsd !== 0.1
    )
      throw new Error(
        "Exact image references, configuration and per-request budget required",
      );
  });
  if (
    p.pricing.quotedUsdPerImage !== 0.08 ||
    p.pricing.estimatedTotalUsd !== 0.16 ||
    p.pricing.maximumBudgetUsd !== 0.2 ||
    p.pricing.validityHours !== 24
  )
    throw new Error("Image budget changed");
  if (JSON.stringify(p.criteria) !== JSON.stringify(studioImageCriteria))
    throw new Error("Image acceptance criteria changed");
  if (
    JSON.stringify(
      Object.entries(p.assets)
        .filter(([, a]) => a.upload)
        .map(([k]) => k)
        .sort(),
    ) !== JSON.stringify(["composition", "identity"])
  )
    throw new Error(
      "Only composition and approved identity images may be uploaded",
    );
  if (
    p.assets.identity?.sha256 !==
    "1800f2d214ea674d77754681ef8e3c55fe297d8553d9815cd229407276d9ecba"
  )
    throw new Error("Approved identity changed");
  for (const key of [
    "composition",
    "identity",
    "composition-spec",
    "truth",
    "pose-model",
  ])
    if (!p.assets[key]) throw new Error("Missing image-test evidence");
}
export async function verifyStudioImagePlan(dir: string) {
  for (const file of ["plan.json", "plan.sha256", "PLAN.md"])
    if ((await stat(path.join(dir, file))).mode & 0o222)
      throw new Error("Plan must remain read-only");
  const bytes = await readFile(path.join(dir, "plan.json")),
    sha256 = digest(bytes);
  if (
    (await readFile(path.join(dir, "plan.sha256"), "utf8"))
      .trim()
      .split(/\s/)[0] !== sha256
  )
    throw new Error("Image plan seal changed");
  const plan = JSON.parse(bytes.toString()) as StudioImagePlan;
  validateStudioImagePlan(plan);
  for (const asset of Object.values(plan.assets)) {
    const file = controlledAssetPath(dir, asset),
      b = await readFile(file);
    if (
      (await stat(file)).mode & 0o222 ||
      b.length !== asset.bytes ||
      digest(b) !== asset.sha256
    )
      throw new Error("Image snapshot changed");
  }
  for (const [file, h] of Object.entries(plan.pipelineFiles))
    if (digest(await readFile(file)) !== h)
      throw new Error(`Image pipeline changed: ${file}`);
  return { plan, sha256 };
}
export interface StudioImageApproval {
  approved: true;
  planSha256: string;
  maximumBudgetUsd: number;
  testIds: string[];
  totalGenerations: 2;
  automaticRetries: 0;
  approvedBy: string;
}
export function assertStudioImageApproval(
  plan: StudioImagePlan,
  sha256: string,
  a: StudioImageApproval,
  now = Date.now(),
) {
  validateStudioImagePlan(plan);
  if (
    a.approved !== true ||
    a.planSha256 !== sha256 ||
    a.maximumBudgetUsd !== 0.2 ||
    a.totalGenerations !== 2 ||
    a.automaticRetries !== 0 ||
    !a.approvedBy ||
    JSON.stringify(a.testIds) !== JSON.stringify(plan.tests.map((t) => t.id))
  )
    throw new Error(
      "Explicit approval of this exact image plan and $0.20 maximum required",
    );
  const age = now - Date.parse(plan.pricing.checkedAt);
  if (!Number.isFinite(age) || age < 0 || age > 24 * 3600000)
    throw new Error("Image pricing expired; refresh and approve a new plan");
}
