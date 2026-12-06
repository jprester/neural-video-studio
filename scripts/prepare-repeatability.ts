import path from "node:path";
import { copyFile, mkdir, writeFile, readFile, chmod } from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  digest,
  controlledAssetPath,
  verifyControlledPlan,
  type FrozenAsset,
} from "../src/experiments/controlledPlan.server";
import {
  parentPlanSha256,
  repeatIds,
  repeatabilityCriteria,
  verifyRepeatabilityPlan,
  type RepeatabilityPlan,
} from "../src/experiments/repeatabilityPlan.server";
import { probe } from "./lib/media";

const command = process.argv[2];
if (command === "verify") {
  if (!process.argv[3])
    throw new Error("Provide repeatability experiment directory");
  const { sha256 } = await verifyRepeatabilityPlan(
    path.resolve(process.argv[3]),
  );
  console.log(
    `Verified repeatability plan, parent snapshots and pinned code: ${sha256}`,
  );
} else if (command === "prepare") {
  const parentDir = path.resolve(
      "../../videos/neural-video-studio/controlled-motion-2026-12-06T16-12-07-865Z-2d757db3",
    ),
    parent = await verifyControlledPlan(parentDir);
  if (parent.sha256 !== parentPlanSha256)
    throw new Error("Unexpected parent experiment");
  const originalTest = parent.plan.tests.find(
    (t) => t.id === "procedural-step-touch",
  )!;
  const createdAt = new Date().toISOString();
  // This is a fixed browser-verified quote, not an offline assertion of live pricing.
  const checkedAt = "2026-12-06T16:52:37Z";
  if (
    Date.now() - Date.parse(checkedAt) > 24 * 3600000 ||
    Date.now() < Date.parse(checkedAt)
  )
    throw new Error("Recheck pricing before preparing a refreshed plan");
  const base = path.resolve(
      process.argv[3] ||
        process.env.OUTPUT_ROOT ||
        "../../videos/neural-video-studio",
    ),
    relative = path.relative(process.cwd(), base);
  if (
    !relative ||
    (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  )
    throw new Error("Media must remain outside repository");
  const id = `procedural-repeatability-${createdAt.replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
    dir = path.join(base, id);
  await mkdir(path.join(dir, "inputs"), { recursive: true });
  const assets: Record<string, FrozenAsset> = {};
  async function snapshot(
    key: string,
    source: string,
    name: string,
    role: string,
    upload = false,
  ) {
    const file = `inputs/${name}`,
      destination = path.join(dir, file);
    await copyFile(source, destination, constants.COPYFILE_EXCL);
    const bytes = await readFile(destination);
    assets[key] = {
      file,
      source,
      sha256: digest(bytes),
      bytes: bytes.length,
      role,
      upload,
    };
    await chmod(destination, 0o444);
  }
  for (const [key, parentKey] of Object.entries({
    identity: "identity",
    "procedural-video": "procedural-step-touch-video",
    "procedural-truth": "procedural-step-touch-truth",
    "procedural-preflight": "procedural-step-touch-preflight",
    "procedural-rig": "procedural-step-touch-rig",
    "pose-model": "pose-model",
  })) {
    const asset = parent.plan.assets[parentKey]!;
    await snapshot(
      key,
      controlledAssetPath(parentDir, asset),
      path.basename(asset.file),
      asset.role,
      ["identity", "procedural-video"].includes(key),
    );
  }
  await snapshot(
    "parent-plan",
    path.join(parentDir, "plan.json"),
    "parent-plan.json",
    "Original immutable experiment plan; local provenance only",
  );
  await snapshot(
    "parent-seal",
    path.join(parentDir, "plan.sha256"),
    "parent-plan.sha256",
    "Original plan seal; never reuse original approval",
  );
  const index = JSON.parse(
    await readFile(path.join(parentDir, "analysis-index.json"), "utf8"),
  );
  const analysis = index["procedural-step-touch"];
  if (
    analysis.planSha256 !== parent.sha256 ||
    analysis.status !== "complete" ||
    analysis.videoSha256 !==
      "590c199a5c716df2f3e736a4fc0b606eb9c980824638cadc2bf96430aa1d4100"
  )
    throw new Error("Original analysis provenance mismatch");
  for (const [key, file, name] of [
    [
      "original-output",
      "takes/procedural-step-touch/raw.mp4",
      "original-take-1.mp4",
    ],
    [
      "original-metadata",
      "takes/procedural-step-touch/metadata.json",
      "original-take-1-metadata.json",
    ],
    [
      "original-job",
      "jobs/procedural-step-touch.json",
      "original-take-1-job.json",
    ],
    [
      "original-landmarks",
      `${analysis.folder}/landmarks.json`,
      "original-take-1-landmarks.json",
    ],
    [
      "original-metrics",
      `${analysis.folder}/metrics.json`,
      "original-take-1-metrics.json",
    ],
    [
      "original-visual",
      "review/visual-scorecard.json",
      "original-visual-scorecard.json",
    ],
    ["original-report", "review/REPORT.md", "original-report.md"],
  ])
    await snapshot(
      key!,
      path.join(parentDir, file!),
      name!,
      "Preserved original result; included in three-take review, never uploaded",
    );
  const media = probe(controlledAssetPath(dir, assets["procedural-video"]!));
  if (
    media.durationSeconds !== 5 ||
    media.frames !== 150 ||
    media.fps !== "30/1" ||
    media.width !== 1280 ||
    media.height !== 720 ||
    media.codec !== "h264" ||
    media.pixelFormat !== "yuv420p"
  )
    throw new Error("Original reference media changed");
  const pipelineFiles = { ...parent.plan.pipelineFiles };
  for (const file of [
    "src/experiments/repeatabilityPlan.server.ts",
    "scripts/prepare-repeatability.ts",
    "scripts/run-controlled-motion.ts",
  ])
    pipelineFiles[file] = digest(await readFile(file));
  const plan: RepeatabilityPlan = {
    schemaVersion: 2,
    kind: "procedural-repeatability",
    parentPlanSha256,
    experimentId: id,
    createdAt,
    status: "awaiting-budget-approval",
    endpoint: parent.plan.endpoint,
    assets,
    pipelineFiles,
    tests: repeatIds.map((id) => ({
      ...originalTest,
      id,
      imageAsset: "identity",
      videoAsset: "procedural-video",
      truthAsset: "procedural-truth",
      preflightAsset: "procedural-preflight",
      rigAsset: "procedural-rig",
    })),
    pricing: { ...parent.plan.pricing, checkedAt },
    constraints: { ...parent.plan.constraints, generationsPerReference: 2 },
    evaluation: repeatabilityCriteria,
    conditions: {
      question:
        "Do two additional identical procedural motion-control requests achieve comparable accuracy?",
      fixed:
        "Exact prior image/video bytes, prompt, endpoint, video orientation, audio off, safety on. Same stationary camera and 126 BPM original eight-beat step-touch. No new render or image generation.",
      original:
        "Take 1 is the preserved successful procedural result, selected before this follow-up. Include it with new takes 2 and 3; do not claim an unbiased random sample.",
      provider:
        "No seed or immutable model-weight revision is exposed. Request IDs and dates are preserved; provider-side changes cannot be excluded. Different signed upload URLs may refer to identical pinned bytes.",
      framing:
        "No headroom adjustment, reframe, padding change, new background, prompt change or camera change in this batch. Inspect image bounds for all takes, including original.",
      evaluation:
        "Use original detector/evaluator hashes and original corresponding ground truth. Existing original numeric results stay sealed; add the same image-bound diagnostic to all three. No time shifting of primary comparisons.",
      billing:
        "Two new jobs only. $0.35 estimate and $0.50 reservation per take; $0.70 estimate, $1 maximum. Original cost excluded from new budget. New explicit budget approval required; old approval exhausted.",
      environment:
        "Environment control, local target-image work and any subsequent paid studio test are separate; decide after this batch review. No automatic progression.",
      failures:
        "Report provider failures, missing outputs and uncertainty explicitly; do not replace failed takes or retry uncertain POSTs. Stop and reconcile an uncertain submission.",
    },
    artifacts: [
      "Raw takes and complete available provider/HTTP metadata, exact wire inputs and upload bindings",
      "All-frame landmarks/confidence and original-ground-truth motion metrics for each new take",
      "Per-take image-bound flags and RGB review including original",
      "Synchronized reference/take1/take2/take3 comparison, per-take skeleton overlays and contact sheets",
      "Per-take metrics plus three-take ranges/medians and numeric/visual/combined pass counts",
      "Separate human visual scorecard and Markdown report; no best-of selection or automatic expansion",
    ],
  };
  const bytes = JSON.stringify(plan, null, 2) + "\n",
    sha256 = digest(bytes);
  const markdown = `# Procedural motion-transfer repeatability\n\n**Awaiting new budget approval. No uploads or generation.**\n\nPlan SHA-256: \`${sha256}\`\n\n## Scope and spending\n\nTwo additional five-second requests using exactly the successful procedural inputs and settings. Include the preserved original take in the report: three takes total, no best-of selection. No native rerun, environment change, camera movement, model switch or additional actors.\n\n| New request | Input duration | Generations | Estimate | Maximum reservation |\n| --- | --- | --- | --- | --- |\n| procedural-repeat-2 | 5 seconds | 1 | $0.35 | $0.50 |\n| procedural-repeat-3 | 5 seconds | 1 | $0.35 | $0.50 |\n\n**Estimated total $0.70 USD; proposed maximum $1.00 USD; zero automatic retries or endpoint fallbacks.** Original generation cost is excluded. Pricing checked ${checkedAt}: [published $0.07 per output second](${plan.pricing.source}), valid for submission within 24 hours. If expired, recheck and obtain approval of a refreshed plan. Actual invoice charges remain unknown until reconciled; uncertain submission is never replayed.\n\n## Exact inputs\n\n- Image: inputs/identity.png; SHA-256 \`${assets.identity!.sha256}\`.\n- Motion: inputs/procedural-step-touch.mp4; SHA-256 \`${assets["procedural-video"]!.sha256}\`.\n- Endpoint: \`${plan.endpoint}\`.\n- Five-second 1280×720 30 FPS reference, 150 frames, H.264/yuv420p; camera and choreography unchanged. Output metadata is measured, not requested through unsupported controls.\n- Original result, metadata, landmarks and metrics are read-only snapshots, alongside matching ground truth, camera/rig, preflight and local pose model. Exact bytes and hashes are listed in plan.json. Only the image and motion MP4 are allowed uploads, shared by both requests.\n\n\`\`\`json\n${JSON.stringify(originalTest.configuration, null, 2)}\n\`\`\`\n\nNo seed, new prompt, model tier, duration, FPS or resolution parameters are added. Hosted input URLs are recorded after approval and bound to the exact snapshot hashes. Provider weights and stochastic independence are not guaranteed.\n\n## Preregistered evaluation\n\nUse the unchanged original evaluator and local detector across every frame with actual timestamps. Keep original numeric results intact; compare each new take with the exact same ground truth. Primary comparisons are unshifted.\n\nEach take must satisfy: detection ≥98%; complete essential landmarks ≥95% at confidence 0.5; proportion-adjusted mean joint error ≤0.10 torso lengths; mean 2D angle error ≤15°; absolute onset delay ≤0.20 seconds; interpretable absolute phase lag ≤0.15 seconds; lateral correlation ≥0.85, travel ratio 0.8–1.2 and RMSE ≤0.15 torso lengths. Report raw error, distributions, confidence, foot contact/sliding and cyclic-lag ambiguity separately. Contact inference remains diagnostic.\n\nSeparate visual acceptance requires realism, identity, anatomy, background and camera scores each ≥4/5, ≥4 usable seconds, no major artifacts and human playback review. Entire body must remain visible throughout. Flag all 33 off-image/missing predicted landmarks, separately summarize head/wrists/hands/ankles/feet, inspect RGB at flagged timestamps and apply this equally to all three takes. Detector confidence alone cannot establish visibility.\n\nReport every scheduled take, including provider failures, with per-take values, range, median and numeric/visual/combined pass counts out of three. Missing required evidence is inconclusive; any confirmed failure means inconsistent in this batch. All three passing gives an initial consistency signal, **not an estimate of general reliability**: the original was selected as successful and this sample is small. Human review of the original remains pending too.\n\n## Review artifacts and next decision\n\n${plan.artifacts.map((x) => "- " + x).join("\n")}\n\nOnly after review should a separate stationary-camera studio experiment be planned. This budget does not authorize that experiment or M3.\n\nVerify with:\n\n\`\`\`sh\nnode --import tsx scripts/prepare-repeatability.ts verify ${dir}\n\`\`\`\n\nAfter explicit budget approval bound to this exact plan hash, the existing controlled runner supports this repeatability schema and persistently reserves both jobs before uploads. Collection never generates; an existing jobs directory blocks resubmission. Never use the original experiment directory to create these repeats.\n`;
  for (const [file, content] of [
    ["plan.json", bytes],
    ["plan.sha256", sha256 + "  plan.json\n"],
    ["PLAN.md", markdown],
  ])
    await writeFile(path.join(dir, file!), content!, {
      flag: "wx",
      mode: 0o444,
    });
  await verifyRepeatabilityPlan(dir);
  console.log(
    `Prepared (offline, no key read/upload/generation):\n${dir}\nSHA-256 ${sha256}\n2 additional takes; estimate $0.70; proposed cap $1.00; zero retries.`,
  );
} else
  throw new Error("Use prepare [external output base] or verify DIRECTORY");
