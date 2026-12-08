// Prompt-driven image-to-video on Kling 4 Flash via Fal, for A/B against the
// pod's Wan I2V. Reuses a comfy:batch plan (start image + prompt per job).
// Each job is submitted at most once: its request id is written to the
// ledger before polling, and a job already in the ledger is never resubmitted.
//
//   node --import tsx scripts/fal-kling-i2v.ts PLAN.json OUT_DIR --seconds 4 --max-usd 3.1 [--env-file .env]
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createFalClient } from "@fal-ai/client";

const ENDPOINT = "kling/v4/flash/image-to-video";
const USD_PER_SECOND = 0.094;

const [planPath, outDir] = process.argv.slice(2, 4);
const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
if (!planPath || !outDir) throw new Error("usage: fal-kling-i2v.ts PLAN.json OUT_DIR --seconds N --max-usd X");
const envFile = flag("--env-file");
if (envFile) process.loadEnvFile(path.resolve(envFile));
if (!process.env.FAL_KEY) throw new Error("FAL_KEY required");
const seconds = Number(flag("--seconds") ?? 4);
const maxUsd = Number(flag("--max-usd"));
if (!(maxUsd > 0)) throw new Error("--max-usd required");

interface PlanJob {
  label: string;
  upload: Record<string, string>;
  set: Record<string, string | number>;
}
const plan = JSON.parse(await readFile(planPath, "utf8")) as { jobs: PlanJob[] };
const jobs = plan.jobs.map((j) => ({
  label: j.label.replace("-wan-", "-kling-"),
  image: Object.values(j.upload)[0],
  prompt: String(j.set["6.inputs.text"]),
}));
const cost = jobs.length * seconds * USD_PER_SECOND;
console.log(`${jobs.length} jobs × ${seconds} s ≈ $${cost.toFixed(2)} (cap $${maxUsd})`);
if (cost > maxUsd) throw new Error("estimate exceeds --max-usd");

await mkdir(outDir, { recursive: true });
const ledgerPath = path.join(outDir, "ledger.json");
const ledger: Record<string, { requestId: string; status: string; video?: string }> = existsSync(ledgerPath)
  ? JSON.parse(await readFile(ledgerPath, "utf8"))
  : {};
const save = () => writeFile(ledgerPath, JSON.stringify(ledger, null, 2));
const fal = createFalClient({ credentials: process.env.FAL_KEY, retry: { maxRetries: 0 } });

const imageUrls = new Map<string, string>();
async function imageUrl(file: string) {
  if (!imageUrls.has(file)) {
    const blob = new Blob([await readFile(file)], { type: "image/png" });
    imageUrls.set(file, await fal.storage.upload(blob));
  }
  return imageUrls.get(file)!;
}

// Submit everything first (in parallel on Fal's side), then collect.
for (const job of jobs) {
  if (ledger[job.label]) {
    console.log(`already submitted: ${job.label}`);
    continue;
  }
  const input = { start_image_url: await imageUrl(job.image), prompt: job.prompt, duration: seconds, resolution: "720p" };
  const { request_id } = await fal.queue.submit(ENDPOINT, { input });
  ledger[job.label] = { requestId: request_id, status: "submitted" };
  await save();
  console.log(`submitted ${job.label} ${request_id}`);
}

for (const job of jobs) {
  const entry = ledger[job.label];
  if (entry.video && existsSync(entry.video)) continue;
  for (;;) {
    const s = await fal.queue.status(ENDPOINT, { requestId: entry.requestId });
    if (s.status === "COMPLETED") break;
    await new Promise((r) => setTimeout(r, 10_000));
  }
  const result = await fal.queue.result(ENDPOINT, { requestId: entry.requestId });
  const url = (result.data as { video: { url: string } }).video.url;
  const file = path.join(outDir, `${job.label}.mp4`);
  await writeFile(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  Object.assign(entry, { status: "done", video: file });
  await save();
  console.log(`done ${job.label} → ${file}`);
}
