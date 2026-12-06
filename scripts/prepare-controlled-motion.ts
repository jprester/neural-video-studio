import path from "node:path";
import { mkdir, readFile, writeFile, copyFile, chmod } from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  controlledEndpoint,
  controlledIds,
  controlledPrompt,
  controlledCriteria,
  digest,
  verifyControlledPlan,
  type ControlledPlan,
  type FrozenAsset,
} from "../src/experiments/controlledPlan.server";
import { probe } from "./lib/media";
const command = process.argv[2] || "prepare";
if (command === "verify") {
  if (!process.argv[3]) throw new Error("Provide experiment directory");
  const result = await verifyControlledPlan(path.resolve(process.argv[3]));
  console.log(
    `Verified immutable plan, all pinned inputs and evaluation pipeline: ${result.sha256}`,
  );
} else if (command === "prepare") {
  const base = path.resolve(
    process.argv[3] ||
      process.env.OUTPUT_ROOT ||
      "../../videos/neural-video-studio",
  );
  const rel = path.relative(process.cwd(), base);
  if (!rel || (!rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)))
    throw new Error("Experiment must be outside repository");
  const common = path.resolve(
    "../../videos/neural-video-studio/realistic-2026-12-06T14-32-17-930Z-5e47016b",
  );
  const tight = path.resolve(
    "../../videos/neural-video-studio/realistic-2026-12-06T14-39-16-604Z-9be1d411",
  );
  const previous = path.resolve(
    "../../videos/neural-video-studio/motion-transfer-2026-12-06T13-29-07-585Z-18086700",
  );
  const createdAt = new Date().toISOString();
  // Verified against Fal's published model/pricing pages in this chat. Preparing
  // offline must not pretend to recheck the price on each later invocation.
  const checkedAt = "2026-12-06T14:48:38Z";
  if (Date.now() - Date.parse(checkedAt) > 24 * 60 * 60 * 1000)
    throw new Error(
      "Pricing snapshot expired; recheck Fal and create a fresh price snapshot before planning",
    );
  const id = `controlled-motion-${createdAt.replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
    dir = path.join(base, id);
  const model = path.resolve(
    process.env.ASSET_ROOT || "../../assets",
    "models/mediapipe/pose_landmarker_full.task",
  );
  const sources = [
    {
      id: controlledIds[0],
      root: common,
      mode: "native",
      diagnostics: "pose-2026-12-06T14-33-48-875Z-4cae9b44",
    },
    {
      id: controlledIds[1],
      root: tight,
      mode: "procedural",
      diagnostics: "pose-2026-12-06T14-41-32-586Z-385a5038",
    },
  ];
  for (const source of sources) {
    const shot = path.join(source.root, source.mode),
      media = probe(path.join(shot, "reference.mp4"));
    const manifest = JSON.parse(
      await readFile(path.join(shot, "manifest.json"), "utf8"),
    );
    const preflight = JSON.parse(
      await readFile(
        path.join(shot, source.diagnostics, "metrics.json"),
        "utf8",
      ),
    );
    if (
      media.durationSeconds !== 5 ||
      media.frames !== 150 ||
      media.width !== 1280 ||
      media.height !== 720 ||
      media.fps !== "30/1" ||
      media.codec !== "h264" ||
      media.pixelFormat !== "yuv420p" ||
      digest(await readFile(path.join(shot, "reference.mp4"))) !==
        manifest.referenceSha256 ||
      preflight.role !== "reference" ||
      preflight.status !== "pass" ||
      preflight.coverage.essentialCompleteRate !== 1
    )
      throw new Error(`Reference failed preparation checks: ${source.id}`);
  }
  if (
    digest(await readFile(path.join(previous, "inputs/reference.png"))) !==
    "1800f2d214ea674d77754681ef8e3c55fe297d8553d9815cd229407276d9ecba"
  )
    throw new Error("Approved burgundy reference changed");
  await mkdir(path.join(dir, "inputs"), { recursive: true });
  const assets: Record<string, FrozenAsset> = {};
  async function snapshot(
    key: string,
    source: string,
    file: string,
    role: string,
    upload = false,
  ) {
    const destination = path.join(dir, file);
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
  await snapshot(
    "identity",
    path.join(previous, "inputs/reference.png"),
    "inputs/identity.png",
    "Exact previously approved front-panel crop and 16:9 padding; identical in both tests",
    true,
  );
  await snapshot(
    "identity-original",
    path.join(previous, "inputs/reference-original.png"),
    "inputs/identity-original.png",
    "Original fictional adult reference sheet; review/provenance only",
  );
  await snapshot(
    "baseline",
    path.join(previous, "takes/image-to-video/raw.mp4"),
    "inputs/ordinary-i2v-baseline.mp4",
    "Preserved raw ordinary I2V baseline; no new generation",
  );
  await snapshot(
    "baseline-job",
    path.join(previous, "jobs/image-to-video.json"),
    "inputs/baseline-job.json",
    "Original endpoint, prompt, parameters, request metadata",
  );
  await snapshot(
    "baseline-metadata",
    path.join(previous, "takes/image-to-video/metadata.json"),
    "inputs/baseline-metadata.json",
    "Raw take provenance, dimensions, FPS and SHA-256",
  );
  await snapshot(
    "pose-model",
    model,
    "inputs/pose_landmarker_full.task",
    "Local-only pose model; never uploaded",
  );
  for (const source of sources) {
    const shot = path.join(source.root, source.mode);
    await snapshot(
      `${source.id}-video`,
      path.join(shot, "reference.mp4"),
      `inputs/${source.id}.mp4`,
      "Validated exact five-second motion reference",
      true,
    );
    await snapshot(
      `${source.id}-truth`,
      path.join(shot, "ground-truth.json"),
      `inputs/${source.id}-ground-truth.json`,
      "Matching world/projected skeleton and authored contact states",
    );
    await snapshot(
      `${source.id}-manifest`,
      path.join(shot, "manifest.json"),
      `inputs/${source.id}-export.json`,
      "Export settings, deterministic sample hashes and media verification",
    );
    await snapshot(
      `${source.id}-preflight`,
      path.join(shot, source.diagnostics, "metrics.json"),
      `inputs/${source.id}-preflight.json`,
      "Successful local full-frame pose and skeletal preflight",
    );
    await snapshot(
      `${source.id}-rig`,
      path.join(source.root, "rig.json"),
      `inputs/${source.id}-rig.json`,
      "Exact camera transform/FOV, rig mapping and native clip metadata",
    );
  }
  const pipelineFiles: Record<string, string> = {};
  for (const file of [
    "src/evaluation/metrics.ts",
    "src/evaluation/types.ts",
    "src/evaluation/posePage.ts",
    "scripts/analyze-pose.ts",
    "scripts/lib/localBrowser.ts",
    "scripts/lib/media.ts",
    "src/providers/fal.server.ts",
    "src/experiments/controlledPlan.server.ts",
    "package.json",
    "yarn.lock",
    "vite.config.ts",
  ])
    pipelineFiles[file] = digest(await readFile(file));
  const plan: ControlledPlan = {
    schemaVersion: 1,
    experimentId: id,
    createdAt,
    status: "awaiting-budget-approval",
    endpoint: controlledEndpoint,
    assets,
    pipelineFiles,
    tests: sources.map((source) => ({
      id: source.id,
      imageAsset: "identity",
      videoAsset: `${source.id}-video`,
      truthAsset: `${source.id}-truth`,
      preflightAsset: `${source.id}-preflight`,
      rigAsset: `${source.id}-rig`,
      seconds: 5,
      generations: 1,
      estimatedUsd: 0.35,
      reservedUsd: 0.5,
      configuration: {
        prompt: controlledPrompt,
        character_orientation: "video",
        keep_original_sound: false,
        enable_safety_checker: true,
      },
    })),
    pricing: {
      checkedAt,
      source: `https://fal.ai/models/${controlledEndpoint}`,
      schemaSource: `https://fal.ai/models/${controlledEndpoint}/api`,
      usdPerOutputSecond: 0.07,
      quotedText: "Your request will cost $0.07 per second.",
      estimatedTotalUsd: 0.7,
      proposedMaximumBudgetUsd: 1,
      reservedTotalUsd: 1,
      actualBilledUsd: null,
      priceValidityHours: 24,
    },
    constraints: {
      totalGenerations: 2,
      generationsPerReference: 1,
      automaticRetries: 0,
      endpointFallbacks: 0,
      uploadsBeforeApproval: false,
      previousApprovalReusable: false,
      uncertainSubmission:
        "Reserve and persist before each POST. Never replay a failed/uncertain submission; reconcile using request metadata.",
    },
    evaluation: controlledCriteria,
    conditions: {
      native:
        "Validated Jeniffer Jumping Jacks; native cadence ~1.066667-second loop; common stationary camera, measured occupancy 68.7–80.5%. User explicitly selected this control.",
      procedural:
        "Validated Jeniffer custom eight-beat step-touch at 126 BPM; tighter stationary camera, measured occupancy 82.6–83.7%.",
      shared:
        "Same source character, studio, lighting, target identity image, prompt, model endpoint, orientation, audio settings, 16:9 and five-second motion inputs. No seeds, FPS, resolution, depth or skeleton input controls are exposed by this endpoint schema.",
      differences:
        "Native/procedural differ in choreography, cadence, arm reach and framing. This is a feasibility/positive-control comparison, not a pure one-variable authorship ablation.",
      outputExpectations:
        "Character/background derive from the approved neutral-background identity image; do not score against preservation of the Mixamo studio. Output duration, FPS, resolution and exact motion are measured, not guaranteed.",
      baseline:
        "Historical I2V used Kling 2.6 Pro image-to-video, the same identity image, a different step-touch-specific text prompt, no video/skeleton conditioning, and the earlier mannequin experiment. Its raw output is 1920x1080, 24 FPS, 121 frames, 5.041667 seconds. Re-evaluate against the same tighter procedural truth for a retrospective comparator; not a new matched I2V control.",
      uncertainty:
        "MediaPipe screening does not guarantee Kling acceptance; model seed/underlying weights are not pinned by the provider. One take per reference cannot establish repeatability across random seeds.",
      newSpending:
        "No budget authorization yet. $0.50 reserved per test, $1.00 total cap proposal, $0.70 estimate. Queue does not report actual billing; retain null until verified. No paid third take, fallback or resubmission.",
    },
    artifacts: [
      "Immutable plan.json + plan.sha256 + read-only exact input snapshots",
      "approval.json bound to this plan hash, only after explicit user approval",
      "jobs/{test}: exact upload bindings/wire request, queue/status/result/error metadata, request IDs, untouched raw output hashes",
      "Per-test local pose extraction and full-frame confidence reports with corresponding ground truth",
      "Unshifted synchronized reference/generated/overlay videos and contact sheets; any lag-aligned view clearly secondary",
      "Machine-readable joint errors, angles, onset/phase lag, lateral movement, contact and confidence metrics",
      "Separate realism/identity/anatomy/background/camera scorecards and usable seconds",
      "Procedural generated result vs preserved I2V baseline, with historical-condition differences",
      "Markdown experiment report; feasibility/inconclusive/no-go conclusion, no automatic M3 expansion",
    ],
  };
  const bytes = JSON.stringify(plan, null, 2) + "\n";
  await writeFile(path.join(dir, "plan.json"), bytes, {
    flag: "wx",
    mode: 0o444,
  });
  await writeFile(
    path.join(dir, "plan.sha256"),
    digest(bytes) + "  plan.json\n",
    { flag: "wx", mode: 0o444 },
  );
  await verifyControlledPlan(dir);
  const table = plan.tests
    .map(
      (test) =>
        `| ${test.id} | 5 seconds | 1 | $${test.estimatedUsd.toFixed(2)} | $${test.reservedUsd.toFixed(2)} |`,
    )
    .join("\n");
  const markdown = `# Controlled realistic motion-transfer experiment\n\n**Awaiting new budget approval. No uploads or generation submitted.**\n\nPlan SHA-256: ${digest(bytes)}\n\nEndpoint: ${controlledEndpoint}\n\n| Reference | Input duration | Generations | Estimate | Maximum reservation |\n| --- | --- | --- | --- | --- |\n${table}\n\n**Estimated total $0.70; proposed maximum $1.00 USD; zero automatic retries or endpoint fallbacks.** Price checked ${checkedAt}: [$0.07 per output second](${plan.pricing.source}). The reservation is an application spending guard; actual provider billing remains unknown until reconciled.\n\n## Exact inputs and configuration\n\nEvery input, matching ground truth, camera/rig metadata, local preflight, detector model and historical I2V provenance has a byte count and SHA-256 in plan.json. Both tests bind image_url to the same inputs/identity.png; video_url binds to the corresponding named MP4. URLs do not exist yet: after approval, only these pinned image/video bytes will be uploaded and the exact submitted wire JSON will be preserved. All other model settings are explicit below; no unsupported duration/seed/FPS/resolution controls will be invented.\n\n\`\`\`json\n${JSON.stringify(plan.tests[0]!.configuration, null, 2)}\n\`\`\`\n\n## Evaluation committed before seeing results\n\nDetect every decoded frame using actual timestamps and the pinned local pose model/evaluator. Interpolate each corresponding reference skeleton, confidence-filter at 0.5, normalize framing/proportions, retain lateral travel separately, and do not shift primary comparisons to hide lag.\n\nMotion targets: >=98% person detection, >=95% complete essential landmarks, proportion-adjusted mean joint error <=0.10 torso lengths, mean 2D angle error <=15 degrees, absolute kinematic onset delay <=0.20s and best phase lag <=0.15s where interpretable. For reference lateral amplitude >=0.15 torso lengths (procedural), require correlation >=0.85, amplitude ratio 0.8–1.2 and lateral RMSE <=0.15 torso lengths. Native root lateral motion is too small for a meaningful amplitude-ratio gate. Contact/sliding is reported as an uncertain diagnostic, not a falsely precise physical measurement. Missing required metrics mean inconclusive, never pass.\n\nSeparately score photorealism, identity, anatomy, background and camera stability 0–5, each >=4, >=4 usable seconds and no major artifacts. Human playback review is required. The procedural test must pass to support feasibility of programmatically authored motion; native is the positive control. One sample per condition cannot prove statistical reliability. A successful outcome supports another approved single-actor reproducibility test, not multiple actors or M3.\n\n## Conditions and baseline\n\n${Object.entries(
    plan.conditions,
  )
    .map(([k, v]) => `- **${k}:** ${v}`)
    .join(
      "\n",
    )}\n\n## Integrity and next steps\n\nThe plan, checksum and snapshots are read-only and written once; changing any byte invalidates the plan/approval. Use yarn controlled:plan verify DIRECTORY before submission. A new approval must bind this exact plan SHA-256, two generations, $1 maximum and zero retries. The previous $1 approval is not reusable. Reports and provider metadata are written beside the sealed plan rather than modifying it.\n\n${plan.artifacts.map((a) => "- " + a).join("\n")}\n`;
  await writeFile(path.join(dir, "PLAN.md"), markdown, {
    flag: "wx",
    mode: 0o444,
  });
  console.log(
    `Prepared immutable plan (no network/API calls):\n${dir}\nSHA-256 ${digest(bytes)}\nEstimate $0.70; proposed cap $1.00; 2 generations; 0 retries.`,
  );
} else
  throw new Error(
    "Use prepare [external output base] or verify EXPERIMENT_DIRECTORY",
  );
