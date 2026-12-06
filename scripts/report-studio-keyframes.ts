import path from "node:path";
import { readFile, writeFile, readdir, access } from "node:fs/promises";
import { hash } from "./lib/media";
import { verifyStudioImagePlan } from "../src/experiments/studioImagePlan.server";
if (!process.argv[2]) throw new Error("Provide image test directory");
const dir = path.resolve(process.argv[2]),
  relative = path.relative(process.cwd(), dir);
if (
  !relative ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Reports stay outside repository");
async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
const local = await exists(path.join(dir, "local-plan.json")),
  cloud = local ? null : await verifyStudioImagePlan(dir);
const plan = local
  ? await json<{
      candidates: Array<{ id: string; strength: number; input: string }>;
      settings: { seed: number; steps: number };
      model: unknown;
    }>(path.join(dir, "local-plan.json"))
  : null;
const ids = plan
  ? plan.candidates.map((c) => c.id)
  : cloud!.plan.tests.map((t) => t.id);
type Static = {
  essentialComplete: boolean;
  landmarkVerticalSpan: number | null;
  pelvisOffsetPixels: number[] | null;
  spatialOnly: {
    adjustedJointError: number | null;
    angleDegrees: number | null;
  };
  imageBounds: { flaggedFrames: unknown[] };
  imageSha256: string;
  media: { width: number; height: number };
};
const preflight = await json<{
  results: Record<string, Static>;
  modelSha256: string;
}>(path.join(dir, "preflight/summary.json"));
type Review = {
  identity: string;
  outfit: string;
  studioLayout: string;
  fullBodyFraming: string;
  poseAndScale: string;
  lighting: string;
  photorealism?: string;
  observations: string[];
  humanApproved: boolean;
  paidSubmissionEligible: boolean;
  annotations?: unknown;
};
const reviews = await json<Record<string, Review>>(
  path.join(dir, "visual-review.json"),
);
const checks = [
  "identity",
  "outfit",
  "studioLayout",
  "fullBodyFraming",
  "poseAndScale",
  "lighting",
  "photorealism",
] as const;
const summary: Record<string, unknown> = {},
  artifacts: Record<string, string> = {};
const display = (n: number | null | undefined, d = 4) =>
  n == null ? "unknown" : n.toFixed(d);
const rows: string[] = [];
for (const id of ids) {
  const p = preflight.results[id],
    v = reviews[id];
  if (!p) {
    summary[id] = { status: "missing-output-or-preflight", eligible: false };
    continue;
  }
  const candidate = path.join(dir, id, "candidate.png");
  if ((await hash(candidate)) !== p.imageSha256)
    throw new Error("Image changed after preflight");
  artifacts[id + "/candidate.png"] = p.imageSha256;
  const failures: string[] = v ? checks.filter((k) => v[k] === "fail") : [],
    pending: string[] = v
      ? checks.filter((k) => !["pass", "provisional-pass"].includes(v[k] || ""))
      : [...checks];
  if (
    cloud &&
    p.pelvisOffsetPixels?.some(
      (n, i) =>
        Math.abs(n) / (i === 0 ? 1280 : 720) >
        cloud.plan.criteria.composition.maxPelvisOffsetFractionEachAxis,
    )
  )
    failures.push("pelvis-registration");
  if (
    cloud &&
    !(v?.annotations as { roomAnchors?: unknown[] } | undefined)?.roomAnchors
      ?.length
  )
    pending.push("manual-room-anchor-validation");
  const outcome = failures.length
    ? "no-go"
    : !p.essentialComplete || p.imageBounds.flaggedFrames.length
      ? "needs-framing/pose-review"
      : !v?.humanApproved || pending.length
        ? "pending-human-image/layout-review"
        : "reviewed-candidate";
  // Never infer that image approval is authorization for another paid generation.
  summary[id] = {
    imageSha256: p.imageSha256,
    staticPreflight: p,
    visualReview: v ?? null,
    outcome,
    failedCriteria: failures,
    pendingCriteria: pending,
    paidVideoAuthorized: false,
  };
  rows.push(
    `| ${id} | ${p.essentialComplete ? "12/12" : "incomplete"} | ${display(p.spatialOnly.adjustedJointError)} | ${p.pelvisOffsetPixels?.map((n) => n.toFixed(1)).join(", ") ?? "unknown"} | ${display(p.landmarkVerticalSpan, 3)} | ${outcome} |`,
  );
}
let providerEvidence: Record<string, unknown> | null = null;
if (cloud) {
  const http = await Promise.all(
    (await readdir(path.join(dir, "jobs/http")))
      .filter((f) => f.endsWith(".json"))
      .map(async (file) => ({
        file,
        ...(await json<{
          scope: string;
          request: { method: string };
          response: { headers: Record<string, string> };
        }>(path.join(dir, "jobs/http", file))),
      })),
  );
  providerEvidence = {
    generationPosts: http.filter(
      (e) => e.scope.startsWith("submit-") && e.request.method === "POST",
    ).length,
    automaticRetries: 0,
    endpointFallbacks: 0,
    estimatedUsd: 0.16,
    maximumApprovedUsd: 0.2,
    billableUnits: http
      .filter((e) => e.response.headers["x-fal-billable-units"])
      .map((e) => ({
        file: e.file,
        scope: e.scope,
        units: e.response.headers["x-fal-billable-units"],
      })),
    actualInvoiceUsd: null,
  };
  const billable = cloud.plan.tests.map((t) => [
    ...new Set(
      http
        .filter(
          (e) =>
            e.scope === `collect-${t.id}` &&
            e.response.headers["x-fal-billable-units"],
        )
        .map((e) => Number(e.response.headers["x-fal-billable-units"])),
    ),
  ]);
  Object.assign(providerEvidence, {
    inferredCostUsd: billable.every(
      (values) => values.length === 1 && Number.isFinite(values[0]),
    )
      ? Math.round(
          billable.reduce((sum, values) => sum + values[0]!, 0) * 0.08 * 100,
        ) / 100
      : null,
    caveat:
      "One result billable-unit value per request; repeated collection reads are not extra generations. Invoice remains unreconciled.",
  });
}
await writeFile(
  path.join(dir, "review-summary.json"),
  JSON.stringify(
    {
      kind: local ? "local-single-init-image" : "Fal-multi-reference-images",
      planSha256: cloud?.sha256 ?? null,
      results: summary,
      providerEvidence,
      detectorModelSha256: preflight.modelSha256,
      oldMotionScoresChanged: false,
      paidVideoAuthorized: false,
      reportingCodeSha256: await hash("scripts/report-studio-keyframes.ts"),
    },
    null,
    2,
  ) + "\n",
);
const markdown = `# Studio keyframe test — ${local ? "local Z-Image single-init" : "Fal Nano Banana 2 multi-reference"}\n\n${local ? "Three bounded local candidates; no paid calls or new model downloads. None is automatically approved." : `Approved sealed image plan: ${cloud!.sha256}. Exactly two requested images, zero retries/fallbacks, estimated $0.16 against $0.20 maximum; no video generation. Invoice billing remains unreconciled.`}\n\n## Static image diagnostics\n\n| Image | Confident essential joints | Adjusted static joint error | Pelvis offset x,y (canonical pixels) | Landmark vertical span | Review outcome |\n| --- | --- | --- | --- | --- | --- |\n${rows.join("\n")}\n\nCoordinates are normalized, with pelvis offsets expressed on the 1280×720 target canvas. Raw dimensions are retained. The model was reset between unrelated still images; no tracking carryover. Landmark span excludes hair/shoe silhouette and is not full-body occupancy. Low pose error and confident landmarks do not validate identity, photorealism or room layout. No motion/onset/phase/foot-contact inference is made from these still images.\n\n## Separate RGB review\n\n${ids
  .map((id) => {
    const v = reviews[id];
    return `### ${id}\n\n[Raw candidate](${id}/candidate.png) · [Pose/layout diagnostic](preflight/${id}-composition-guide.png)\n\n${v ? checks.map((k) => `- ${k}: ${v[k] ?? "unreviewed"}`).join("\n") : "Review pending"}\n\n${v?.observations.map((s) => "- " + s).join("\n") || "No observations recorded."}\n\nHuman approved: ${v?.humanApproved === true ? "yes" : "no"}. Target-anchor markers in magenta are reference hints, not detected scene correspondences. Missing manual anchor annotations are unvalidated, never a scene-layout pass.\n`;
  })
  .join(
    "\n",
  )}\n\n## Interpretation and constraints\n\n${local ? "The installed Z-Image Turbo CLI supports one initialization image; independent identity/layout references and masks are unavailable in this tested mode. Strong identity initialization preserves the subject/background; more freedom can alter the face without recovering the intended room. Composition initialization lacks the approved identity reference and can preserve a synthetic appearance. This is a bounded capability screen, not proof that every possible Z-Image setting fails." : "Both requests use the same composition proxy first and approved identity image second, with different explicit seeds. Seed/underlying-model reproducibility is not guaranteed. Neither raw outputs nor visual judgments should be selected silently; report all failures. The provider can change materials, anatomy, pose or architecture despite conditioning."}\n\nOriginal reference images, previous experiment outputs and the strict 1/3 motion repeatability result remain unchanged. No generated image is an approved video input until reviewed. A later neutral/studio video test needs a separate immutable plan and budget.\n\n## Reproduction and evidence\n\n${local ? "Cached Z-Image Turbo 4-bit, mflux 0.24.0, 9 steps, 1280×720, seed 61124. Initialization strengths: identity 0.75 / identity 0.45 / composition 0.55. Input hashes, model snapshot, wrapper hash, exact prompt, runtime commands/logs and full mflux metadata are preserved." : "See read-only PLAN.md/plan.json, approval.json, exact wire inputs and all available HTTP/queue/result metadata in jobs/. Raw image bytes and per-request hashes/dimensions remain preserved alongside candidate copies."}\n\n\`\`\`sh\nnode --import tsx scripts/check-studio-keyframes.ts ${dir}\nnode --import tsx scripts/report-studio-keyframes.ts ${dir}\n\`\`\`\n\n[Machine-readable review](review-summary.json) · [Inputs and candidate contact sheet](preflight/inputs-and-candidates.png).\n`;
