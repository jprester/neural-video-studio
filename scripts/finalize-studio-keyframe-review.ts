import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { hash } from "./lib/media";
import { verifyStudioImagePlan } from "../src/experiments/studioImagePlan.server";
const mode = process.argv[2];
if (!["local", "fal"].includes(mode || "") || !process.argv[3])
  throw new Error(
    "Use local|fal DIRECTORY; recorded judgments apply only to these exact images",
  );
const dir = path.resolve(process.argv[3]);
const expected =
  mode === "local"
    ? {
        "identity-strong":
          "d2c37754a9731fa5c43c4a7d08522524eec26b259ba5cef6e14ba45101498c30",
        "identity-flexible":
          "b08a4fd71833523aa58058f65381187a52ebb0f0f3d3d26936d90d1db9f9b5b6",
        "composition-guided":
          "aa64ce738ffa2f75d237ec19f01f761d971f0111f021fe9f68315a4435ff34f2",
      }
    : {
        "studio-61124":
          "bcfc3b75152e2a5a3aa9e341fdaaa848f36be36f521b0baaddd60c368821f953",
        "studio-61125":
          "42552c3de06fc19825a9e7a9ee6a229d99810f21207f8da575c71ad81a177d9d",
      };
if (
  mode === "fal" &&
  (await verifyStudioImagePlan(dir)).sha256 !==
    "500cb0b89882af18949d8b12e6a3d498b087c465fef58f56a6ad42efb1cefcfa"
)
  throw new Error("Wrong image experiment");
for (const [id, digest] of Object.entries(expected))
  if ((await hash(path.join(dir, id, "candidate.png"))) !== digest)
    throw new Error("These observations do not apply to changed images");
const file = path.join(dir, "visual-review.json"),
  review = JSON.parse(await readFile(file, "utf8"));
if (mode === "local") {
  Object.assign(review["identity-strong"], {
    identity: "provisional-pass",
    outfit: "provisional-pass",
    studioLayout: "fail",
    fullBodyFraming: "fail",
    poseAndScale: "fail",
    lighting: "unvalidated",
    photorealism: "provisional-pass",
    observations: [
      "Photographic instructor and burgundy outfit are largely retained, with minor face/detail changes",
      "Requested windowed studio is absent; neutral background and padded side panels remain",
      "Performer remains near identity-image scale and center rather than composition-proxy scale/position",
      "All essential landmarks are confident, but this does not validate room conditioning",
    ],
  });
  Object.assign(review["identity-flexible"], {
    identity: "uncertain",
    outfit: "provisional-pass",
    studioLayout: "fail",
    fullBodyFraming: "fail",
    poseAndScale: "fail",
    lighting: "unvalidated",
    photorealism: "provisional-pass",
    observations: [
      "Some wood floor appears, but the specified windows and complete room layout do not",
      "Face/bangs change more; identity fidelity is uncertain and cannot be inferred from pose confidence",
      "Neutral padded sides and enlarged centered performer remain",
      "Both layout and pose registration fail despite confident pose detection",
    ],
  });
  Object.assign(review["composition-guided"], {
    identity: "fail",
    outfit: "fail",
    studioLayout: "unvalidated",
    fullBodyFraming: "provisional-pass",
    poseAndScale: "provisional-pass",
    lighting: "provisional-pass",
    photorealism: "fail",
    observations: [
      "Room layout and performer location are close to the CGI blueprint in visual inspection; manual anchor matching remains unvalidated",
      "Performer remains stylized/CGI with a different face and black/red covered bodysuit, dark sleeves/leggings and dark shoes",
      "Approved instructor image was not an independent reference in this single-init arm",
      "Low static pose error is not evidence of identity or photographic realism",
    ],
  });
} else {
  for (const id of Object.keys(expected))
    Object.assign(review[id], {
      identity: "provisional-pass",
      outfit: "provisional-pass",
      studioLayout: "unvalidated",
      fullBodyFraming: "fail",
      poseAndScale: "fail",
      lighting: "provisional-pass",
      photorealism: "provisional-pass",
      provisionalScores: { identity: 4, photorealism: 4, outfit: 5 },
      observations: [
        "Photorealistic burgundy instructor, hairstyle and white shoes are recognizable against the approved source; human identity/image approval remains pending",
        "Windowed studio and wood flooring are substantially more convincing than the local Z-Image results",
        "The model largely copied the identity reference body scale/center: approximately 95% visible body height rather than the sealed 80–85% target",
        "Pose detector measures about 75–77 canonical pixels left and 30–31 pixels above the projected target pelvis, exceeding both ±3% axis limits",
        "All 12 essential pose landmarks are confident and no landmark is outside the image; confidence/low normalized pose error does not imply registration acceptance",
        "Window-frame placement looks close, but six-point room annotation has not been validated; baseboard/material and shadow changes are visible",
        "Native output is 1376×768; raw bytes were preserved and no geometry repair, crop or rescale was applied",
        "Reject as a strictly registered video input; preserve as a promising appearance/environment-conditioning result",
      ],
      annotations: {
        bodyHeightEstimate: {
          topY: 13,
          bottomY: 744,
          height: 768,
          fraction: (744 - 13) / 768,
          method:
            "Approximate assistant RGB silhouette estimate, ±4 pixels at each boundary; enough to distinguish roughly 95% from 80–85%, not a segmentation mask",
        },
        roomAnchors: [],
        roomAnchorStatus:
          "Unvalidated; no automatic pass from target marker overlays",
      },
      humanApproved: false,
      paidSubmissionEligible: false,
    });
  review["studio-61124"].observations.push(
    "Darker wood grain, teal baseboard and more textured wall; coherent strong rightward contact shadow",
  );
  review["studio-61125"].observations.push(
    "Lighter wood floor and brighter window-side illumination; baseboard appearance differs from the proxy",
  );
}
for (const entry of Object.values(review) as Array<Record<string, unknown>>)
  Object.assign(entry, {
    humanApproved: false,
    paidSubmissionEligible: false,
    reviewMethod:
      "Assistant full-resolution RGB comparison with both references and local pose/layout overlays; provisional observations, not automated identity/architecture verification",
  });
await writeFile(file, JSON.stringify(review, null, 2) + "\n");
console.log(
  `Recorded dataset-specific ${mode} visual review; no image or video budget approval created.`,
);
