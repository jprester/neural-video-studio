// Assemble a production after its GPU session: join each shot's chunks (later
// chunks drop their first 5 frames, which repeat the previous chunk), trim to
// the shot's cut length (after the lead frames that can carry a reference artefact) and concatenate the shots. Also writes a comparison
// with the previs stacked above the neural render.
//
// yarn shots:assemble shots/golden-hour-v1.json
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  CHUNK_OVERLAP,
  chunks,
  cutFrames,
  chunkLabel,
  faceLabel,
  outputNode,
  skipFrames,
  validateProduction,
  type Production,
} from "../src/timeline/shotList";
import { latestOutput } from "./comfy-batch";
import { ffmpeg, probe } from "./lib/media";
import { addSoundtrack } from "./lib/music";

const file = process.argv[2];
if (!file) throw new Error("usage: shots:assemble shots/NAME.json");
const production = validateProduction(JSON.parse(await readFile(file, "utf8")) as Production);
const name = path.basename(file, ".json");
const mediaRoot = path.resolve(process.env.MEDIA_ROOT || "../../videos/neural-video-studio");
const out = path.join(mediaRoot, "productions", name);
const runs = path.join(mediaRoot, "runs");

// Face passes: composite each chunk's waist-up face onto the full-body render.
const manifest = JSON.parse(await readFile(path.join(out, "compile.json"), "utf8")) as {
  shots: Array<{ id: string; passes: string }>;
  faceShots?: Record<string, { passes: string }>;
};
const python = process.env.FACEPASS_PYTHON || ".venv-facepass/bin/python";
const yunet = path.resolve(process.env.ASSET_ROOT || "../../assets", "models/yunet/face_detection_yunet_2023mar.onnx");
async function withFace(shot: (typeof production.shots)[number], chunk: { index: number; start: number }, video: string) {
  if (!shot.facePass) return video;
  const face = await latestOutput(runs, faceLabel(name, shot, chunk.index), "26");
  const fullGt = path.join(manifest.shots.find((s) => s.id === shot.id)!.passes, "ground-truth.json");
  const faceGt = path.join(manifest.faceShots![shot.id]!.passes, "ground-truth.json");
  const tag = createHash("sha1").update(`${video}|${face}`).digest("hex").slice(0, 10);
  const target = path.join(out, "facepass", `${faceLabel(name, shot, chunk.index)}-${tag}.mp4`);
  if (!existsSync(target)) {
    await mkdir(path.dirname(target), { recursive: true });
    const r = spawnSync(python, [
      "scripts/facepass/composite.py", video, fullGt, face, faceGt, target,
      "--yunet", yunet, "--gt-offset", String(chunk.start),
    ], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${shot.id}: face composite failed\n${r.stderr}`);
    console.log(`${shot.id} c${chunk.index + 1}: ${r.stdout.trim().split("\n").slice(0, 2).join("; ")}`);
  }
  return target;
}

const inputs: string[] = [];
const filters: string[] = [];
let n = 0;
for (const [s, shot] of production.shots.entries()) {
  const parts: string[] = [];
  for (const chunk of chunks(shot, production.fps)) {
    const video = await withFace(shot, chunk, await latestOutput(runs, chunkLabel(name, shot, chunk.index), outputNode(shot)));
    inputs.push("-i", video);
    // The first chunk skips the lead frames (reference artefact, see leadFrames).
    const skip = chunk.index === 0 ? skipFrames(shot, production.fps) : CHUNK_OVERLAP;
    filters.push(`[${n}:v]trim=start_frame=${skip},setpts=PTS-STARTPTS,fps=${production.fps},scale=${production.width}:${production.height}[c${n}]`);
    parts.push(`[c${n}]`);
    n++;
  }
  filters.push(
    `${parts.join("")}concat=n=${parts.length}:v=1:a=0,trim=end_frame=${cutFrames(shot, production.fps)},setpts=PTS-STARTPTS[s${s}]`,
  );
}
const shotsOut = production.shots.map((_, s) => `[s${s}]`).join("");
filters.push(`${shotsOut}concat=n=${production.shots.length}:v=1:a=0[out]`);
const final = path.join(out, "final.mp4");
ffmpeg([
  "-y", ...inputs,
  "-filter_complex", filters.join(";"),
  "-map", "[out]", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", final,
]);
const expected = production.shots.reduce((t, s) => t + cutFrames(s, production.fps), 0);
const got = probe(final).frames;
if (got !== expected) throw new Error(`final.mp4 has ${got} frames, expected ${expected}`);
await addSoundtrack(final, production, expected);
// Frame indices where each new shot starts, for scripts/rife/interp.py --cuts.
let at = 0;
const cuts = production.shots.slice(0, -1).map((shot) => (at += cutFrames(shot, production.fps)));
await writeFile(path.join(out, "cuts.txt"), cuts.join(",") + "\n");

const compare = path.join(out, "final-vs-previs.mp4");
ffmpeg([
  "-y", "-i", path.join(out, "previs.mp4"), "-i", final,
  "-filter_complex", "[0:v][1:v]vstack=2[v]", "-map", "[v]", "-map", "1:a?", "-c:a", "copy",
  "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", compare,
]);
console.log(`${expected} frames (${(expected / production.fps).toFixed(1)} s)`);
console.log(final);
console.log(compare);
