import path from "node:path";
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { localBrowser, assetUrl } from "./lib/localBrowser";
import { hash, ffmpeg, probe } from "./lib/media";
import {
  essential,
  poseIndices,
  type SkeletonFrame,
  type PoseFrame,
} from "../src/evaluation/types";
import { evaluateMotion } from "../src/evaluation/metrics";
import { auditImageBounds } from "../src/experiments/repeatabilityReview.server";
if (!process.argv[2]) throw new Error("Provide local keyframe test directory");
const dir = path.resolve(process.argv[2]),
  relative = path.relative(process.cwd(), dir);
if (
  !relative ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Diagnostics stay outside repository");
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
async function save(file: string, value: unknown) {
  await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}
async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
const plan = await json<{
  inputs: Record<string, string>;
  candidates: Array<{ id: string }>;
}>(
  path.join(
    dir,
    (await exists(path.join(dir, "local-plan.json")))
      ? "local-plan.json"
      : "analysis-manifest.json",
  ),
);
for (const [file, expected] of Object.entries(plan.inputs))
  if ((await hash(path.join(dir, "inputs", file))) !== expected)
    throw new Error("Input snapshot changed");
const truth = (
  await json<{ frames: SkeletonFrame[] }>(
    path.join(dir, "inputs/ground-truth.json"),
  )
).frames;
const composition = await json<{
  anchors: Array<{ image: number[]; visible: boolean; kind: string }>;
}>(path.join(dir, "inputs/composition.json"));
const images = [
  {
    id: "approved-identity",
    file: path.join(dir, "inputs/identity.png"),
    candidate: false,
  },
  {
    id: "composition-proxy",
    file: path.join(dir, "inputs/composition.png"),
    candidate: false,
  },
  ...plan.candidates.map((c) => ({
    id: c.id,
    file: path.join(dir, c.id, "candidate.png"),
    candidate: true,
  })),
];
const out = path.join(dir, "preflight");
await mkdir(out, { recursive: true });
const results: Record<string, unknown> = {};
process.env.ASSET_ROOT = dir;
const session = await localBrowser();
try {
  const page = await session.context.newPage();
  await page.goto(session.url + "pose.html");
  await page.waitForFunction(() => !!window.poseTool);
  for (const image of images) {
    if (!/^[a-z0-9-]+$/.test(image.id)) throw new Error("Invalid image ID");
    if (!(await exists(image.file))) {
      results[image.id] = { status: "missing-or-generation-failed" };
      continue;
    }
    const imageSha256 = await hash(image.file);
    if (image.candidate) {
      const r = await json<{ sha256: string }>(
        path.join(dir, image.id, "result.json"),
      );
      if (r.sha256 !== imageSha256)
        throw new Error("Generated candidate changed");
    }
    // Reset VIDEO tracking between unrelated still images; all are first-frame observations.
    await page.evaluate(
      (model) => window.poseTool!.init(model),
      assetUrl(dir, "inputs/pose_landmarker_full.task"),
    );
    const detected = await page.evaluate(
      ({ png, truth }) => window.poseTool!.detect(png, 0, truth),
      {
        png: `data:image/png;base64,${(await readFile(image.file)).toString("base64")}`,
        truth: truth[0]!,
      },
    );
    const frame: PoseFrame = {
      frame: 0,
      time: 0,
      landmarks: detected.landmarks,
      worldLandmarks: detected.worldLandmarks,
    };
    const evaluation = evaluateMotion(truth, [frame], 1280 / 720);
    const perJoint = Object.fromEntries(
      essential.map((key) => {
        const p = frame.landmarks[poseIndices[key]!];
        return [
          key,
          {
            confidence: p ? Math.min(p.visibility, p.presence) : null,
            present: !!p && Math.min(p.visibility, p.presence) >= 0.5,
          },
        ];
      }),
    );
    const valid = frame.landmarks.filter(
        (p) => Math.min(p.presence, p.visibility) >= 0.5,
      ),
      hips = [frame.landmarks[23], frame.landmarks[24]],
      ref = truth[0]!;
    const pelvis = hips.every(Boolean)
      ? [(hips[0]!.x + hips[1]!.x) / 2, (hips[0]!.y + hips[1]!.y) / 2]
      : null;
    const target = [
      (ref.joints.leftHip!.image[0] + ref.joints.rightHip!.image[0]) / 2,
      (ref.joints.leftHip!.image[1] + ref.joints.rightHip!.image[1]) / 2,
    ];
    const result = {
      status: "static-pose-diagnostic",
      imageSha256,
      media: probe(image.file),
      pose: frame,
      essential: perJoint,
      essentialComplete: essential.every((k) => perJoint[k]!.present),
      imageBounds: auditImageBounds([frame]),
      landmarkVerticalSpan: valid.length
        ? Math.max(...valid.map((p) => p.y)) -
          Math.min(...valid.map((p) => p.y))
        : null,
      pelvis,
      targetPelvis: target,
      pelvisOffsetPixels: pelvis
        ? [(pelvis[0]! - target[0]!) * 1280, (pelvis[1]! - target[1]!) * 720]
        : null,
      spatialOnly: {
        adjustedJointError:
          evaluation.normalizedJointPositionError
            .proportionAdjustedWeightedMean,
        rawJointError:
          evaluation.normalizedJointPositionError.torsoNormalizedWeightedMean,
        angleDegrees: evaluation.jointAngleDeviation2DDegrees.mean,
      },
      caveat:
        "One still image, not a motion/duration/identity/scene-geometry test. Landmark span is not mesh/body height including hair and shoes. Face identity and room layout require separate RGB review.",
    };
    results[image.id] = result;
    const overlayFile = path.join(out, image.id + "-pose.png");
    await writeFile(
      overlayFile,
      Buffer.from(detected.overlay.split(",")[1]!, "base64"),
    );
    const anchorOverlay = await page.evaluate((anchors) => {
      const canvas = document.getElementById("pose") as HTMLCanvasElement,
        ctx = canvas.getContext("2d")!;
      ctx.font = "12px sans-serif";
      anchors
        .filter((a) => a.visible)
        .forEach((a, i) => {
          const x = a.image[0]! * canvas.width,
            y = a.image[1]! * canvas.height;
          ctx.strokeStyle = "#ff51df";
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 5, y - 5, 10, 10);
          ctx.fillStyle = "#ff51df";
          ctx.fillText(String(i + 1), x + 7, y - 7);
        });
      return canvas.toDataURL("image/png");
    }, composition.anchors);
    await writeFile(
      path.join(out, image.id + "-composition-guide.png"),
      Buffer.from(anchorOverlay.split(",")[1]!, "base64"),
    );
    await save(path.join(out, image.id + ".json"), result);
    console.log(
      `${image.id}: essential ${Object.values(perJoint).filter((p) => p.present).length}/12; pose error ${result.spatialOnly.adjustedJointError?.toFixed(4) ?? "unknown"}`,
    );
  }
} finally {
  await session.close();
}
await save(path.join(out, "summary.json"), {
  scope:
    "Static image preflight only; no automatic identity or environment acceptance",
  modelSha256: plan.inputs["pose_landmarker_full.task"],
  results,
  codeHashes: Object.fromEntries(
    await Promise.all(
      [
        "scripts/check-studio-keyframes.ts",
        "src/evaluation/posePage.ts",
        "src/evaluation/metrics.ts",
      ].map(async (f) => [f, await hash(f)]),
    ),
  ),
});
const scorecardFile = path.join(dir, "visual-review.json");
if (!(await exists(scorecardFile)))
  await save(
    scorecardFile,
    Object.fromEntries(
      plan.candidates.map((c) => [
        c.id,
        {
          identity: "unreviewed",
          outfit: "unreviewed",
          studioLayout: "unreviewed",
          fullBodyFraming: "unreviewed",
          poseAndScale: "unreviewed",
          lighting: "unreviewed",
          observations: [],
          humanApproved: false,
          paidSubmissionEligible: false,
        },
      ]),
    ),
  );
const available = images.filter(
  (i) =>
    i.id in results &&
    !(results[i.id] as { status: string }).status.startsWith("missing"),
);
const sheet = path.join(out, "inputs-and-candidates.png");
if (!(await exists(sheet)))
  ffmpeg([
    ...available.flatMap((i) => ["-i", i.file]),
    "-filter_complex",
    available
      .map((_, i) => `[${i}:v]scale=384:216[p${i}]`)
      .concat(
        available.map((_, i) => `[p${i}]`).join("") +
          `hstack=inputs=${available.length}[out]`,
      )
      .join(";"),
    "-map",
    "[out]",
    "-frames:v",
    "1",
    sheet,
  ]);
console.log(
  `Static diagnostics: ${out}. Magenta markers are target anchor hints, not detected scene matches. Review RGB separately.`,
);
