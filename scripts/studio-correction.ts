import path from "node:path";
import {
  readFile,
  writeFile,
  mkdir,
  copyFile,
  chmod,
  access,
  rename,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createFalClient } from "@fal-ai/client";
import {
  controlledAssetPath,
  digest,
  type FrozenAsset,
} from "../src/experiments/controlledPlan.server";
import {
  verifyStudioImagePlan,
  studioImageEndpoint,
} from "../src/experiments/studioImagePlan.server";
import {
  correctionImageOrder,
  correctionConfig,
  correctionCriteria,
  verifyCorrection,
  assertCorrectionApproval,
  queueUrl,
  type CorrectionPlan,
  type CorrectionApproval,
} from "../src/experiments/studioCorrection.server";
import { localBrowser } from "./lib/localBrowser";
import { hash, probe, ffmpeg } from "./lib/media";
import type { SkeletonFrame } from "../src/evaluation/types";
const command = process.argv[2];
if (!["prepare", "verify", "submit", "collect"].includes(command || ""))
  throw new Error(
    "Use prepare [external base] or verify|submit|collect DIRECTORY [--env-file PATH]",
  );
const location = path.resolve(
    process.argv[3] || "../../videos/neural-video-studio",
  ),
  relative = path.relative(process.cwd(), location);
