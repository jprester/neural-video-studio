import path from "node:path";
import { readFile, writeFile, mkdir, rename, access } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createFalClient } from "@fal-ai/client";
import { singleSubmissionFetch } from "../src/providers/fal.server";
import {
  verifyControlledPlan,
  assertControlledApproval,
  controlledAssetPath,
  type ControlledApproval,
  type ControlledId,
} from "../src/experiments/controlledPlan.server";
import {
  verifyRepeatabilityPlan,
  assertRepeatabilityApproval,
  type RepeatabilityApproval,
} from "../src/experiments/repeatabilityPlan.server";
import { hash, probe } from "./lib/media";

const command = process.argv[2],
  directory = process.argv[3];
if (!directory || !["submit", "collect"].includes(command || ""))
  throw new Error("Use submit|collect EXPERIMENT_DIRECTORY [--env-file PATH]");
const dir = path.resolve(directory),
  relative = path.relative(process.cwd(), dir);
if (
  !relative ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Experiment must be outside repository");
if (process.argv[4]) {
  if (
    process.argv[4] !== "--env-file" ||
    !process.argv[5] ||
    process.argv.length !== 6
  )
    throw new Error("Only --env-file PATH is supported");
  process.loadEnvFile(path.resolve(process.argv[5]));
}
if (!process.env.FAL_KEY)
  throw new Error(
    "FAL_KEY is required; credentials never enter saved request headers",
  );
const repeatability =
  JSON.parse(await readFile(path.join(dir, "plan.json"), "utf8")).kind ===
  "procedural-repeatability";
const verifyPlan = () =>
  repeatability ? verifyRepeatabilityPlan(dir) : verifyControlledPlan(dir);
const { plan, sha256 } = await verifyPlan();
const jobs = path.join(dir, "jobs");
async function exists(file: string) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
async function save(file: string, value: unknown) {
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  await rename(temp, file);
}
async function json<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}
function safeError(error: unknown) {
  const e = error as { status?: number; body?: unknown; message?: string };
  return {
    status: e.status ?? null,
    body: e.body ?? null,
    message: e.message || "Unknown provider error",
  };
}
interface Job {
  id: string;
  endpoint: string;
  planSha256: string;
  status: string;
  requestId: string | null;
  estimatedUsd: number;
  reservedUsd: number;
  actualBilledUsd: number | null;
  input: Record<string, unknown>;
  submittedAt: string;
  queueResponse?: unknown;
  error?: unknown;
  result?: unknown;
  raw?: { file: string; sha256: string; media: ReturnType<typeof probe> };
}

