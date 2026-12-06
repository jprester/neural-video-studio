import path from "node:path";
import { readFile, stat } from "node:fs/promises";
import {
  digest,
  controlledAssetPath,
  type FrozenAsset,
} from "./controlledPlan.server";
import {
  studioImageEndpoint,
  studioImageConfiguration,
  studioImageCriteria,
} from "./studioImagePlan.server";
export const correctionPrompt =
  "Correct the performer composition in a single photorealistic studio photograph. PRIORITY 1: Image 1 is the annotated structural blueprint, not a style reference. Match its camera, room geometry, performer initial pose and right-of-center placement. The yellow target box is a placement guide, not an object: the complete performer should occupy 80 to 85 percent of image height, approximately from y=0.08 to y=0.91. Her pelvis midpoint must be near normalized (x=0.559154, y=0.493713), indicated by the crosshair. Do not copy the enlarged centered performer framing from Image 2. PRIORITY 2: Image 2 supplies the photographic studio materials, outfit and appearance. Keep its window layout, floor-wall boundary, perspective and lighting, but make the performer smaller and move her to the blueprint target. Do not zoom the entire photograph or shrink the room: change performer placement/scale and naturally reconstruct any revealed floor/wall. PRIORITY 3: Image 3 is a face-only crop of the approved fictional adult instructor: preserve her facial identity, brown high ponytail and bangs. Keep the burgundy sleeveless leotard, wristbands, burgundy leg warmers and white athletic sneakers from Image 2. Match Image 1's arm/leg pose with plausible anatomy and grounded shoes. Retain coherent daylight from upper camera left with a rightward floor shadow. Exactly one adult performer. Render no guide boxes, crosshairs, skeleton lines, labels, text, logos, mirrors or extra people. Full head, hands and both shoes must remain visible. Output only the finished photographic image.";