if (
  !relative ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Artifacts stay outside repository");
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
async function save(file: string, value: unknown) {
  const temp = file + "." + randomUUID() + ".tmp";
  await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  await rename(temp, file);
}
if (command === "prepare") {
  const parentDir = path.resolve(
      "../../videos/neural-video-studio/fal-studio-keyframes-2026-12-06T17-48-45-909Z-732a56f6",
    ),
    parent = await verifyStudioImagePlan(parentDir),
    checkedAt = "2026-12-06T18:01:36Z";
  if (
    Date.now() - Date.parse(checkedAt) > 24 * 3600000 ||
    Date.now() < Date.parse(checkedAt)
  )
    throw new Error("Recheck correction pricing");
  const createdAt = new Date().toISOString(),
    dir = path.join(
      location,
      `studio-correction-${createdAt.replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
    );
  await mkdir(path.join(dir, "inputs"), { recursive: true });
  const assets: Record<string, FrozenAsset> = {};
  async function snapshot(
    key: string,
    source: string,
    file: string,
    upload = false,
  ) {
    const destination = path.join(dir, file);
    await copyFile(source, destination);
    const b = await readFile(destination);
    assets[key] = {
      file,
      source,
      sha256: digest(b),
      bytes: b.length,
      role: upload
        ? "Exact provider reference"
        : "Local-only provenance/diagnostics",
      upload,
    };
    await chmod(destination, 0o444);
  }
  for (const key of [
    "composition",
    "identity",
    "composition-spec",
    "truth",
    "pose-model",
  ])
    await snapshot(
      key,
      controlledAssetPath(parentDir, parent.plan.assets[key]!),
      parent.plan.assets[key]!.file,
    );
  await snapshot(
    "base-photo",
    path.join(parentDir, "studio-61124/raw.png"),
    "inputs/base-photo.png",
    true,
  );
  const crop = path.join(dir, "identity-face-working.png");
  ffmpeg([
    "-i",
    path.join(dir, "inputs/identity.png"),
    "-vf",
    "crop=150:170:565:0",
    "-frames:v",
    "1",
    crop,
  ]);
  await snapshot("identity-crop", crop, "inputs/identity-face.png", true);
  const truth = (
      await json<{ frames: SkeletonFrame[] }>(
        path.join(dir, "inputs/ground-truth.json"),
      )
    ).frames[0]!,
    pelvis = [
      (truth.joints.leftHip!.image[0] + truth.joints.rightHip!.image[0]) / 2,
      (truth.joints.leftHip!.image[1] + truth.joints.rightHip!.image[1]) / 2,
    ];
  const session = await localBrowser();
  let guide: string;
  try {
    const page = await session.context.newPage();
    await page.goto(session.url + "pose.html");
    guide = await page.evaluate(
      async ({ png, pelvis }) => {
        const img = new Image();
        img.src = png;
        await img.decode();
        const canvas = document.getElementById("pose") as HTMLCanvasElement;
        canvas.width = 1280;
        canvas.height = 720;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffe53b";
        ctx.setLineDash([12, 6]);
        ctx.strokeRect(0.46 * 1280, 0.08 * 720, 0.2 * 1280, 0.83 * 720);
        ctx.setLineDash([]);
        const x = pelvis[0]! * 1280,
          y = pelvis[1]! * 720;
        ctx.strokeStyle = "#ff51df";
        ctx.beginPath();
        ctx.moveTo(x - 25, y);
        ctx.lineTo(x + 25, y);
        ctx.moveTo(x, y - 25);
        ctx.lineTo(x, y + 25);
        ctx.stroke();
        ctx.fillStyle = "#101b22";
        ctx.fillRect(12, 12, 510, 66);
        ctx.fillStyle = "#ffe53b";
        ctx.font = "18px sans-serif";
        ctx.fillText("TARGET: one full performer, 80–85% image height", 22, 37);
        ctx.fillStyle = "#ff89ec";
        ctx.fillText("HIP MIDPOINT: x 55.9154%, y 49.3713%", 22, 64);
        return canvas.toDataURL("image/png");
      },
      {
        png: `data:image/png;base64,${(await readFile(path.join(dir, "inputs/composition.png"))).toString("base64")}`,
        pelvis,
      },
    );
  } finally {
    await session.close();
  }
  const guideFile = path.join(dir, "guide-working.png");
  await writeFile(guideFile, Buffer.from(guide!.split(",")[1]!, "base64"));
  await snapshot("guide", guideFile, "inputs/target-guide.png", true);
  const pipelineFiles = Object.fromEntries(
    await Promise.all(
      [
        "src/experiments/studioCorrection.server.ts",
        "src/experiments/studioImagePlan.server.ts",
        "scripts/studio-correction.ts",
        "scripts/check-studio-keyframes.ts",
        "src/evaluation/posePage.ts",
        "src/evaluation/metrics.ts",
        "src/evaluation/types.ts",
        "scripts/lib/localBrowser.ts",
        "scripts/lib/media.ts",
        "package.json",
        "yarn.lock",
        "vite.config.ts",
      ].map(async (f) => [f, await hash(f)]),
    ),
  );
  const plan: CorrectionPlan = {
    schemaVersion: 1,
    kind: "studio-composition-correction",
    status: "awaiting-budget-approval",
    createdAt,
    parentPlanSha256: parent.sha256,
    endpoint: studioImageEndpoint,
    assets,
    pipelineFiles,
    request: {
      id: "correction-61126",
      imageAssetOrder: [...correctionImageOrder],
      configuration: correctionConfig,
      generations: 1,
    },
    pricing: {
      checkedAt,
      validityHours: 24,
      usdPerImage: 0.08,
      estimatedTotalUsd: 0.08,
      maximumBudgetUsd: 0.1,
      source: `https://fal.ai/models/${studioImageEndpoint}`,
      actualInvoiceUsd: null,
    },
    automaticRetries: 0,
    endpointFallbacks: 0,
    criteria: correctionCriteria,
    crop: { sourceAsset: "identity", x: 565, y: 0, width: 150, height: 170 },
    target: { pelvis, box: [0.46, 0.08, 0.66, 0.91] },
    conditions: [
      "A single bounded repair feasibility test, not a one-variable ablation: input roles, identity crop, annotation and prompt change together.",
      "Image 1 is an annotated copy of the exact structural proxy; Image 2 is previous seed 61124, selected for room/lighting appearance, not an approved registered video input; Image 3 is an unretouched face-only crop of the approved instructor.",
      "Only these three PNGs upload after explicit budget approval. The full-body identity image remains local, avoiding its competing layout as a provider reference.",
      "Quantitative performer/location, body-height, room-anchor and visual limits are retained. The proxy projected 3D bounding-box envelope, its visible silhouette and pose-landmark span differ; do not substitute one for another to imply a pass.",
      "Preserve native output dimensions and raw bytes. Apply static pose diagnostics and separately measured RGB body bounds/room annotations; human image approval required.",
      "No additional image, retries, endpoint fallback, video, architecture expansion or multiple actors. Original keyframe and 1/3 motion results remain unchanged.",
    ],
  };
  const bytes = JSON.stringify(plan, null, 2) + "\n",
    sha256 = digest(bytes);
  const md = `# Studio composition correction\n\n**Awaiting new explicit budget approval; no uploads or generation.**\n\nPlan SHA-256: \`${sha256}\`.\n\nOne Nano Banana 2 image-edit request, seed 61126. **Estimated $0.08; proposed maximum $0.10 USD; zero automatic retries/fallbacks. No video.** [Current published price](${plan.pricing.source}), checked ${checkedAt}, valid for 24 hours. Previous $0.20 approval is exhausted and not reused.\n\n## Exact provider references, in order\n\n1. [Annotated structural target](inputs/target-guide.png), SHA-256 \`${assets.guide!.sha256}\`.\n2. [Previous photographic studio, seed 61124](inputs/base-photo.png), SHA-256 \`${assets["base-photo"]!.sha256}\`.\n3. [Face-only approved identity crop](inputs/identity-face.png), SHA-256 \`${assets["identity-crop"]!.sha256}\`. Crop x=565, y=0, width=150, height=170, no retouch or resampling. Original full-body identity stays local.\n\n## Exact configuration\n\n\`\`\`json\n${JSON.stringify(correctionConfig, null, 2)}\n\`\`\`\n\nProvider image URLs are inserted only after approval and bound to the exact snapshots above. Same 1K/minimal-thinking/no-search settings as the previous image test; no higher-resolution, high-thinking, web-search or image-search surcharges. Raw provider output is retained; no implicit crop/resize or geometry repair.\n\n## Retained acceptance criteria\n\n- Complete performer height **80–85%**, measured from RGB silhouette, not landmark span or projected 3D envelope. Head/hands/both shoes visible.\n- Pelvis target normalized (${pelvis.map((v) => v.toFixed(9)).join(", ")}); deviation ≤3% of width/height independently (±38.4 / ±21.6 canonical pixels). All 12 essential pose landmarks confident ≥0.5. Static pose/angle measurements are diagnostics, not motion/identity acceptance.\n- At least six visible room anchors manually matched; RMS normalized x/y error ≤0.02, maximum ≤0.04; floor-wall junction y=0.70±0.02. No automatic pass from guide markers.\n- Realism/approved identity each ≥4/5 in separate RGB review, specified outfit retained, coherent light/contact/shadow, no major anatomy or annotation remnants. Human image approval before using as a video input.\n- No relaxed historical scores or new motion claims. A failure is preserved without automatic rerun.\n\n## Interpretation\n\n${plan.conditions.map((x) => "- " + x).join("\n")}\n\nLocal-only inputs, source code and model/evaluator hashes are pinned in plan.json. The snapshot, plan and checksum are read-only; any change invalidates approval. No approval file exists until the user explicitly approves this exact plan and $0.10 cap.\n\nVerify:\n\n\`\`\`sh\nnode --import tsx scripts/studio-correction.ts verify ${dir}\n\`\`\`\n`;
  for (const [name, text] of [
    ["plan.json", bytes],
    ["plan.sha256", sha256 + "  plan.json\n"],
    ["PLAN.md", md],
  ])
    await writeFile(path.join(dir, name!), text!, { flag: "wx", mode: 0o444 });
  await verifyCorrection(dir);
  console.log(
    `Prepared correction plan:\n${dir}\nSHA-256 ${sha256}\nOne image; estimate $0.08, proposed cap $0.10; no upload or generation.`,
  );
} else {
  const dir = location,
    { plan, sha256 } = await verifyCorrection(dir);
  if (command === "verify") {
    console.log(`Verified correction plan: ${sha256}`);
    process.exit(0);
  }
  if (process.argv[4]) {
    if (
      process.argv[4] !== "--env-file" ||
      !process.argv[5] ||
      process.argv.length !== 6
    )
      throw new Error("Only --env-file PATH supported");
    process.loadEnvFile(path.resolve(process.argv[5]));
  }
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY required");
  const jobs = path.join(dir, "jobs"),
    jobFile = path.join(jobs, "correction-61126.json");
  function observed(scope: string): typeof fetch {
    return async (input, init) => {
      const url = input instanceof Request ? input.url : String(input),
        method = (
          init?.method || (input instanceof Request ? input.method : "GET")
        ).toUpperCase(),
        response = await fetch(input, { ...init, redirect: "error" }),
        text = await response.clone().text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {}
      await save(
        path.join(
          jobs,
          "http",
          `${Date.now()}-${scope}-${randomUUID().slice(0, 8)}.json`,
        ),
        {
          scope,
          at: new Date().toISOString(),
          request: { url, method },
          response: {
            status: response.status,
            headers: Object.fromEntries(
              [...response.headers].filter(
                ([k]) =>
                  !["set-cookie", "authorization"].includes(k.toLowerCase()),
              ),
            ),
            body,
          },
        },
      );
      return response;
    };
  }
  const authorization = { Authorization: `Key ${key}` };
  interface Job {
    planSha256: string;
    status: string;
    requestId?: string;
    statusUrl?: string;
    responseUrl?: string;
    input: unknown;
    queueResponse?: unknown;
    result?: unknown;
    error?: unknown;
    raw?: { file: string; sha256: string; media: ReturnType<typeof probe> };
  }
  if (command === "submit") {
    assertCorrectionApproval(
      plan,
      sha256,
      await json<CorrectionApproval>(path.join(dir, "approval.json")),
    );
    await mkdir(jobs);
    await mkdir(path.join(jobs, "http"));
    await save(path.join(jobs, "reservation.json"), {
      planSha256: sha256,
      maximumBudgetUsd: 0.1,
      estimatedUsd: 0.08,
      totalGenerations: 1,
      automaticRetries: 0,
      at: new Date().toISOString(),
    });
    const bindings: Record<string, string> = {};
    const fal = createFalClient({
      credentials: key,
      retry: { maxRetries: 0 },
      fetch: observed("upload"),
    });
    for (const assetKey of correctionImageOrder) {
      const a = plan.assets[assetKey]!,
        b = await readFile(controlledAssetPath(dir, a));
      bindings[assetKey] = await fal.storage.upload(
        new File([new Uint8Array(b)], path.basename(a.file), {
          type: "image/png",
        }),
      );
      await save(path.join(jobs, "uploaded-inputs.json"), {
        bindings,
        planSha256: sha256,
      });
    }
    await verifyCorrection(dir);
    const input = {
        ...plan.request.configuration,
        image_urls: plan.request.imageAssetOrder.map((k) => bindings[k]!),
      },
      job: Job = { planSha256: sha256, status: "submission-uncertain", input };
    await save(jobFile, job);
    // Exactly one native POST, no SDK queue retry, loop, redirect or backup host.
    try {
      const response = await observed("submit")(
          `https://queue.fal.run/${plan.endpoint}`,
          {
            method: "POST",
            headers: { ...authorization, "Content-Type": "application/json" },
            body: JSON.stringify(input),
          },
        ),
        body = (await response.json()) as {
          request_id?: string;
          status_url?: string;
          response_url?: string;
        };
      job.queueResponse = body;
      if (
        !response.ok ||
        !body.request_id ||
        !body.status_url ||
        !body.response_url
      )
        throw new Error(
          `Queue submission HTTP ${response.status}; reconcile response`,
        );
      job.requestId = body.request_id;
      job.statusUrl = queueUrl(body.status_url);
      job.responseUrl = queueUrl(body.response_url);
      job.status = "queued";
      await save(jobFile, job);
      console.log(`Queued ${job.requestId}; one POST, no retry`);
    } catch (error) {
      job.error = { message: (error as Error).message };
      await save(jobFile, job);
      throw new Error(
        "Submission uncertain; no replay. Inspect saved records.",
      );
    }
  } else {
    const job = await json<Job>(jobFile);
    if (job.planSha256 !== sha256) throw new Error("Job/plan mismatch");
    if (
      ["downloaded", "failed"].includes(job.status) ||
      !job.requestId ||
      !job.statusUrl ||
      !job.responseUrl
    ) {
      console.log(job.status);
      process.exit(0);
    }
    const statusResponse = await observed("status")(queueUrl(job.statusUrl), {
      headers: authorization,
    });
    if (!statusResponse.ok)
      throw new Error(
        `Status read HTTP ${statusResponse.status}; no generation retry`,
      );
    const status = (await statusResponse.json()) as { status: string };
    await save(path.join(jobs, "status.json"), status);
    console.log(status.status);
    if (status.status !== "COMPLETED") process.exit(0);
    const resultResponse = await observed("result")(queueUrl(job.responseUrl), {
        headers: authorization,
      }),
      result = (await resultResponse.json()) as {
        images?: Array<{ url: string }>;
      };
    await save(path.join(jobs, "result.json"), result);
    job.result = result;
    if (!resultResponse.ok) {
      job.error = { status: resultResponse.status, result };
      if (
        resultResponse.status >= 400 &&
        resultResponse.status < 500 &&
        resultResponse.status !== 429
      )
        job.status = "failed";
      await save(jobFile, job);
      throw new Error(
        "Result read/provider failure saved; no generation retry",
      );
    }
    if (
      result.images?.length !== 1 ||
      new URL(result.images[0]!.url).protocol !== "https:"
    )
      throw new Error("Unexpected result; metadata preserved, no retry");
    const out = path.join(dir, plan.request.id);
    await mkdir(out, { recursive: true });
    const raw = path.join(out, "raw.png");
    if (!(await exists(raw))) {
      const response = await fetch(result.images[0]!.url);
      await save(path.join(out, "download-response.json"), {
        url: result.images[0]!.url,
        status: response.status,
        headers: Object.fromEntries(response.headers),
      });
      if (!response.ok)
        throw new Error("Image download failed; collect can resume");
      const temp = raw + ".part";
      await writeFile(temp, Buffer.from(await response.arrayBuffer()));
      await rename(temp, raw);
    }
    job.raw = {
      file: path.relative(dir, raw),
      sha256: await hash(raw),
      media: probe(raw),
    };
    job.status = "downloaded";
    await save(jobFile, job);
    await copyFile(raw, path.join(out, "candidate.png"));
    await save(path.join(out, "result.json"), {
      status: "generated",
      planSha256: sha256,
      requestId: job.requestId,
      sha256: job.raw.sha256,
      media: job.raw.media,
      humanApproved: false,
      actualInvoiceUsd: null,
    });
    await save(path.join(dir, "analysis-manifest.json"), {
      scope: "Static image analysis, not generation approval",
      planSha256: sha256,
      inputs: Object.fromEntries(
        Object.values(plan.assets).map((a) => [
          path.basename(a.file),
          a.sha256,
        ]),
      ),
      candidates: [{ id: plan.request.id }],
    });
    console.log("Raw correction image preserved; no video authorized");
  }
}
