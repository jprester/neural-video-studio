import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import {
  verifyRepeatabilityPlan,
  repeatIds,
} from "../src/experiments/repeatabilityPlan.server";
if (!process.argv[2])
  throw new Error("Provide repeatability experiment directory");
const dir = path.resolve(process.argv[2]),
  { sha256 } = await verifyRepeatabilityPlan(dir);
if (
  sha256 !== "10b034de35c2f03a06d6bef2c1f41548a69bc90782f38673809b3fc506f30ba2"
)
  throw new Error(
    "These recorded visual observations apply only to this experiment",
  );
const file = path.join(dir, "review/visual-scorecard.json"),
  visual = JSON.parse(await readFile(file, "utf8"));
const observations: Record<string, string[]> = {
  "procedural-original-1": [
    "Previous provisional visual review retained and checked against the new synchronized three-take contact sheet",
    "Full body visible in inspected frames; all 150 frames have no missing, unreliable or off-image pose landmarks",
    "Character/outfit remain consistent; original authored lateral step-touch is visible",
    "Fine hands and inferred foot contact remain limitations",
  ],
  "procedural-repeat-2": [
    "Inspected 20 raw RGB samples at 4 FPS, the synchronized three-take contact sheet and a full-resolution midpoint",
    "Full body visible in inspected frames; all 150 frames have no missing, unreliable or off-image pose landmarks",
    "Burgundy outfit, white shoes, hairstyle and fictional identity remain recognizable; face and fingers soften during movement",
    "Lateral step-touch cadence is retained; measured travel is 122.3499% of reference, above the sealed 120% ceiling",
    "Neutral padded-image background and tonal seams remain stable; they are not the Three.js studio",
    "No extra actor, cut or major anatomical discontinuity in inspected samples; subtle contact/sliding requires playback review",
  ],
  "procedural-repeat-3": [
    "Inspected 20 raw RGB samples at 4 FPS, the synchronized three-take contact sheet and a full-resolution midpoint",
    "Full body visible in inspected frames; all 150 frames have no missing, unreliable or off-image pose landmarks",
    "Character identity, burgundy clothing and white shoes remain consistent; fine hand detail and moving shoes are soft",
    "Lateral step-touch timing is retained; measured travel is 120.0291% of reference, marginally above the sealed ceiling and still a failure",
    "Neutral image-derived background and stationary camera remain stable; no attempt to preserve studio geometry was part of this test",
    "No extra actor, cut or major anatomical discontinuity in inspected samples; foot contact remains an uncertain diagnostic",
  ],
};
for (const id of ["procedural-original-1", ...repeatIds])
  Object.assign(visual[id], {
    scores: {
      photorealism: 4,
      identity: 4,
      anatomy: 4,
      backgroundStability: 5,
      cameraStability: 5,
    },
    usableSeconds: 4.5,
    usableSecondsStatus: "Provisional estimate, not approved edit points",
    majorArtifacts: [],
    observations: observations[id],
    fullBodyVisibleThroughout: true,
    fullBodyVisibilityBasis:
      "Provisional: all-frame bounds/confidence screening plus RGB samples and synchronized contact sheets; not pixel-exact segmentation or human playback acceptance",
    rgbBoundsReviewComplete: true,
    reviewMethod:
      "Assistant sampled RGB/contact-sheet review, all-frame landmark confidence/bounds audit and selected full-resolution frames; provisional, requires user playback acceptance",
    humanPlaybackApproved: false,
  });
await writeFile(file, JSON.stringify(visual, null, 2) + "\n");
console.log(
  "Recorded dataset-specific provisional visual observations. Human playback acceptance remains pending.",
);
