// The same long image-to-video take as fal-long-i2v.ts, on a video model served
// by OpenRouter (POST /api/v1/videos, then poll). Same plan, same timed prompt.
// The job id goes into a ledger before polling; a label already there is never
// resubmitted (rerun to collect it).
//
//   node --import tsx scripts/openrouter-long-i2v.ts PLAN.wan.json LABEL --seconds 15 --max-usd 1 \
//     [--model x-ai/grok-imagine-video-1.5-lite] [--resolution 720p] [--seed N] [--env-file .env]
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const API = "https://openrouter.ai/api/v1";
const [planPath, label] = process.argv.slice(2, 4);
const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
if (!planPath || !label) throw new Error("usage: openrouter-long-i2v.ts PLAN.wan.json LABEL --seconds N --max-usd X");
const envFile = flag("--env-file");
if (envFile) process.loadEnvFile(path.resolve(envFile));
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error("OPENROUTER_API_KEY required");
const model = flag("--model") ?? "x-ai/grok-imagine-video-1.5-lite";
const seconds = Number(flag("--seconds") ?? 15);
const resolution = flag("--resolution") ?? "720p";
const seed = flag("--seed") === undefined ? undefined : Number(flag("--seed"));
const maxUsd = Number(flag("--max-usd"));
if (!(maxUsd > 0)) throw new Error("--max-usd required");
const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

// Price from the public model list (cents per output second, plus image input).
const models = (await (await fetch(`${API}/videos/models`)).json()) as {
  data: { id: string; pricing_skus: Record<string, string> }[];
};
const skus = models.data.find((m) => m.id === model)?.pricing_skus;
const perSecond = Number(skus?.[`cents_per_video_output_second_${resolution}`] ?? skus?.[`duration_seconds_${resolution}`] ?? NaN);
const cost = skus?.[`cents_per_video_output_second_${resolution}`] ? (seconds * perSecond + Number(skus.cents_per_image_input ?? 0)) / 100 : seconds * perSecond;
console.log(`${model}: ${seconds} s at ${resolution} ≈ $${cost.toFixed(2)} (cap $${maxUsd})`);
if (!(cost <= maxUsd)) throw new Error("estimate exceeds --max-usd (or price unknown)");

const mediaRoot = path.resolve("../../videos/neural-video-studio");
const plan = JSON.parse(await readFile(planPath, "utf8")) as {
  name: string; start: string; subject: string; style: string; segments: string[];
  /** "shots": segments are separate camera shots with cuts (default: one continuous shot). */
  editing?: "continuous" | "shots";
};
const step = seconds / plan.segments.length;
const beats = plan.segments.map((s, i) => `(${Math.round(i * step)}s) ${s}`).join(" ");
const editing = plan.editing === "shots"
  ? `A multi-shot sequence of ${plan.segments.length} shots with hard cuts, the same characters and outfits in every shot.`
  : "One continuous shot, no cuts.";
const prompt = `${plan.subject} ${editing} ${beats} ${plan.style}`;

const outDir = path.join(mediaRoot, "productions", plan.name, "hosted");
await mkdir(outDir, { recursive: true });
const ledgerPath = path.join(outDir, "ledger.json");
const ledger: Record<string, { endpoint: string; requestId: string; status: string; prompt: string; video?: string; usd?: number }> =
  existsSync(ledgerPath) ? JSON.parse(await readFile(ledgerPath, "utf8")) : {};
const save = () => writeFile(ledgerPath, JSON.stringify(ledger, null, 2));

if (!ledger[label]) {
  const image = `data:image/png;base64,${(await readFile(path.join(mediaRoot, plan.start))).toString("base64")}`;
  const res = await fetch(`${API}/videos`, {
    method: "POST", headers,
    body: JSON.stringify({
      model, prompt, duration: seconds, resolution, aspect_ratio: "16:9", generate_audio: false,
      ...(seed === undefined ? {} : { seed }),
      frame_images: [{ type: "image_url", image_url: { url: image }, frame_type: "first_frame" }],
    }),
  });
  const body = (await res.json()) as { id?: string };
  if (!res.ok || !body.id) throw new Error(`submit ${res.status}: ${JSON.stringify(body).slice(0, 800)}`);
  ledger[label] = { endpoint: `openrouter:${model}`, requestId: body.id, status: "submitted", prompt };
  await save();
  console.log(`submitted ${label}: ${body.id}`);
}
const job = ledger[label]!;
let done: { status: string; error?: unknown; unsigned_urls?: string[]; usage?: { cost?: number } };
for (;;) {
  done = (await (await fetch(`${API}/videos/${job.requestId}`, { headers })).json()) as typeof done;
  if (["completed", "failed", "cancelled", "expired"].includes(done.status)) break;
  await new Promise((r) => setTimeout(r, 15_000));
}
if (done.status !== "completed") {
  Object.assign(job, { status: done.status });
  await save();
  throw new Error(`${done.status}: ${JSON.stringify(done.error ?? done).slice(0, 800)}`);
}
const url = done.unsigned_urls?.[0] ?? `${API}/videos/${job.requestId}/content`;
const file = path.join(outDir, `${label}.mp4`);
const video = await fetch(url, url.startsWith(API) ? { headers } : {});
await writeFile(file, Buffer.from(await video.arrayBuffer()));
Object.assign(job, { status: "done", video: file, usd: done.usage?.cost });
await save();
console.log(`saved ${file} (cost $${done.usage?.cost ?? "?"})`);