function client(scope: string, submission = false) {
  const observed: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input),
      method = (
        init?.method || (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
    const response = await fetch(input, { ...init, redirect: "error" });
    const text = await response.clone().text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* Preserve non-JSON error bodies. */
    }
    const headers = Object.fromEntries(
      [...response.headers].filter(
        ([key]) => !["set-cookie", "authorization"].includes(key.toLowerCase()),
      ),
    );
    // No request headers: FAL_KEY appears only there, never in the artifact.
    await save(
      path.join(
        jobs,
        "http",
        `${Date.now()}-${scope}-${randomUUID().slice(0, 8)}.json`,
      ),
      {
        at: new Date().toISOString(),
        scope,
        request: { url, method },
        response: { status: response.status, headers, body },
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

if (command === "submit") {
  const approval = await json<ControlledApproval>(
    path.join(dir, "approval.json"),
  );
  if (plan.schemaVersion === 2)
    assertRepeatabilityApproval(
      plan,
      sha256,
      approval as unknown as RepeatabilityApproval,
    );
  else assertControlledApproval(plan, sha256, approval);
  // Exclusive, persistent batch reservation. A repeat invocation cannot upload
  // or submit again, regardless of partial completion or uncertain responses.
  await mkdir(jobs);
  await mkdir(path.join(jobs, "http"));
  await save(path.join(jobs, "reservation.json"), {
    planSha256: sha256,
    approvedMaximumUsd: approval.maximumBudgetUsd,
    reservedUsd: plan.pricing.reservedTotalUsd,
    estimatedUsd: plan.pricing.estimatedTotalUsd,
    automaticRetries: 0,
    endpointFallbacks: 0,
    at: new Date().toISOString(),
  });
  const uploaded: Record<string, string> = {};
  for (const [key, asset] of Object.entries(plan.assets))
    if (asset.upload) {
      const file = controlledAssetPath(dir, asset),
        bytes = await readFile(file);
      const type =
        key === plan.tests[0]!.imageAsset ? "image/png" : "video/mp4";
      uploaded[key] = await client(`upload-${key}`).storage.upload(
        new File([new Uint8Array(bytes)], path.basename(asset.file), { type }),
      );
      await save(path.join(jobs, "uploaded-inputs.json"), {
        planSha256: sha256,
        bindings: uploaded,
      });
    }
  for (const test of plan.tests) {
    await verifyPlan(); // Recheck sealed bytes immediately before POST.
    const input = {
      ...test.configuration,
      image_url: uploaded[test.imageAsset]!,
      video_url: uploaded[test.videoAsset]!,
    };
    const job: Job = {
      id: test.id,
      endpoint: plan.endpoint,
      planSha256: sha256,
      status: "submission-uncertain",
      requestId: null,
      estimatedUsd: test.estimatedUsd,
      reservedUsd: test.reservedUsd,
      actualBilledUsd: null,
      input,
      submittedAt: new Date().toISOString(),
    };
    const file = path.join(jobs, `${test.id}.json`);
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
      console.log(
        `${test.id}: queued ${job.requestId}; one submission, no retry`,
      );
    } catch (error) {
      job.error = safeError(error);
      await save(file, job);
      throw new Error(
        `Submission uncertain for ${test.id}. No resubmission; reconcile the persisted HTTP and job records.`,
      );
    }
  }
} else {
  for (const test of plan.tests) {
    const file = path.join(jobs, `${test.id}.json`);
    if (!(await exists(file))) {
      console.log(`${test.id}: not submitted`);
      continue;
    }
    const job = await json<Job>(file);
    if (
      job.planSha256 !== sha256 ||
      job.endpoint !== plan.endpoint ||
      job.id !== test.id
    )
      throw new Error("Job/plan identity mismatch");
    if (job.status === "downloaded" || job.status === "failed") {
      console.log(`${test.id}: ${job.status}`);
      continue;
    }
    if (!job.requestId) {
      console.log(`${test.id}: uncertain submission; no replay`);
      continue;
    }
    const fal = client(`collect-${test.id}`),
      status = await fal.queue.status(plan.endpoint, {
        requestId: job.requestId,
        logs: true,
      });
    await save(path.join(jobs, `${test.id}-status.json`), status);
    console.log(`${test.id}: ${status.status}`);
    if (status.status !== "COMPLETED") continue;
    let result;
    try {
      result = await fal.queue.result(plan.endpoint, {
        requestId: job.requestId,
      });
    } catch (error) {
      const failure = safeError(error);
      if (
        failure.status === null ||
        failure.status === 429 ||
        failure.status >= 500
      ) {
        await save(
          path.join(jobs, `${test.id}-collection-error.json`),
          failure,
        );
        console.log(
          `${test.id}: temporary result-read failure; safe to collect later`,
        );
        continue;
      }
      job.status = "failed";
      job.error = failure;
      await save(file, job);
      console.log(`${test.id}: provider failure saved, no retry`);
      continue;
    }
    await save(path.join(jobs, `${test.id}-result.json`), result);
    job.result = result;
    const data = result.data as { video?: { url?: string } };
    if (!data.video?.url || new URL(data.video.url).protocol !== "https:")
      throw new Error("Provider did not return an HTTPS video URL");
    const take = path.join(dir, "takes", test.id);
    await mkdir(take, { recursive: true });
    const raw = path.join(take, "raw.mp4");
    if (!(await exists(raw))) {
      const response = await fetch(data.video.url);
      await save(path.join(take, "download-response.json"), {
        url: data.video.url,
        status: response.status,
        headers: Object.fromEntries(
          [...response.headers].filter(
            ([key]) => key.toLowerCase() !== "set-cookie",
          ),
        ),
      });
      if (!response.ok)
        throw new Error(
          `Download HTTP ${response.status}; collect can resume without generation`,
        );
      const temp = `${raw}.${randomUUID()}.part`;
      await writeFile(temp, Buffer.from(await response.arrayBuffer()), {
        flag: "wx",
      });
      await rename(temp, raw);
    }
    job.raw = {
      file: path.relative(dir, raw),
      sha256: await hash(raw),
      media: probe(raw),
    };
    job.status = "downloaded";
    await save(path.join(take, "metadata.json"), {
      planSha256: sha256,
      id: test.id,
      endpoint: job.endpoint,
      requestId: job.requestId,
      wireInput: job.input,
      estimatedUsd: job.estimatedUsd,
      reservedUsd: job.reservedUsd,
      actualBilledUsd: null,
      ...job.raw,
      preservedAt: new Date().toISOString(),
    });
    await save(file, job);
    console.log(
      `${test.id}: preserved ${job.raw.media.durationSeconds}s, ${job.raw.media.width}x${job.raw.media.height}, ${job.raw.media.fps} FPS`,
    );
  }
}
