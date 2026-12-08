// One long image-to-video take on a hosted model, for comparison with the pod's
// chained Wan clips (scripts/wan-chain.ts). Reads a .wan.json plan: start frame,
// subject, style and the segment prompts, packed into one timed prompt.
// The request id goes into a ledger before polling; a label already in the
// ledger is never resubmitted (rerun to collect it).
//
//   node --import tsx scripts/fal-long-i2v.ts PLAN.wan.json LABEL --seconds 15 --max-usd 1.5 [--resolution 720p] [--env-file .env]
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createFalClient } from "@fal-ai/client";

const ENDPOINT = "alibaba/happy-wan/image-to-video";
// List price per second (fal page, 2026-12-08); a 50% launch discount runs to
// 2026-12-14, so the guard below is conservative.
const USD_PER_SECOND: Record<string, number> = { "480p": 0.05, "720p": 0.1, "1080p": 0.2 };

const [planPath, label] = process.argv.slice(2, 4);
const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
if (!planPath || !label) throw new Error("usage: fal-long-i2v.ts PLAN.wan.json LABEL --seconds N --max-usd X");
const envFile = flag("--env-file");
if (envFile) process.loadEnvFile(path.resolve(envFile));
if (!process.env.FAL_KEY) throw new Error("FAL_KEY required");
const seconds = Number(flag("--seconds") ?? 15);
const resolution = flag("--resolution") ?? "720p";
const maxUsd = Number(flag("--max-usd"));
if (!(maxUsd > 0)) throw new Error("--max-usd required");
const cost = seconds * USD_PER_SECOND[resolution]!;
console.log(`${seconds} s at ${resolution} ≈ $${cost.toFixed(2)} list price (cap $${maxUsd})`);
if (cost > maxUsd) throw new Error("estimate exceeds --max-usd");

const mediaRoot = path.resolve("../../videos/neural-video-studio");
const plan = JSON.parse(await readFile(planPath, "utf8")) as {
  name: string; start: string; subject: string; style: string; segments: string[];
};
// Spread the segments evenly over the take as a timed beat sheet.
const step = seconds / plan.segments.length;
const beats = plan.segments.map((s, i) => `(${Math.round(i * step)}s) ${s}`).join(" ");
const prompt = `${plan.subject} One continuous shot, no cuts. ${beats} ${plan.style}`;

const outDir = path.join(mediaRoot, "productions", plan.name, "hosted");
await mkdir(outDir, { recursive: true });
const ledgerPath = path.join(outDir, "ledger.json");
const ledger: Record<string, { endpoint: string; requestId: string; status: string; prompt: string; video?: string }> =
  existsSync(ledgerPath) ? JSON.parse(await readFile(ledgerPath, "utf8")) : {};
const save = () => writeFile(ledgerPath, JSON.stringify(ledger, null, 2));
const fal = createFalClient({ credentials: process.env.FAL_KEY, retry: { maxRetries: 0 } });

if (!ledger[label]) {
  const image = new Blob([await readFile(path.join(mediaRoot, plan.start))], { type: "image/png" });
  const start = await fal.storage.upload(image);
  const { request_id } = await fal.queue.submit(ENDPOINT, {
    input: { prompt, start_image_url: start, resolution, aspect_ratio: "16:9", duration: seconds, audio: false },
  });
  ledger[label] = { endpoint: ENDPOINT, requestId: request_id, status: "submitted", prompt };
  await save();
  console.log(`submitted ${label}: ${request_id}`);
}
const job = ledger[label]!;
for (;;) {
  const s = await fal.queue.status(job.endpoint, { requestId: job.requestId, logs: false });
  if (s.status === "COMPLETED") break;
  await new Promise((r) => setTimeout(r, 15_000));
}
const result = await fal.queue.result(job.endpoint, { requestId: job.requestId });
const video = (result.data as { video?: { url: string } }).video;
if (!video) throw new Error(`no video: ${JSON.stringify(result.data).slice(0, 400)}`);
const file = path.join(outDir, `${label}.mp4`);
await writeFile(file, Buffer.from(await (await fetch(video.url)).arrayBuffer()));
Object.assign(job, { status: "done", video: file });
await save();
console.log(`saved ${file}`);
