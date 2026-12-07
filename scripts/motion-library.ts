// Browse the CMU motion library on the real character: renders a 2 fps
// overview sheet for every .bvh that lacks one (0.5 s per tile), then writes
// a categorized index.html.
//
// yarn motion:library            # → ../../videos/neural-video-studio/motion-library/index.html
//
// Add clips by downloading .bvh files into ../../assets/animations/cmu/ (see
// docs/MOTION_LIBRARY.md), then rerun.
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { ffmpeg } from "./lib/media";

const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
const library = path.join(assetRoot, "animations/cmu");
// Clips converted from generated video (scripts/smpl_to_bvh.py) live beside CMU.
const generated = path.join(assetRoot, "animations/generated");
const out = path.resolve(process.env.MEDIA_ROOT || "../../videos/neural-video-studio", "motion-library");
const sheets = path.join(out, "cmu-overview");
await mkdir(sheets, { recursive: true });

/** Category from the CMU description; order matters (first match wins). */
export function category(description: string) {
  const d = description.toLowerCase();
  if (/salsa|lambada|charleston|indian|russian|break ?dance|mickey|twist|cabbage|egyptian|^dance$|^unknown$/.test(d))
    return "Social & street dance";
  if (/dance|arabesque|pirouette|jete|glissade|balance on one leg/.test(d)) return "Modern dance";
  if (/jumping jack|squat|side twist|jog|aerobic|hop|jump up and down/.test(d)) return "Fitness & cardio";
  if (/stretch|yoga/.test(d)) return "Stretch & yoga";
  if (/boxing|punch|kick/.test(d)) return "Boxing & kicks";
  if (/march/.test(d)) return "Marching";
  return "Other";
}

const index = await readFile(path.join(library, "cmu-mocap-index-text.txt"), "latin1");
const descriptions = new Map<string, string>();
let subject = "";
for (const line of index.split(/\r?\n/)) {
  const s = /^Subject #\d+ \((.*)\)/.exec(line);
  if (s) subject = s[1]!;
  const m = /^(\d+_\d+)\s+(.*)$/.exec(line);
  // Subject 94's clips are listed as "Unknown"; the subject says Indian dance.
  if (m) descriptions.set(m[1]!, m[2]!.trim() === "Unknown" ? `${subject}` : m[2]!.trim());
}

const bvhIn = async (dir: string) =>
  existsSync(dir) ? (await readdir(dir)).filter((f) => f.endsWith(".bvh")).map((f) => f.slice(0, -4)).sort() : [];
const sources = [
  ...(await bvhIn(generated)).map((clip) => ({ clip, dir: generated, folder: "generated" })),
  ...(await bvhIn(library)).map((clip) => ({ clip, dir: library, folder: "cmu" })),
];
const entries: Array<{ clip: string; seconds: number; description: string; group: string; folder: string }> = [];
for (const { clip, dir: clipDir, folder } of sources) {
  const head = (await readFile(path.join(clipDir, `${clip}.bvh`), "utf8")).slice(0, 400_000);
  const frames = Number(/Frames:\s*(\d+)/.exec(head)?.[1]);
  const frameTime = Number(/Frame Time:\s*([\d.]+)/.exec(head)?.[1]);
  const seconds = frames * frameTime;
  const description =
    folder === "generated" ? `from generated video: ${clip.replace(/[-_]/g, " ")}` : (descriptions.get(clip) ?? "");
  entries.push({ clip, seconds, description, group: folder === "generated" ? "Generated (video-to-motion)" : category(description), folder });
  const sheet = path.join(sheets, `${clip}.png`);
  if (existsSync(sheet)) continue;
  // Long clips: first 60 s only, so a sheet stays readable.
  const count = Math.max(2, Math.floor(Math.min(seconds, 60) * 2) - 1);
  const tmp = path.join(out, ".tmp");
  const r = spawnSync(
    "yarn",
    ["-s", "tsx", "scripts/export-passes.ts", "--mode", "native", "--animation", `animations/${folder}/${clip}.bvh`,
      "--passes", "rgb", "--fps", "2", "--frames", String(count), "--width", "256", "--height", "256",
      "--label", clip, "--output", tmp],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  if (r.status !== 0) {
    console.log(`FAIL ${clip}`);
    continue;
  }
  const dir = r.stdout.trim().split("\n").pop()!;
  const cols = 12;
  ffmpeg(["-y", "-i", path.join(dir, "rgb", "rgb.mp4"), "-vf",
    `scale=160:160,tile=${cols}x${Math.ceil(count / cols)}`, "-frames:v", "1", sheet]);
  await rm(dir, { recursive: true, force: true });
  console.log(`${clip} ${seconds.toFixed(1)} s · ${description}`);
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const groups = [...new Set(entries.map((e) => e.group))].sort();
const html = `<!doctype html><meta charset=utf-8><title>Motion library</title>
<style>body{font:14px system-ui;background:#111;color:#ddd;margin:24px}img{max-width:100%;display:block}small{color:#999;font-weight:normal}
h2{font-size:16px;margin:28px 0 6px}h3{font-size:14px;margin:22px 0 6px}nav a{color:#7dd;margin-right:14px}code{color:#7dd}</style>
<h1>CMU motion library on the instructor rig</h1>
<p>${entries.length} clips. Each tile is 0.5 s (2 fps), left to right, first 60 s. Tile 1 is the T-pose calibration frame: start shots ≥1 s in.
In a shot list: <code>"motion": "animations/FOLDER/CLIP.bvh", "start": SECONDS</code> (folder shown before each clip name). Tile <i>n</i> (from 0) is at <i>n</i>/2 s.</p>
<nav>${groups.map((g) => `<a href="#${encodeURIComponent(g)}">${g} (${entries.filter((e) => e.group === g).length})</a>`).join("")}</nav>
${groups.map((g) => `<h2 id="${encodeURIComponent(g)}">${g}</h2>` + entries.filter((e) => e.group === g).map((e) =>
  `<h3>${e.folder}/${e.clip} <small>${e.seconds.toFixed(1)} s · ${escape(e.description)}</small></h3><img src="cmu-overview/${e.clip}.png" loading="lazy">`).join("")).join("")}`;
await writeFile(path.join(out, "index.html"), html);
console.log(`${entries.length} clips → ${path.join(out, "index.html")}`);
