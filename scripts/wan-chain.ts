// One long image-to-video take built from chained Wan 2.1 i2v clips: each
// segment starts from the previous segment's last frame, with its own prompt.
//   COMFY_TOKEN=... yarn -s tsx scripts/wan-chain.ts shots/NAME.wan.json --server URL [--from N] [--to N]
// Plan: { "name", "start": image under the media root, "subject", "style",
//   "frames" (4n+1), "width", "height", "seed", "segments": [prompt, ...] }.
// Segments already rendered are kept (delete one to redo it, and the ones after
// it); --from N redoes N and every later segment. Writes productions/NAME/segNN.mp4, segNN-last.png and
// final.mp4 + cuts.txt (segment joins) for post.sh.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { comfyClient, outputFiles, type Workflow } from "../src/providers/comfy.server";

const mediaRoot = path.resolve("../../videos/neural-video-studio");
const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const file = args[0], server = opt("--server");
if (!file || !server) throw new Error("usage: wan-chain.ts PLAN.json --server URL [--from N] [--to N]");
const plan = JSON.parse(readFileSync(file, "utf8")) as {
  name: string; start: string; subject: string; style: string;
  frames: number; width: number; height: number; seed: number; segments: string[];
};
if ((plan.frames - 1) % 4) throw new Error("frames must be 4n+1");
const dir = path.join(mediaRoot, "productions", plan.name);
mkdirSync(dir, { recursive: true });
const seg = (i: number) => path.join(dir, `seg${String(i + 1).padStart(2, "0")}`);
// --from N redoes N and every later segment (each is chained to the one before).
const redoFrom = opt("--from") ? Number(opt("--from")) - 1 : Infinity;
const to = Number(opt("--to") ?? plan.segments.length);
const comfy = comfyClient(server);
const base = JSON.parse(readFileSync("workflows/wan21-i2v.api.json", "utf8")) as Workflow;
const log = (m: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);
const ff = (...a: string[]) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...a]);

for (let i = 0; i < to; i++) {
  if (i < redoFrom && existsSync(`${seg(i)}.mp4`)) continue;
  const start = i === 0 ? path.join(mediaRoot, plan.start) : `${seg(i - 1)}-last.png`;
  const image = await comfy.upload(start);
  const w = structuredClone(base) as any;
  w["1"].inputs.image = image;
  w["6"].inputs.text = `${plan.subject} ${plan.segments[i]} ${plan.style}`;
  Object.assign(w["11"].inputs, { width: plan.width, height: plan.height, length: plan.frames });
  w["12"].inputs.seed = plan.seed + i;
  w["15"].inputs.filename_prefix = `nvs/${plan.name}/seg${i + 1}`;
  const t0 = Date.now();
  const id = await comfy.queue(w);
  log(`[${i + 1}/${plan.segments.length}] queued ${id}`);
  const entry = await comfy.wait(id, 30 * 60_000);
  if (entry.status.status_str === "error") throw new Error(`segment ${i + 1} FAILED: ${JSON.stringify(entry.status.messages).slice(-600)}`);
  const out = outputFiles(entry.outputs).find((f) => /\.mp4$/.test(f.filename));
  if (!out) throw new Error(`segment ${i + 1}: no video output`);
  await comfy.download(out, `${seg(i)}.mp4`);
  // The last frame seeds the next segment.
  ff("-sseof", "-0.2", "-i", `${seg(i)}.mp4`, "-update", "1", "-q:v", "1", `${seg(i)}-last.png`);
  log(`[${i + 1}/${plan.segments.length}] done in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
}

// Join: each later segment's first frame repeats the previous last frame.
const n = Math.min(to, plan.segments.length);
const parts = Array.from({ length: n }, (_, i) => `${seg(i)}.mp4`).filter(existsSync);
const filters = parts.map((_, i) => `[${i}:v]${i ? "trim=start_frame=1," : ""}setpts=PTS-STARTPTS,fps=16[v${i}]`);
ff(...parts.flatMap((p) => ["-i", p]), "-filter_complex",
  `${filters.join(";")};${parts.map((_, i) => `[v${i}]`).join("")}concat=n=${parts.length}:v=1[out]`,
  "-map", "[out]", "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", path.join(dir, "final.mp4"));
const cuts = parts.slice(1).map((_, i) => plan.frames + i * (plan.frames - 1));
writeFileSync(path.join(dir, "cuts.txt"), cuts.join(","));
log(`joined ${parts.length} segments -> ${path.join(dir, "final.mp4")}`);
