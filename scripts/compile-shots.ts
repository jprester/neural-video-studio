// Compile a production shot list into everything a GPU session needs:
// control passes per shot (reused when a shot is unchanged), Wan-sized chunks
// of the driving and mask videos, a previs cut of the whole routine, and a
// comfy:batch session plan (chunk 1 animates, later chunks extend from the
// previous chunk's output).
//
// yarn shots:compile shots/golden-hour-v1.json [--gpu-price 2.69]
//
// Output: ../../videos/neural-video-studio/productions/<name>/
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { addSoundtrack } from "./lib/music";
import { latestOutput } from "./comfy-batch";
import {
  CHUNK_FRAMES,
  chunks,
  cutFrames,
  estimateGpu,
  multiView,
  promptFor,
  shotExportArgs,
  validateProduction,
  leadFrames,
  faceLabel,
  faceShot,
  chunkLabel,
  i2vFrames,
  outputNode,
  totalCutFrames,
  FRAMED_VIEWS,
  FRAMING_CROP,
  type Production,
  type Shot,
  type ViewName,
} from "../src/timeline/shotList";
import { ffmpeg, probe, writeJson } from "./lib/media";

const [file, ...rest] = process.argv.slice(2);
if (!file) throw new Error("usage: shots:compile shots/NAME.json [--gpu-price N]");
const priceIndex = rest.indexOf("--gpu-price");
const gpuPrice = priceIndex >= 0 ? Number(rest[priceIndex + 1]) : 2.69;
const production = validateProduction(JSON.parse(await readFile(file, "utf8")) as Production);
const name = path.basename(file, ".json");
const mediaRoot = path.resolve(process.env.MEDIA_ROOT || "../../videos/neural-video-studio");
const out = path.join(mediaRoot, "productions", name);
await mkdir(path.join(out, "chunks"), { recursive: true });

for (const view of [
  ...Object.values(production.performer.reference),
  ...Object.values(production.performer.referenceMedium ?? {}),
  ...production.shots.flatMap((s) => Object.values(s.reference ?? {})),
])
  if (!existsSync(path.join(mediaRoot, view))) throw new Error(`Missing reference ${view}`);

const manifestPath = path.join(out, "compile.json");
const previous = existsSync(manifestPath)
  ? (JSON.parse(await readFile(manifestPath, "utf8")) as {
      shots: Array<{ id: string; key: string; passes: string }>;
      faceShots?: Record<string, { id: string; key: string; passes: string }>;
    })
  : { shots: [] };
const previousPasses = [...previous.shots, ...Object.values(previous.faceShots ?? {})];

