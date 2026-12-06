import path from "node:path";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { verifyCorrection } from "../src/experiments/studioCorrection.server";
import { hash } from "./lib/media";
if (!process.argv[2])
  throw new Error("Provide correction experiment directory");
const dir = path.resolve(process.argv[2]),
  { plan, sha256 } = await verifyCorrection(dir);
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
const id = plan.request.id,
  result = await json<{
    sha256: string;
    requestId: string;
    media: { width: number; height: number };
  }>(path.join(dir, id, "result.json"));
if (
  result.sha256 !==
    "fee18b1c84b811111a78ad77b4234eeb37156aacef7cd7943d878c6fd3b84c53" ||
  sha256 !== "49a2ca6a78a101059c09cc7e1bd4d7f9bf7f95283d3934b8c906c765ff2698da"
)
  throw new Error(
    "Recorded RGB observations apply only to this exact experiment/image",
  );
if (
  (await hash(path.join(dir, id, "raw.png"))) !== result.sha256 ||
  (await hash(path.join(dir, id, "candidate.png"))) !== result.sha256
)
  throw new Error("Raw or candidate image changed");
const preflight = await json<{
  essentialComplete: boolean;
  pelvisOffsetPixels: number[];
  pelvis: number[];
  targetPelvis: number[];
  landmarkVerticalSpan: number;
  spatialOnly: {
    adjustedJointError: number;
    rawJointError: number;
    angleDegrees: number;
  };
  imageBounds: { flaggedFrames: unknown[] };
}>(path.join(dir, "preflight", id + ".json"));
const criteria = plan.criteria.composition,
  offsetFractions = preflight.pelvisOffsetPixels.map(
    (v, i) => v / (i === 0 ? 1280 : 720),
  ),
  bodyBounds = {
    topY: 89,
    bottomY: 679,
    imageHeight: 768,
    method:
      "Assistant full-resolution RGB silhouette estimate, approximately ±4 pixels per boundary; not a segmentation mask",
  },
  bodyFraction =
    (bodyBounds.bottomY - bodyBounds.topY) / bodyBounds.imageHeight;