export const correctionCriteria = {
  ...studioImageCriteria,
  lighting:
    "Preserve the photographic room/light in Image 2, consistent with the structural scene in Image 1; coherent floor contact and rightward shadow.",
  review:
    "Review this single correction image against all sealed criteria. One success is not reliability evidence. Human image approval required before treating it as an approved video input.",
} as const;
export const correctionConfig = {
  ...studioImageConfiguration(61126),
  prompt: correctionPrompt,
} as const;
export const correctionImageOrder = [
  "guide",
  "base-photo",
  "identity-crop",
] as const;
export interface CorrectionPlan {
  schemaVersion: 1;
  kind: "studio-composition-correction";
  status: "awaiting-budget-approval";
  createdAt: string;
  parentPlanSha256: string;
  endpoint: typeof studioImageEndpoint;
  assets: Record<string, FrozenAsset>;
  pipelineFiles: Record<string, string>;
  request: {
    id: "correction-61126";
    imageAssetOrder: string[];
    configuration: typeof correctionConfig;
    generations: 1;
  };
  pricing: {
    checkedAt: string;
    validityHours: 24;
    usdPerImage: 0.08;
    estimatedTotalUsd: 0.08;
    maximumBudgetUsd: 0.1;
    source: string;
    actualInvoiceUsd: null;
  };
  automaticRetries: 0;
  endpointFallbacks: 0;
  criteria: typeof correctionCriteria;
  crop: { sourceAsset: "identity"; x: 565; y: 0; width: 150; height: 170 };
  target: { pelvis: number[]; box: number[] };
  conditions: string[];
}
export function validateCorrection(p: CorrectionPlan) {
  if (
    p.schemaVersion !== 1 ||
    p.kind !== "studio-composition-correction" ||
    p.status !== "awaiting-budget-approval" ||
    p.parentPlanSha256 !==
      "500cb0b89882af18949d8b12e6a3d498b087c465fef58f56a6ad42efb1cefcfa" ||
    p.endpoint !== studioImageEndpoint ||
    p.automaticRetries !== 0 ||
    p.endpointFallbacks !== 0
  )
    throw new Error(
      "Invalid correction experiment/parent or retry constraints",
    );
  if (
    p.request.id !== "correction-61126" ||
    p.request.generations !== 1 ||
    JSON.stringify(p.request.imageAssetOrder) !==
      JSON.stringify(correctionImageOrder) ||
    JSON.stringify(p.request.configuration) !== JSON.stringify(correctionConfig)
  )
    throw new Error(
      "Exactly one correction request with exact reference order/configuration required",
    );
  if (
    p.pricing.usdPerImage !== 0.08 ||
    p.pricing.estimatedTotalUsd !== 0.08 ||
    p.pricing.maximumBudgetUsd !== 0.1 ||
    p.pricing.validityHours !== 24
  )
    throw new Error("Correction budget changed");
  if (JSON.stringify(p.criteria) !== JSON.stringify(correctionCriteria))
    throw new Error("Correction criteria changed");
  if (
    JSON.stringify(
      Object.entries(p.assets)
        .filter(([, a]) => a.upload)
        .map(([k]) => k)
        .sort(),
    ) !== JSON.stringify([...correctionImageOrder].sort())
  )
    throw new Error(
      "Only target guide, base photo and identity crop may be uploaded",
    );
  if (
    p.assets.identity?.sha256 !==
      "1800f2d214ea674d77754681ef8e3c55fe297d8553d9815cd229407276d9ecba" ||
    p.assets["base-photo"]?.sha256 !==
      "bcfc3b75152e2a5a3aa9e341fdaaa848f36be36f521b0baaddd60c368821f953"
  )
    throw new Error("Approved identity or selected base image changed");
  for (const key of [
    "guide",
    "composition",
    "composition-spec",
    "truth",
    "pose-model",
    "identity-crop",
  ])
    if (!p.assets[key]) throw new Error("Missing correction evidence");
  if (
    JSON.stringify(p.crop) !==
      JSON.stringify({
        sourceAsset: "identity",
        x: 565,
        y: 0,
        width: 150,
        height: 170,
      }) ||
    JSON.stringify(p.target.box) !== JSON.stringify([0.46, 0.08, 0.66, 0.91]) ||
    Math.abs(p.target.pelvis[0]! - 0.5591540648667701) > 1e-12 ||
    Math.abs(p.target.pelvis[1]! - 0.49371340955529697) > 1e-12
  )
    throw new Error("Correction crop or target changed");
}
export async function verifyCorrection(dir: string) {
  for (const f of ["plan.json", "plan.sha256", "PLAN.md"])
    if ((await stat(path.join(dir, f))).mode & 0o222)
      throw new Error("Correction plan must remain read-only");
  const bytes = await readFile(path.join(dir, "plan.json")),
    sha256 = digest(bytes);
  if (
    (await readFile(path.join(dir, "plan.sha256"), "utf8"))
      .trim()
      .split(/\s/)[0] !== sha256
  )
    throw new Error("Correction seal changed");
  const plan = JSON.parse(bytes.toString()) as CorrectionPlan;
  validateCorrection(plan);
  for (const a of Object.values(plan.assets)) {
    const file = controlledAssetPath(dir, a),
      b = await readFile(file);
    if (
      (await stat(file)).mode & 0o222 ||
      b.length !== a.bytes ||
      digest(b) !== a.sha256
    )
      throw new Error("Correction input changed");
  }
  for (const [f, h] of Object.entries(plan.pipelineFiles))
    if (digest(await readFile(f)) !== h)
      throw new Error(`Correction code changed: ${f}`);
  return { plan, sha256 };
}
export interface CorrectionApproval {
  approved: true;
  planSha256: string;
  maximumBudgetUsd: number;
  testId: string;
  totalGenerations: 1;
  automaticRetries: 0;
  approvedBy: string;
}
export function assertCorrectionApproval(
  p: CorrectionPlan,
  sha256: string,
  a: CorrectionApproval,
  now = Date.now(),
) {
  validateCorrection(p);
  if (
    a.approved !== true ||
    a.planSha256 !== sha256 ||
    a.maximumBudgetUsd !== 0.1 ||
    a.testId !== p.request.id ||
    a.totalGenerations !== 1 ||
    a.automaticRetries !== 0 ||
    !a.approvedBy
  )
    throw new Error(
      "Fresh explicit approval of exact correction and $0.10 cap required",
    );
  const age = now - Date.parse(p.pricing.checkedAt);
  if (!Number.isFinite(age) || age < 0 || age > 24 * 3600000)
    throw new Error("Correction price verification expired");
}
export function queueUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.origin !== "https://queue.fal.run" ||
    url.username ||
    url.password
  )
    throw new Error("Untrusted queue URL; never send credentials");
  return url.href;
}
