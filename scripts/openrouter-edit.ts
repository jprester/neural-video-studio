// Video-to-video edit on OpenRouter (task "edit", e.g. alibaba/happywan): keep a
// source clip's motion and camera, restyle the performer and scene from reference
// images. Sources under 24 fps are resampled (the model's minimum). Inputs are hosted on fal storage for public HTTPS URLs (uploads are free).
// The job id goes into a ledger before polling; a label already there is never
// resubmitted (rerun to collect it).
//
//   node --import tsx scripts/openrouter-edit.ts SOURCE.mp4 OUT_DIR LABEL "prompt" [REF.png ...] \
//     --max-usd 1.1 [--model alibaba/happywan] [--resolution 720p] [--seed N] [--env-file .env]
//     [--no-task] (model takes the video as a plain reference, no "edit" task)
//     [--duration N] [--no-resolution] [--no-audio-field] [--est-usd X] (price formats the script can't read)
import { saveVideo } from "./lib/media";
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createFalClient } from "@fal-ai/client";

const API = "https://openrouter.ai/api/v1";
const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const bool = new Set(["--no-task", "--no-resolution", "--no-audio-field"]);
const positional = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1]?.startsWith("--") && !bool.has(args[i - 1]!)));
const [source, outDir, label, prompt, ...refs] = positional;
if (!source || !outDir || !label || !prompt) throw new Error('usage: openrouter-edit.ts SOURCE.mp4 OUT_DIR LABEL "prompt" [REF...] --max-usd X');
const envFile = flag("--env-file");
if (envFile) process.loadEnvFile(path.resolve(envFile));
const key = process.env.OPENROUTER_API_KEY;
if (!key || !process.env.FAL_KEY) throw new Error("OPENROUTER_API_KEY and FAL_KEY (storage only) required");
const model = flag("--model") ?? "alibaba/happywan";
const resolution = flag("--resolution") ?? "720p";
const seed = flag("--seed") === undefined ? undefined : Number(flag("--seed"));
const has = (name: string) => args.includes(name);
const duration = flag("--duration") === undefined ? undefined : Number(flag("--duration"));
const maxUsd = Number(flag("--max-usd"));
if (!(maxUsd > 0)) throw new Error("--max-usd required");
const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

// Billed: source seconds plus output seconds (output follows the source length).
const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", source]).toString());
const models = (await (await fetch(`${API}/videos/models`)).json()) as { data: { id: string; pricing_skus: Record<string, string> }[] };
const skus = models.data.find((m) => m.id === model)?.pricing_skus ?? {};
const listed = Math.ceil(seconds) * (Number(skus[`duration_seconds_${resolution}`]) + Number(skus[`input_video_seconds_${resolution}`] ?? 0));
// Other price formats (cents per second, video tokens): the caller states an estimate.
const cost = Number.isFinite(listed) ? listed : Number(flag("--est-usd"));
console.log(`${model} edit: ${seconds.toFixed(1)} s source at ${resolution} ≈ $${cost.toFixed(2)} (cap $${maxUsd})`);
if (!(cost <= maxUsd)) throw new Error("estimate exceeds --max-usd (or price unknown)");

await mkdir(outDir, { recursive: true });
const ledgerPath = path.join(outDir, "ledger.json");
const ledger: Record<string, { endpoint: string; requestId: string; status: string; prompt: string; source: string; video?: string; usd?: number }> =
  existsSync(ledgerPath) ? JSON.parse(await readFile(ledgerPath, "utf8")) : {};
const save = () => writeFile(ledgerPath, JSON.stringify(ledger, null, 2));

if (!ledger[label]) {
  const fal = createFalClient({ credentials: process.env.FAL_KEY });
  const host = async (f: string, type: string) => fal.storage.upload(new Blob([await readFile(f)], { type }));
  // HappyWan rejects input below 24 fps (our renders are 16 fps): resample.
  const fps = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "csv=p=0", source]).toString().trim();
  const [n, d] = fps.split("/").map(Number);
  let upload = source;
  if (n! / (d || 1) < 24) {
    upload = path.join(outDir, `${label}-src24.mp4`);
    execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", "-i", source, "-vf", "fps=24", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", upload]);
  }
  const video = await host(upload, "video/mp4");
  const images = await Promise.all(refs.map((f) => host(f, "image/png")));
  const res = await fetch(`${API}/videos`, {
    method: "POST", headers,
    body: JSON.stringify({
      model, prompt,
      ...(has("--no-audio-field") ? {} : { generate_audio: false }),
      ...(has("--no-task") ? {} : { task: "edit" }),
      ...(has("--no-resolution") ? {} : { resolution }),
      ...(duration === undefined ? {} : { duration }),
      ...(seed === undefined ? {} : { seed }),
      input_references: [
        { type: "video_url", video_url: { url: video } },
        ...images.map((url) => ({ type: "image_url", image_url: { url } })),
      ],
    }),
  });
  const body = (await res.json()) as { id?: string };
  if (!res.ok || !body.id) throw new Error(`submit ${res.status}: ${JSON.stringify(body).slice(0, 800)}`);
  ledger[label] = { endpoint: `openrouter:${model}:edit`, requestId: body.id, status: "submitted", prompt, source };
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
await saveVideo(video,file);
Object.assign(job, { status: "done", video: file, usd: done.usage?.cost });
await save();
console.log(`saved ${file} (cost $${done.usage?.cost ?? "?"})`);