const checks = {
  essentialLandmarks: preflight.essentialComplete,
  landmarksWithinImage: preflight.imageBounds.flaggedFrames.length === 0,
  pelvisX:
    Math.abs(offsetFractions[0]!) <= criteria.maxPelvisOffsetFractionEachAxis,
  pelvisY:
    Math.abs(offsetFractions[1]!) <= criteria.maxPelvisOffsetFractionEachAxis,
  bodyHeight:
    bodyFraction >= criteria.bodyHeightFraction[0] &&
    bodyFraction <= criteria.bodyHeightFraction[1],
};
const visual = {
  scope:
    "Dataset-specific provisional assistant RGB review, not automatic scoring or human approval",
  identityScore: 4,
  photorealismScore: 4,
  outfitScore: 5,
  annotationRemnantsVisible: false,
  roomAnchors: [],
  roomAnchorValidation:
    "Unvalidated; pose/registration already fails, no environment pass inferred from reference markers",
  humanApproved: false,
  eligibleVideoInput: false,
  observations: [
    "Photographic instructor, burgundy outfit, ponytail/bangs and white shoes remain recognizable; fine face/hand detail is softer at the smaller scale",
    "Room appearance is largely retained, with a coherent rightward floor shadow and no obvious guide text, box or crosshair remnants",
    "Performer has moved to x≈0.669 instead of x≈0.559; hip registration overshoots to the right",
    "Visible body height is roughly 77%, below the sealed 80–85% range. Vertical pelvis registration improves and passes, while horizontal registration fails",
    "All essential landmarks are confident and in-frame; adjusted pose error remains small despite incorrect global registration",
    "This is one repair attempt changing several inputs/prompt controls together; it does not isolate a causal effect of the face crop or annotation",
  ],
};
const events = await Promise.all(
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
const posts = events.filter(
    (e) => e.scope === "submit" && e.request.method === "POST",
  ),
  billable = events
    .filter(
      (e) => e.scope === "result" && e.response.headers["x-fal-billable-units"],
    )
    .map((e) => ({
      file: e.file,
      units: Number(e.response.headers["x-fal-billable-units"]),
    })),
  units = [...new Set(billable.map((e) => e.units))];
const billing = {
  generationPosts: posts.length,
  automaticRetries: 0,
  endpointFallbacks: 0,
  estimatedUsd: 0.08,
  maximumApprovedUsd: 0.1,
  billableEvidence: billable,
  inferredCostUsd:
    units.length === 1 && Number.isFinite(units[0])
      ? Math.round(units[0]! * 0.08 * 100) / 100
      : null,
  actualInvoiceUsd: null,
};
if (posts.length !== 1)
  throw new Error(
    "Unexpected chargeable POST count; reconcile before reporting",
  );
const summary = {
  planSha256: sha256,
  requestId: result.requestId,
  rawSha256: result.sha256,
  media: result.media,
  outcome: "no-go: horizontal registration and performer-height criteria fail",
  checks,
  preflight,
  bodyBounds,
  bodyHeightFraction: bodyFraction,
  offsetFractions,
  visual,
  billing,
  priorResultsUnchanged: true,
  additionalGenerationAuthorized: false,
  reportingCodeSha256: await hash("scripts/report-studio-correction.ts"),
};
await writeFile(
  path.join(dir, "correction-review.json"),
  JSON.stringify(summary, null, 2) + "\n",
);
await writeFile(
  path.join(dir, "visual-review.json"),
  JSON.stringify({ [id]: visual }, null, 2) + "\n",
);
const md = `# Studio composition correction — no-go\n\n**The single approved repair fails the unchanged horizontal-placement and body-height gates.** It made the performer smaller and preserved a convincing studio, but shifted her too far right. No retry or video generation followed.\n\n[Raw correction image](${id}/raw.png) · [Pose/layout diagnostic](preflight/${id}-composition-guide.png) · [Machine-readable review](correction-review.json) · [Sealed plan](PLAN.md).\n\n## Inputs and protocol\n\nNano Banana 2 image editing, seed 61126, 1K/nominal 16:9 PNG, minimal thinking, no web/image search. Three references: annotated structural target, previous studio seed 61124, and an unretouched 150×170 face-only crop of the approved instructor (x565,y0). The complete full-body identity image stayed local. Explicit instructions prioritized target pelvis (0.559154,0.493713) and 80–85% visible body height. Target labels/crosshair/box were not supposed to appear in output.\n\nPlan SHA-256: ${sha256}. Request: ${result.requestId}. Inputs, model configuration and old acceptance criteria remain sealed.\n\n## Measured result\n\n| Metric | Previous studio 61124 | Correction 61126 | Sealed limit / interpretation |\n| --- | --- | --- | --- |\n| Pelvis x offset, canonical pixels | -76.53 | ${preflight.pelvisOffsetPixels[0]!.toFixed(2)} | ±38.4; correction fails and overshoots right |\n| Pelvis y offset, canonical pixels | -30.32 | ${preflight.pelvisOffsetPixels[1]!.toFixed(2)} | ±21.6; correction passes |\n| RGB visible body height estimate | ~95% | ${(bodyFraction * 100).toFixed(1)}% | 80–85%; correction fails below range |\n| Confident essential joints | 12/12 | 12/12 | Static detection only |\n| Adjusted static joint error, torso lengths | 0.0524 | ${preflight.spatialOnly.adjustedJointError.toFixed(4)} | Diagnostic; not global registration or identity |\n| Mean static angle deviation | 3.44° | ${preflight.spatialOnly.angleDegrees.toFixed(2)}° | Diagnostic, not motion-transfer accuracy |\n\nDetected pelvis = (${preflight.pelvis.map((n) => n.toFixed(6)).join(", ")}); target = (${preflight.targetPelvis.map((n) => n.toFixed(6)).join(", ")}). Horizontal error is ${(Math.abs(offsetFractions[0]!) * 100).toFixed(2)}% of frame width. Landmarks are in-frame. RGB body bounds were estimated from native rows 89–679/768 with about ±4 pixel uncertainty at each edge; even that uncertainty leaves the silhouette below 80%. Do not substitute landmark span (${(preflight.landmarkVerticalSpan * 100).toFixed(1)}%) or the proxy's projected 3D bounding envelope for visible body height.\n\n## Separate visual review\n\nProvisional identity and photorealism 4/5, outfit 5/5; human approval remains pending. These judgments apply only to this raw hash.\n\n${visual.observations.map((s) => "- " + s).join("\n")}\n\nRoom-anchor matching is unvalidated and not counted as a pass. Because an essential registration gate already fails, no claim of an acceptable video input or complete scene reconstruction follows.\n\n## Cost and preservation\n\nOne chargeable POST, zero retries/fallbacks. One result billable unit implies **$0.08**, against the approved **$0.10** cap; invoice not independently reconciled. Native 1376×768 PNG is unchanged (slightly wider than exact 16:9 due to output sizing); canonical coordinates express normalized x/y on a 1280×720 canvas. No resize/crop/composition repair was applied to the generated result.\n\nRaw SHA-256: \`${result.sha256}\`. Full queue/status/result responses, available HTTP metadata, input bindings and exact request JSON are preserved in jobs/. Original photos, paid outputs, calibration and the strict 1/3 motion-repeatability result are unchanged.\n\n## Next decision\n\nDo not continue an automatic prompt-only placement loop or advance this failed image to video. A more useful next offline investigation is deterministic keyframe layout construction: a clean room plate plus a single instructor matte placed by an explicit transform, with identity, edge quality, anatomy and contact-shadow checks. This is a proposed single-frame input technique, not implemented compositing infrastructure or permission to expand the app. Discover local masking/clean-plate capabilities first; new downloads, paid inpainting or another generation need separate approval. This one image does not prove all editing models fail at registration.\n\nReproduce static diagnostics/report (no provider calls):\n\n\`\`\`sh\nnode --import tsx scripts/check-studio-keyframes.ts ${dir}\nnode --import tsx scripts/report-studio-correction.ts ${dir}\n\`\`\`\n`;
await writeFile(path.join(dir, "REPORT.md"), md);
const files = [
  `${id}/raw.png`,
  `${id}/candidate.png`,
  "preflight/summary.json",
  "correction-review.json",
  "visual-review.json",
  "REPORT.md",
];
await writeFile(
  path.join(dir, "review-artifacts.json"),
  JSON.stringify(
    {
      planSha256: sha256,
      sha256: Object.fromEntries(
        await Promise.all(
          files.map(async (f) => [f, await hash(path.join(dir, f))]),
        ),
      ),
      createdAt: new Date().toISOString(),
    },
    null,
    2,
  ) + "\n",
);
console.log(
  `Correction reviewed: no-go; implied $${billing.inferredCostUsd}; ${dir}/REPORT.md`,
);