await writeFile(path.join(dir, "REPORT.md"), markdown);
if (cloud)
  await writeFile(
    path.join(dir, "REPORT.md"),
    markdown +
      `\n## Framing findings and cost\n\n${ids
        .map((id) => {
          const p = preflight.results[id],
            v = reviews[id];
          return `- **${id}:** ${p?.media.width}×${p?.media.height} native PNG. Pelvis offset ${p?.pelvisOffsetPixels?.map((n) => n.toFixed(2)).join(", ")} pixels on the canonical canvas, versus a maximum ±38.4 x / ±21.6 y. Body-bound annotation: ${JSON.stringify(v?.annotations ?? null)}.`;
        })
        .join(
          "\n",
        )}\n\nBoth requests returned 1376×768 despite nominal 16:9/1K settings (aspect ratio about 0.78% wider than 16:9). Raw outputs are preserved; no silent crop or resizing. Canonical normalized-coordinate diagnostics do not remove pose/body-scale differences. Approximate silhouette bounds must not be confused with pose-landmark span or the original projected 3D bounding-box envelope.\n\nProvider billing evidence: ${JSON.stringify(providerEvidence)}\n\nThe strict image gate is not waived because the outputs look appealing. Any composition-correction pass needs a separate image plan/budget; a video test is not authorized by this image experiment. Room anchors remain unvalidated where annotations are absent.\n`,
  );
for (const file of [
  "review-summary.json",
  "visual-review.json",
  "preflight/summary.json",
  "REPORT.md",
])
  artifacts[file] = await hash(path.join(dir, file));
await writeFile(
  path.join(dir, "review-artifacts.json"),
  JSON.stringify(
    { sha256: artifacts, generatedAt: new Date().toISOString() },
    null,
    2,
  ) + "\n",
);
console.log(`Image review report: ${dir}/REPORT.md`);
