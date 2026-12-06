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
import { singleSubmissionFetch } from "../src/providers/fal.server";
import {
  digest,
  controlledAssetPath,
  type FrozenAsset,
} from "../src/experiments/controlledPlan.server";
import {
  studioImageEndpoint,
  studioImagePrompt,
  studioImageSeeds,
  studioImageCriteria,
  studioImageConfiguration,
  verifyStudioImagePlan,
  assertStudioImageApproval,
  type StudioImagePlan,
  type StudioImageApproval,
} from "../src/experiments/studioImagePlan.server";
import { verifyRepeatabilityPlan } from "../src/experiments/repeatabilityPlan.server";
import { hash, probe } from "./lib/media";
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
  throw new Error("Image experiment must stay outside repository");
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
async function save(file: string, value: unknown) {
  const temp = file + "." + randomUUID() + ".tmp";
  await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  await rename(temp, file);
}
async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
if (command === "prepare") {
  const checkedAt = "2026-12-06T17:43:58Z";
  if (
    Date.now() - Date.parse(checkedAt) > 24 * 3600000 ||
    Date.now() < Date.parse(checkedAt)
  )
    throw new Error("Recheck image pricing before a new plan");
  const parentDir = path.resolve(
    "../../videos/neural-video-studio/procedural-repeatability-2026-12-06T16-58-00-691Z-64e01eb6",
  );
  await verifyRepeatabilityPlan(parentDir);
  const source = path.resolve(
      "../../videos/neural-video-studio/studio-keyframes-2026-12-06T17-39-12-837Z-9b4511c3",
    ),
    local = await json<{ inputs: Record<string, string> }>(
      path.join(source, "local-plan.json"),
    );
  const createdAt = new Date().toISOString(),
    dir = path.join(
      location,
      `fal-studio-keyframes-${createdAt.replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
    );
  await mkdir(path.join(dir, "inputs"), { recursive: true });
  const assets: Record<string, FrozenAsset> = {};
  for (const [key, name] of [
    ["composition", "composition.png"],
    ["identity", "identity.png"],
    ["composition-spec", "composition.json"],
    ["truth", "ground-truth.json"],
    ["pose-model", "pose_landmarker_full.task"],
  ]) {
    const file = `inputs/${name}`,
      origin = path.join(source, file);
    if ((await hash(origin)) !== local.inputs[name!])
      throw new Error("Local source changed");
    const destination = path.join(dir, file);
    await copyFile(origin, destination);
    const bytes = await readFile(destination);
    assets[key!] = {
      file,
      source: origin,
      bytes: bytes.length,
      sha256: digest(bytes),
      role: ["composition", "identity"].includes(key!)
        ? "Exact multi-reference input"
        : "Local-only spatial/scene diagnostic evidence",
      upload: ["composition", "identity"].includes(key!),
    };
    await chmod(destination, 0o444);
  }
  const pipelineFiles = Object.fromEntries(
    await Promise.all(
      [
        "src/experiments/studioImagePlan.server.ts",
        "scripts/fal-studio-keyframes.ts",
        "scripts/check-studio-keyframes.ts",
        "src/providers/fal.server.ts",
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
  const plan: StudioImagePlan = {
    schemaVersion: 1,
    kind: "studio-keyframes",
    createdAt,
    status: "awaiting-budget-approval",
    endpoint: studioImageEndpoint,
    assets,
    pipelineFiles,
    tests: studioImageSeeds.map((seed) => ({
      id: `studio-${seed}`,
      imageAssetOrder: ["composition", "identity"],
      configuration: studioImageConfiguration(seed),
      estimatedUsd: 0.08,
      reservedUsd: 0.1,
    })),
    pricing: {
      checkedAt,
      validityHours: 24,
      source: `https://fal.ai/models/${studioImageEndpoint}`,
      schemaSource: `https://fal.ai/models/${studioImageEndpoint}/api`,
      quotedUsdPerImage: 0.08,
      estimatedTotalUsd: 0.16,
      maximumBudgetUsd: 0.2,
      actualInvoiceUsd: null,
    },
    automaticRetries: 0,
    endpointFallbacks: 0,
    criteria: studioImageCriteria,
    conditions: [
      "Two independent requests differing only by explicitly supplied seed; one image per request, underlying model weights/seed reproducibility are not guaranteed.",
      "Image 1 = exact Three.js composition proxy; Image 2 = same approved burgundy instructor used in successful motion transfer. Only these two PNGs are uploaded.",
      "This tests multi-reference image conditioning, not motion transfer. No local model downloads, video generation, additional images, web/image search, high thinking or paid upscale.",
      "Preserve raw provider outputs/HTTP metadata, actual dimensions, output count and hashes. Analyze normalized coordinates against 16:9 reference; preserve raw dimensions and do not silently crop outputs.",
      "Local Z-Image results are retained as a capability screen; model, prompt and conditioning differ, so this is not a matched speed/quality benchmark.",
      "Candidate body proportions/pose and room materials may change; report differences. No automatic identity scoring, room-geometry guarantee or preapproval of a generated image.",
      "Failed or uncertain submission is recorded and never replayed; existing batch reservation blocks every second submit invocation. Reports do not change the read-only plan.",
    ],
  };
  const bytes = JSON.stringify(plan, null, 2) + "\n",
    sha256 = digest(bytes);
  const markdown = `# Fal studio-keyframe experiment\n\n**Awaiting explicit budget approval. No uploads or generation.**\n\nPlan SHA-256: \`${sha256}\`.\n\n## Scope and cost\n\nTwo image-edit requests to \`${studioImageEndpoint}\`, seeds 61124 and 61125, one image per request. Each receives the same composition proxy first and approved identity image second. **$0.08 each / $0.16 estimated total; $0.20 maximum USD; zero automatic retries or endpoint fallbacks.** Price checked ${checkedAt}, valid for 24 hours: [published rate](${plan.pricing.source}). 1K resolution, minimal thinking, no web or image search; higher-resolution/search/high-thinking surcharges are disabled. The $0.10 per-request reservation is a local spending guard, not an invoice reconciliation. No video or further paid work is included.\n\n## Exact inputs\n\n- Image 1: inputs/composition.png, SHA-256 \`${assets.composition!.sha256}\`.\n- Image 2: inputs/identity.png, SHA-256 \`${assets.identity!.sha256}\`.\n- Local-only copied camera/layout/light anchors, initial ground truth and detector model are pinned in plan.json. Each input and pipeline file has a byte count/hash. Runtime upload URLs will be bound to these exact bytes and saved in wire requests. No credentials enter saved headers or the frontend.\n\n## Exact configuration\n\n\`\`\`json\n${JSON.stringify(plan.tests[0]!.configuration, null, 2)}\n\`\`\`\n\nThe second request changes only seed to 61125. The two uploaded image URLs are inserted in the declared order; no video/audio/PDF/context/history fields are submitted.\n\n## Acceptance before any video test\n\n- Full body including head/hands/both shoes; measured body height 80–85% of frame. Pelvis offset from initial projected target ≤3% of width and height independently.\n- All 12 essential pose landmarks confident at ≥0.5. Report static joint/angle diagnostics and landmark bounds; these are not motion/identity acceptance.\n- Realism and approved identity each ≥4/5 in separate RGB review; same face/hairstyle and specified burgundy outfit/white shoes, no major anatomy artifacts. Human image approval required.\n- At least six visible, unoccluded room anchors manually matched against the target; RMS Euclidean error in normalized x/y ≤0.02 and maximum ≤0.04. Floor-wall line at y=0.70±0.02; retain window-frame layout and floor perspective. Overlay markers are target hints, not automatic matches. Missing annotations mean unvalidated, not pass.\n- Preserve source-light direction, coherent foot contact/shadow; one adult, no mirrors or extra actors.\n- Review both outputs, including failures; no best-of claim of reliability. A promising image must be approved and snapshotted for a separate, newly budgeted neutral/studio video experiment. Historical strict motion result remains 1/3.\n\n## Provenance and constraints\n\n${plan.conditions.map((c) => "- " + c).join("\n")}\n\nLocal Z-Image's three bounded candidates failed the combined identity/layout requirement; they are preserved separately. The user authorized considering Fal generation, but this precise $0.20 budget still needs approval. No old $1 motion-transfer authorization is reused.\n\nVerify with:\n\n\`\`\`sh\nnode --import tsx scripts/fal-studio-keyframes.ts verify ${dir}\n\`\`\`\n`;
  for (const [f, b] of [
    ["plan.json", bytes],
    ["plan.sha256", sha256 + "  plan.json\n"],
    ["PLAN.md", markdown],
  ])
    await writeFile(path.join(dir, f!), b!, { flag: "wx", mode: 0o444 });
  await verifyStudioImagePlan(dir);
  console.log(
    `Prepared immutable image plan:\n${dir}\nSHA-256 ${sha256}\nEstimate $0.16; proposed maximum $0.20; two images, zero retries. No uploads or requests.`,
  );
} else {
  const dir = location,
    { plan, sha256 } = await verifyStudioImagePlan(dir);
  if (command === "verify") {
    console.log(`Verified image plan, snapshots and code: ${sha256}`);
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
  if (!process.env.FAL_KEY)
    throw new Error("FAL_KEY required for approved submission or collection");
  const jobs = path.join(dir, "jobs");
  function client(scope: string, submission = false) {
    const observed: typeof fetch = async (input, init) => {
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
    return createFalClient({
      credentials: process.env.FAL_KEY,
      retry: { maxRetries: 0 },
      fetch: submission ? singleSubmissionFetch(observed) : observed,
    });
  }
  interface Job {
    id: string;
    planSha256: string;
    endpoint: string;
    requestId: string | null;
    status: string;
    input: Record<string, unknown>;
    submittedAt: string;
    queueResponse?: unknown;
    result?: unknown;
    error?: unknown;
    raw?: { file: string; sha256: string; media: ReturnType<typeof probe> };
  }
  if (command === "submit") {
    const approval = await json<StudioImageApproval>(
      path.join(dir, "approval.json"),
    );
    assertStudioImageApproval(plan, sha256, approval);
    await mkdir(jobs);
    await mkdir(path.join(jobs, "http"));
    await save(path.join(jobs, "reservation.json"), {
      planSha256: sha256,
      approvedMaximumUsd: 0.2,
      reservedUsd: 0.2,
      estimateUsd: 0.16,
      totalGenerations: 2,
      automaticRetries: 0,
      at: new Date().toISOString(),
    });
    const bindings: Record<string, string> = {};
    for (const [key, a] of Object.entries(plan.assets))
      if (a.upload) {
        const b = await readFile(controlledAssetPath(dir, a));
        bindings[key] = await client(`upload-${key}`).storage.upload(
          new File([new Uint8Array(b)], path.basename(a.file), {
            type: "image/png",
          }),
        );
        await save(path.join(jobs, "uploaded-inputs.json"), {
          planSha256: sha256,
          bindings,
        });
      }
    for (const test of plan.tests) {
      await verifyStudioImagePlan(dir);
      const input = {
          ...test.configuration,
          image_urls: test.imageAssetOrder.map((key) => bindings[key]!),
        },
        job: Job = {
          id: test.id,
          planSha256: sha256,
          endpoint: plan.endpoint,
          requestId: null,
          status: "submission-uncertain",
          input,
          submittedAt: new Date().toISOString(),
        },
        file = path.join(jobs, test.id + ".json");
      await save(file, job);
      try {
        const response = await client(`submit-${test.id}`, true).queue.submit(
          plan.endpoint,
          { input },
        );
        job.queueResponse = response;
        job.requestId = response.request_id;
        job.status = "queued";
        await save(file, job);
        console.log(`${test.id}: ${job.requestId}; one submission, no retry`);
      } catch (error) {
        job.error = { message: (error as Error).message };
        await save(file, job);
        throw new Error(
          `Uncertain ${test.id}; reconcile saved records, never resubmit`,
        );
      }
    }
  } else {
    for (const test of plan.tests) {
      const file = path.join(jobs, test.id + ".json");
      if (!(await exists(file))) {
        console.log(`${test.id}: not submitted`);
        continue;
      }
      const job = await json<Job>(file);
      if (
        job.id !== test.id ||
        job.planSha256 !== sha256 ||
        job.endpoint !== plan.endpoint
      )
        throw new Error("Job identity mismatch");
      if (["downloaded", "failed"].includes(job.status) || !job.requestId) {
        console.log(`${test.id}: ${job.status}`);
        continue;
      }
      const fal = client(`collect-${test.id}`),
        status = await fal.queue.status(plan.endpoint, {
          requestId: job.requestId,
          logs: true,
        });
      await save(path.join(jobs, test.id + "-status.json"), status);
      console.log(`${test.id}: ${status.status}`);
      if (status.status !== "COMPLETED") continue;
      let result;
      try {
        result = await fal.queue.result(plan.endpoint, {
          requestId: job.requestId,
        });
      } catch (error) {
        const e = error as { status?: number; message: string; body?: unknown };
        job.error = {
          status: e.status ?? null,
          message: e.message,
          body: e.body ?? null,
        };
        if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429)
          job.status = "failed";
        await save(file, job);
        continue;
      }
      await save(path.join(jobs, test.id + "-result.json"), result);
      job.result = result;
      const images = (result.data as { images?: Array<{ url: string }> })
        .images;
      if (images?.length !== 1 || new URL(images[0]!.url).protocol !== "https:")
        throw new Error(
          "Unexpected result count or image URL; preserve metadata, no retry",
        );
      const out = path.join(dir, test.id);
      await mkdir(out, { recursive: true });
      const raw = path.join(out, "raw.png");
      if (!(await exists(raw))) {
        const response = await fetch(images[0]!.url);
        await save(path.join(out, "download-response.json"), {
          url: images[0]!.url,
          status: response.status,
          headers: Object.fromEntries(
            [...response.headers].filter(([k]) => k !== "set-cookie"),
          ),
        });
        if (!response.ok)
          throw new Error(
            "Download failed; collect can resume without generation",
          );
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
      await save(file, job);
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
      console.log(`${test.id}: raw image preserved`);
    }
    await save(path.join(dir, "analysis-manifest.json"), {
      scope: "Static analysis bridge for Fal outputs; not generation approval",
      planSha256: sha256,
      inputs: Object.fromEntries(
        Object.values(plan.assets).map((a) => [
          path.basename(a.file),
          a.sha256,
        ]),
      ),
      candidates: plan.tests.map((t) => ({ id: t.id })),
    });
  }
}