interface CompiledChunk { index: number; start: number; rgb: string; mask: string }
interface CompiledShot { id: string; key: string; passes: string; chunks: CompiledChunk[] }
const shots: CompiledShot[] = [];
/** Face passes (waist-up renders of facePass shots), keyed by shot id. */
const faceShots: Record<string, CompiledShot> = {};
const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
async function compileShot(shot: Shot, id: string): Promise<CompiledShot> {
  const args = shotExportArgs(production, shot);
  // The key also hashes the motion file, so re-converted motion (same path,
  // new content) re-exports the shot instead of reusing stale passes.
  const motionHash = createHash("sha1").update(await readFile(path.join(assetRoot, shot.motion))).digest("hex");
  const key = JSON.stringify({ args, motionHash });
  const cached = previousPasses.find((s) => s.id === id && s.key === key);
  let passes: string;
  if (cached && existsSync(path.join(cached.passes, "scail", "driving.mp4"))) {
    passes = cached.passes;
    console.log(`${id}: unchanged, reusing passes`);
  } else {
    console.log(`${id}: exporting passes`);
    const r = spawnSync(
      "yarn",
      ["-s", "tsx", "scripts/export-passes.ts", ...args, "--passes", "rgb,mask,depth",
        "--label", `${name}-${id}`, "--output", path.join(out, "passes")],
      { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    );
    if (r.status !== 0) throw new Error(`${id}: export failed\n${r.stdout}`);
    passes = r.stdout.trim().split("\n").pop()!;
  }
  const shotChunks: CompiledChunk[] = [];
  for (const chunk of chunks(shot, production.fps)) {
    const files: Record<"rgb" | "mask", string> = { rgb: "", mask: "" };
    for (const [kind, source] of [["rgb", "driving.mp4"], ["mask", "driving_mask_e2e.mp4"]] as const) {
      const target = path.join(out, "chunks", `${id}-c${chunk.index + 1}-${kind}.mp4`);
      ffmpeg([
        "-y", "-i", path.join(passes, "scail", source),
        "-vf", `trim=start_frame=${chunk.start}:end_frame=${chunk.start + CHUNK_FRAMES},setpts=PTS-STARTPTS`,
        "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", target,
      ]);
      if (probe(target).frames !== CHUNK_FRAMES) throw new Error(`${target}: wrong frame count`);
      files[kind] = target;
    }
    shotChunks.push({ ...chunk, ...files });
  }
  return { id, key, passes, chunks: shotChunks };
}
for (const shot of production.shots) {
  shots.push(await compileShot(shot, shot.id));
  if (shot.facePass) faceShots[shot.id] = await compileShot(faceShot(shot), `${shot.id}-face`);
}

// Previs: every shot's RGB render trimmed to its cut (after the lead frames), back to back.
const previs = path.join(out, "previs.mp4");
ffmpeg([
  "-y",
  ...shots.flatMap((s) => ["-i", path.join(s.passes, "rgb", "rgb.mp4")]),
  "-filter_complex",
  production.shots
    .map((shot, i) => `[${i}]trim=start_frame=${leadFrames(shot, production.fps)}:end_frame=${leadFrames(shot, production.fps) + cutFrames(shot, production.fps)},setpts=PTS-STARTPTS[v${i}]`)
    .join(";") +
    `;${production.shots.map((_, i) => `[v${i}]`).join("")}concat=n=${shots.length}:v=1:a=0`,
  "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", previs,
]);
await addSoundtrack(previs, production, totalCutFrames(production));

// GPU session plan for comfy:batch.
const mv = multiView(production);
const ref = production.performer.reference;
// SCAIL-2 takes framing from the reference images, so medium shots get
// waist-up references: given ones, else auto-cropped from the full-body set.
// Close-ups get chest-up crops the same way.
const framedRefs: Record<string, Partial<Record<ViewName, string>>> = {};
for (const framing of ["medium", "closeup"] as const) {
  if (!production.shots.some((s) => s.framing === framing || (framing === "medium" && s.facePass))) continue;
  await mkdir(path.join(out, "refs"), { recursive: true });
  const refs: Partial<Record<ViewName, string>> = (framedRefs[framing] = {});
  for (const view of FRAMED_VIEWS) {
    const source = ref[view];
    if (!source) continue;
    const given = framing === "medium" ? production.performer.referenceMedium?.[view] : undefined;
    if (given) {
      refs[view] = path.join(mediaRoot, given);
      continue;
    }
    const target = path.join(out, "refs", `${view}-${framing}.png`);
    ffmpeg(["-y", "-i", path.join(mediaRoot, source), "-vf", `${FRAMING_CROP[framing]},scale=${production.width}:${production.height}:flags=lanczos`, target]);
    refs[view] = target;
  }
}
function referencesFor(shot: Shot) {
  const view = (v: ViewName) =>
    (shot.reference?.[v] && path.join(mediaRoot, shot.reference[v]!)) ||
    (shot.framing && framedRefs[shot.framing]?.[v]) ||
    path.join(mediaRoot, ref[v]!);
  const r: Record<string, string> = { "5.inputs.image": view("front") };
  if (mv) {
    r["40.inputs.image"] = view("side");
    r["41.inputs.image"] = view("back");
    r["42.inputs.image"] = view("closeup");
  }
  return r;
}
// Reused shots must already have a render; i2v shots need their start frame.
for (const shot of production.shots) {
  if (shot.reuse)
    for (const chunk of chunks(shot, production.fps))
      await latestOutput(path.join(mediaRoot, "runs"), chunkLabel(name, shot, chunk.index), outputNode(shot));
  if (shot.renderer === "i2v" && !(shot.startImage && existsSync(path.join(mediaRoot, shot.startImage))))
    throw new Error(`${shot.id}: i2v needs an existing startImage`);
}
interface SessionJob {
  label: string;
  workflow: string;
  upload: Record<string, string>;
  set: Record<string, string | number>;
  previous?: { binding: string; job: string; node: string };
}
const jobs = production.shots.flatMap((shot, i): SessionJob[] =>
  shot.reuse ? [] : shot.renderer === "i2v" ? [{
    label: chunkLabel(name, shot, 0),
    workflow: "workflows/wan21-i2v.api.json",
    upload: { "1.inputs.image": path.join(mediaRoot, shot.startImage!) },
    set: {
      "6.inputs.text": promptFor(production, shot),
      "12.inputs.seed": shot.seed ?? production.seed ?? 1,
      "11.inputs.width": production.width,
      "11.inputs.height": production.height,
      "11.inputs.length": i2vFrames(shot, production.fps),
    },
  }] :
  shots[i]!.chunks.map((chunk) => {
    const label = chunkLabel(name, shot, chunk.index);
    const first = chunk.index === 0;
    return {
      label,
      workflow: `workflows/scail2-${first ? "animate" : "extend"}${mv ? "-multiview" : ""}.api.json`,
      upload: { "1.inputs.file": chunk.rgb, "3.inputs.file": chunk.mask, ...referencesFor(shot) },
      set: {
        "11.inputs.text": promptFor(production, shot),
        "23.inputs.noise_seed": shot.seed ?? production.seed ?? 1,
        "20.inputs.width": production.width,
        "20.inputs.height": production.height,
      },
      ...(first
        ? {}
        : { previous: { binding: "30.inputs.file", job: `${name}-${shot.id}-c${chunk.index}`, node: "26" } }),
    };
  }),
);
// Face passes: the same skeleton framed waist-up, with waist-up references.
for (const shot of production.shots) {
  if (!shot.facePass) continue;
  const face = faceShot(shot);
  for (const chunk of faceShots[shot.id]!.chunks) {
    const first = chunk.index === 0;
    jobs.push({
      label: faceLabel(name, shot, chunk.index),
      workflow: `workflows/scail2-${first ? "animate" : "extend"}${mv ? "-multiview" : ""}.api.json`,
      upload: { "1.inputs.file": chunk.rgb, "3.inputs.file": chunk.mask, ...referencesFor(face) },
      set: {
        "11.inputs.text": promptFor(production, face),
        "23.inputs.noise_seed": shot.seed ?? production.seed ?? 1,
        "20.inputs.width": production.width,
        "20.inputs.height": production.height,
      },
      ...(first ? {} : { previous: { binding: "30.inputs.file", job: faceLabel(name, shot, chunk.index - 1), node: "26" } }),
    });
  }
}
const estimate = estimateGpu(production, gpuPrice);
await writeJson(path.join(out, "session.json"), {
  session: `${production.title}: ${jobs.length} jobs`,
  estimate,
  gpuPrice,
  timeoutMin: 20,
  jobs,
});
await writeJson(manifestPath, {
  createdAt: new Date().toISOString(),
  production: path.resolve(file),
  shots,
  faceShots,
  previs,
  estimate,
});
console.log(
  `\n${shots.length} shots, ${jobs.length} chunks · est. GPU ${(estimate.seconds / 60).toFixed(0)} min ≈ $${estimate.usd.toFixed(2)}`,
);
console.log(`previs:  ${previs}`);
console.log(`session: ${path.join(out, "session.json")}`);
console.log(`run:     yarn comfy:batch ${path.join(out, "session.json")} --server URL`);
console.log(`then:    yarn shots:assemble ${file}`);
