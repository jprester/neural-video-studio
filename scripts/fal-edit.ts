import { saveVideo } from "./lib/media";
// One guarded fal submission per label. Resume recorded jobs by request ID.
import { videoEdit } from "./lib/videoEdit";
import { probe } from "./lib/media";
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { falClient } from "../src/providers/fal.server";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const positional = args.filter(
  (a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"),
);
const [source, outDir, label, prompt, ...refs] = positional;
if (!source || !outDir || !label || !prompt)
  throw new Error(
    'usage: fal-edit.ts SOURCE.mp4 OUT_DIR LABEL "prompt" [REF...] --max-usd X',
  );
const envFile = flag("--env-file");
if (envFile) process.loadEnvFile(path.resolve(envFile));
const resolution = flag("--resolution") ?? "720p";
const edit = videoEdit(flag("--model"), "fal", resolution);
const FAL_EDIT = edit.endpoint;
const maxUsd = Number(flag("--max-usd"));
if (!(maxUsd > 0)) throw new Error("--max-usd required");

const seconds = Number(
  execFileSync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "csv=p=0",
    source,
  ]).toString(),
);
const info = probe(source);
const [num, den] = info.fps.split("/").map(Number);
edit.validate(seconds, refs.length, info.width, info.height, num / den);
const cost = edit.estimate(seconds);
console.log(
  `fal ${FAL_EDIT}: ${seconds.toFixed(1)} s source at ${resolution} ≈ $${cost.toFixed(2)} list (cap $${maxUsd})`,
);
if (!(cost <= maxUsd)) throw new Error("estimate exceeds --max-usd");

await mkdir(outDir, { recursive: true });
const ledgerPath = path.join(outDir, "ledger.json");
const ledger: Record<
  string,
  {
    endpoint: string;
    requestId: string;
    status: string;
    prompt: string;
    source: string;
    video?: string;
    usd?: number;
  }
> = existsSync(ledgerPath)
  ? JSON.parse(await readFile(ledgerPath, "utf8"))
  : {};
const save = () => writeFile(ledgerPath, JSON.stringify(ledger, null, 2));

if (!ledger[label]) {
  const storage = falClient();
  const host = async (f: string, type: string) =>
    storage.storage.upload(new Blob([await readFile(f)], { type }));
  const fps = execFileSync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=avg_frame_rate",
    "-of",
    "csv=p=0",
    source,
  ])
    .toString()
    .trim();
  const [n, d] = fps.split("/").map(Number);
  let upload = source;
  if (n! / (d || 1) < 24) {
    upload = path.join(outDir, `${label}-src24.mp4`);
    execFileSync("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-y",
      "-i",
      source,
      "-vf",
      "fps=24",
      "-c:v",
      "libx264",
      "-crf",
      "12",
      "-pix_fmt",
      "yuv420p",
      upload,
    ]);
  }
  const video_url = await host(upload, "video/mp4");
  const reference_image_urls = await Promise.all(
    refs.map((f) => host(f, "image/png")),
  );
  // One submission only: the guarded client refuses any automatic replay.
  const { request_id } = await falClient(true).queue.submit(FAL_EDIT, {
    input: edit.falInput(prompt, video_url, reference_image_urls, seconds),
  });
  ledger[label] = {
    endpoint: `fal:${FAL_EDIT}`,
    requestId: request_id,
    status: "submitted",
    prompt,
    source,
  };
  await save();
  console.log(`submitted ${label}: ${request_id}`);
}
const job = ledger[label]!;
if (job.endpoint !== "fal:" + FAL_EDIT)
  throw Error("Recorded endpoint mismatch");
const fal = falClient();
for (;;) {
  const s = await fal.queue.status(FAL_EDIT, {
    requestId: job.requestId,
    logs: false,
  });
  if (s.status === "COMPLETED") break;
  await new Promise((r) => setTimeout(r, 15_000));
}
let result;
try {
  result = await fal.queue.result(FAL_EDIT, { requestId: job.requestId });
} catch (e) {
  // A rejected request (content checker, validation) completes with an error.
  Object.assign(job, { status: "failed" });
  await save();
  const body = (e as { body?: unknown }).body;
  throw new Error(
    `fal rejected ${label}: ${JSON.stringify(body ?? String(e)).slice(0, 800)}`,
  );
}
const out = (result.data as { video?: { url: string } }).video;
if (!out)
  throw new Error(`no video: ${JSON.stringify(result.data).slice(0, 400)}`);
const file = path.join(outDir, `${label}.mp4`);
const video = await fetch(out.url);
await saveVideo(video, file);
Object.assign(job, { status: "done", video: file, usd: cost });
await save();
console.log(
  `saved ${file} (list $${cost.toFixed(2)}; fal promo prices may be lower)`,
);
