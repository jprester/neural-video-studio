// Render a production with a hosted video-to-video model instead of the GPU pod:
// each shot's previs (exactly its cut length, with any extras) is restyled by
// HappyWan's edit task on OpenRouter, with the cast's character sheets as image
// references. Shots render one at a time; a shot whose previs, prompt and seed
// are unchanged is never sent again. Outputs are retimed to their exact cut
// length (HappyWan can return a few frames short) and cut on the beat with the
// production's music.
//
//   yarn shots:hosted shots/NAME.json --max-usd 4 [--only s01,s02] [--dry-run]
//     [--model alibaba/happywan] [--resolution 720p] [--provider openrouter|fal]
//
// --provider fal sends the same request to HappyWan on fal (scripts/fal-edit.ts).
// A shot rendered through either provider counts as rendered.
//
// --dry-run renders the previs and prints prompts and the estimate, spending nothing.
// Output: ../../videos/neural-video-studio/productions/NAME/hosted/
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cutFrames,
  hostedPrompt,
  neutralWording,
  shotCast,
  shotExportArgs,
  validateProduction,
  type Production,
  type Shot,
} from "../src/timeline/shotList";
import { ffmpeg, probe, writeJson } from "./lib/media";
import { addSoundtrack } from "./lib/music";
import { writeStoryboard } from "./lib/storyboard";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args[0];
if (!file || file.startsWith("--")) throw new Error("usage: shots:hosted shots/NAME.json --max-usd N [--only ids] [--dry-run]");
// --storyboard writes the storyboard page and spends nothing. --stills IDS|all
// adds a photo of each chosen shot (Nano Banana 3, ~$0.05 each; needs --max-usd).
const stillsFor = flag("--stills")?.split(",");
const storyboard = args.includes("--storyboard") || !!stillsFor;
const dryRun = args.includes("--dry-run") || storyboard;
const maxUsd = Number(flag("--max-usd") ?? 0);
if ((!dryRun || stillsFor) && !(maxUsd > 0)) throw new Error("--max-usd required (or --dry-run / --storyboard)");
const MIN_INPUT_SECONDS = 2;
const provider = flag("--provider") ?? "openrouter";
if (provider !== "openrouter" && provider !== "fal") throw new Error("--provider openrouter|fal");
const model = flag("--model") ?? "alibaba/happywan";
// fal's HappyWan edit: list price per second of source and of output.
const FAL_USD: Record<string, number> = { "480p": 0.05, "720p": 0.1, "1080p": 0.2 };
const modelId = (p: string) => (p === "fal" ? "fal:alibaba/happy-wan/edit-video" : model);
const resolution = flag("--resolution") ?? "720p";
const only = flag("--only")?.split(",");

const production = validateProduction(JSON.parse(await readFile(file, "utf8")) as Production);
if (production.fps < 24) throw new Error("hosted renders need fps >= 24 (HappyWan's input minimum)");
if (!production.cast?.length) throw new Error("hosted renders need a cast");
const name = path.basename(file, ".json");
const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
const mediaRoot = path.resolve(process.env.MEDIA_ROOT || "../../videos/neural-video-studio");
const out = path.join(mediaRoot, "productions", name, "hosted");
await mkdir(out, { recursive: true });

const castRoot = path.join(assetRoot, production.castRoot ?? "images/characters/gpt-image");
const characters = (JSON.parse(await readFile(path.join(castRoot, "characters.json"), "utf8")) as {
  characters: { id: string; sheet: string; look: string }[];
}).characters;
const looks = Object.fromEntries(characters.map((c) => [c.id, c.look]));
const sheet = (id: string) => {
  const c = characters.find((x) => x.id === id);
  if (!c) throw new Error(`cast member ${id} is not in characters.json`);
  return path.join(castRoot, c.sheet);
};

// 1. Previs per shot at exactly its cut length (cached by export arguments + motion content).
const manifestPath = path.join(out, "hosted.json");
const previous = existsSync(manifestPath)
  ? (JSON.parse(await readFile(manifestPath, "utf8")) as { shots: { id: string; key: string; previs: string }[] })
  : { shots: [] };
const hashFile = async (f: string) => createHash("sha1").update(await readFile(path.join(assetRoot, f))).digest("hex");
interface HostedShot { id: string; key: string; previs: string; frames: number; previsFrames: number; label: string; labels: string[]; prompt: string; refs: string[]; seed: number }
const shots: HostedShot[] = [];
for (const shot of production.shots) {
  const frames = cutFrames(shot, production.fps);
  // fal takes at least 2 s of input video: a shorter cut (one bar) renders its
  // previs a little longer and the extra frames are trimmed at assembly.
  const previsFrames = Math.max(frames, Math.ceil(MIN_INPUT_SECONDS * production.fps));
  const exportArgs = shotExportArgs(production, shot, previsFrames);
  const motions = [shot.motion, ...(shot.extras ?? []).map((e) => e.motion ?? shot.motion)];
  const key = JSON.stringify({ exportArgs, motions: await Promise.all(motions.map(hashFile)), ...(shot.revision ? { revision: shot.revision } : {}) });
  const cached = previous.shots.find((s) => s.id === shot.id && s.key === key && existsSync(s.previs));
  let previs: string;
  if (cached) previs = cached.previs;
  else {
    console.log(`${shot.id}: rendering previs (${previsFrames} frames)`);
    const r = spawnSync(
      "yarn",
      ["-s", "tsx", "scripts/export-passes.ts", ...exportArgs, "--passes", "rgb", "--label", `${name}-${shot.id}`,
        "--output", path.join(out, "passes")],
      { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    );
    if (r.status !== 0) throw new Error(`${shot.id}: previs export failed\n${r.stdout}`);
    previs = path.join(r.stdout.trim().split("\n").pop()!, "rgb", "rgb.mp4");
  }
  const cast = shotCast(production, shot);
  const prompt = hostedPrompt(production, shot, looks);
  const refs = [...cast.map(sheet), ...(production.look ? [path.join(mediaRoot, production.look)] : [])];
  if (production.look && !existsSync(refs.at(-1)!)) throw new Error(`missing look image ${production.look}`);
  const lookHash = production.look ? createHash("sha1").update(await readFile(refs.at(-1)!)).digest("hex") : "";
  const seed = shot.seed ?? production.seed ?? 1;
  // The label changes whenever anything sent to the model changes, so an edited
  // shot renders again while unchanged shots are collected from the ledger.
  // OpenRouter labels keep their original form (model = the OpenRouter id).
  // fal's content checker gets neutral fitness wording (OpenRouter prompts are unchanged).
  const promptFor = (p: string) => (p === "fal" ? neutralWording(prompt) : prompt);
  const labelFor = (p: string) => {
    const m = modelId(p);
    return `${name}-${shot.id}-${createHash("sha1").update(JSON.stringify({ key, prompt: promptFor(p), cast, seed, model: m, resolution, ...(lookHash ? { lookHash } : {}) })).digest("hex").slice(0, 8)}`;
  };
  const others = ["openrouter", "fal"].filter((p) => p !== provider).map(labelFor);
  shots.push({ id: shot.id, key, previs, frames, previsFrames, label: labelFor(provider), labels: [labelFor(provider), ...others], prompt: promptFor(provider), refs, seed });
}
await writeJson(manifestPath, { createdAt: new Date().toISOString(), production: path.resolve(file), model, resolution, shots });

// 2. Estimate: billed per started second of input plus output.
const pricing = provider === "fal" ? undefined : ((await (await fetch("https://openrouter.ai/api/v1/videos/models")).json()) as {
  data: { id: string; pricing_skus: Record<string, string> }[];
}).data.find((m) => m.id === model)?.pricing_skus;
const perSecond = provider === "fal"
  ? 2 * (FAL_USD[resolution] ?? NaN)
  : Number(pricing?.[`duration_seconds_${resolution}`]) + Number(pricing?.[`input_video_seconds_${resolution}`] ?? 0);
if (!Number.isFinite(perSecond)) throw new Error(`no ${resolution} price for ${modelId(provider)}`);
// A shot's render: from this provider, else from the other one.
const output = (s: HostedShot) =>
  s.labels.map((l) => path.join(out, `${l}.mp4`)).find((f) => existsSync(f)) ?? path.join(out, `${s.label}.mp4`);
const todo = shots.filter((s) => (!only || only.includes(s.id)) && !existsSync(output(s)));
const shotUsd = (s: HostedShot) => Math.ceil(s.previsFrames / production.fps) * perSecond;
const total = todo.reduce((t, s) => t + shotUsd(s), 0);
for (const s of todo) console.log(`\n${s.id} (${(s.frames / production.fps).toFixed(2)} s, ≈ $${shotUsd(s).toFixed(2)}):\n  ${s.prompt}`);
console.log(`\n${todo.length} shot(s) to render with ${modelId(provider)} at ${resolution}${provider === "fal" ? " (list price; fal promos may halve it)" : ""}: ≈ $${total.toFixed(2)}${dryRun ? "" : ` (cap $${maxUsd})`}`);
console.log(`previs: ${shots.map((s) => s.previs).join("\n        ")}`);
const stills: Record<string, string> = {};
if (storyboard) {
  await mkdir(path.join(out, "storyboard", "stills"), { recursive: true });
  // Existing stills for the shots as they are now; new ones when asked for.
  const stillJobs = shots.map((s, i) => {
    const shot = production.shots[i]!;
    const prompt = hostedPrompt(production, shot, looks, "still");
    const tag = createHash("sha1").update(JSON.stringify({ key: s.key, prompt, refs: s.refs })).digest("hex").slice(0, 8);
    return { s, prompt, file: path.join(out, "storyboard", "stills", `${s.id}-${tag}.png`) };
  });
  const wanted = stillJobs.filter((j) => stillsFor && (stillsFor.includes("all") || stillsFor.includes(j.s.id)) && !existsSync(j.file));
  const stillUsd = 0.05 * wanted.length;
  if (wanted.length) console.log(`\n${wanted.length} still(s) ≈ $${stillUsd.toFixed(2)} (cap $${maxUsd})`);
  if (stillUsd > maxUsd) throw new Error(`stills estimate $${stillUsd.toFixed(2)} exceeds --max-usd ${maxUsd}`);
  for (const j of wanted) {
    const frame = j.file.replace(/\.png$/, "-previs.png");
    ffmpeg(["-y", "-i", j.s.previs, "-vf", `select=eq(n\\,${Math.floor(j.s.frames / 2)})`, "-frames:v", "1", frame]);
    const r = spawnSync(
      "node",
      ["--import", "tsx", "scripts/openrouter-image.ts", j.file, j.prompt, frame, ...j.s.refs, "--aspect", "16:9",
        ...(existsSync(".env") ? ["--env-file", ".env"] : [])],
      { stdio: "inherit" },
    );
    if (r.status !== 0) console.log(`${j.s.id}: still failed (skipped)`);
    // The model may return JPEG data; store a real PNG under the .png name.
    else if ((await readFile(j.file)).subarray(0, 2).equals(Buffer.from([0xff, 0xd8]))) {
      ffmpeg(["-y", "-f", "jpeg_pipe", "-i", j.file, j.file + ".tmp.png"]);
      await rename(j.file + ".tmp.png", j.file);
    }
  }
  for (const j of stillJobs) if (existsSync(j.file)) stills[j.s.id] = j.file;
  if (production.look)
    ffmpeg(["-y", "-i", path.join(mediaRoot, production.look), "-vf", "scale=560:-2", "-q:v", "3", path.join(out, "storyboard", "look.jpg")]);
  let at = 0;
  const page = await writeStoryboard(
    production,
    name,
    out,
    shots.map((s, i) => {
      const shot = production.shots[i]!;
      const entry = {
        shot,
        startFrame: at,
        frames: s.frames,
        previs: s.previs,
        cast: shotCast(production, shot),
        prompt: s.prompt,
        usd: shotUsd(s),
        still: stills[s.id],
      };
      at += s.frames;
      return entry;
    }),
  );
  console.log(`storyboard: ${page}`);
}
if (dryRun) process.exit(0);
if (total > maxUsd) throw new Error(`estimate $${total.toFixed(2)} exceeds --max-usd ${maxUsd}`);

// 3. Render one shot at a time (openrouter-edit keeps the ledger and collects
// a job that was already submitted).
const envFile = existsSync(".env") ? ["--env-file", ".env"] : [];
for (const s of todo) {
  const r = spawnSync(
    "node",
    provider === "fal"
      ? ["--import", "tsx", "scripts/fal-edit.ts", s.previs, out, s.label, s.prompt, ...s.refs,
        "--max-usd", (shotUsd(s) * 1.05).toFixed(2), "--resolution", resolution, ...envFile]
      : ["--import", "tsx", "scripts/openrouter-edit.ts", s.previs, out, s.label, s.prompt, ...s.refs,
        "--max-usd", (shotUsd(s) * 1.05).toFixed(2), "--model", model, "--resolution", resolution, "--seed", String(s.seed), ...envFile],
    { stdio: "inherit" },
  );
  if (r.status !== 0) throw new Error(`${s.id}: hosted render failed; rerun to retry or collect it`);
}

// 4. Assemble: retime each render to its exact cut length. Until every shot is
// rendered, the previs fills the gaps (a work-in-progress cut, to judge each
// finished section in context); the final cut needs every render.
const missing = shots.filter((s) => !existsSync(output(s)));
const rendered = shots.filter((s) => existsSync(output(s)));
if (!rendered.length) process.exit(0);
const partial = missing.length > 0;
if (partial) console.log(`\nprevis stands in for: ${missing.map((s) => s.id).join(", ")}`);
const source = (s: HostedShot) => (existsSync(output(s)) ? output(s) : s.previs);
const { width, height } = probe(output(rendered[0]!));
const fps = production.fps;
const filters = shots.map((s, i) => {
  const got = probe(source(s)).frames ?? s.frames;
  // Stretch the clip over its slot, then pin the exact frame count.
  // A render spans the whole previs (previsFrames); its first `frames` are the cut.
  return `[${i}:v]setpts=N*${s.previsFrames / got}/(${fps}*TB),fps=${fps}:round=near,scale=${width}:${height},setsar=1,` +
    `tpad=stop_mode=clone:stop=${s.frames},trim=end_frame=${s.frames},setpts=PTS-STARTPTS[v${i}]`;
});
const expected = shots.reduce((t, s) => t + s.frames, 0);
const final = path.join(out, partial ? "work-in-progress.mp4" : "final.mp4");
ffmpeg([
  "-y", ...shots.flatMap((s) => ["-i", source(s)]),
  "-filter_complex", `${filters.join(";")};${shots.map((_, i) => `[v${i}]`).join("")}concat=n=${shots.length}:v=1:a=0[out]`,
  "-map", "[out]", "-r", String(fps), "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", final,
]);
const got = probe(final).frames;
if (got !== expected) throw new Error(`${path.basename(final)} has ${got} frames, expected ${expected}`);
await addSoundtrack(final, production, expected);
if (partial) {
  console.log(final);
  process.exit(0);
}
const previsCut = path.join(out, "previs.mp4");
ffmpeg([
  "-y", ...shots.flatMap((s) => ["-i", s.previs]),
  "-filter_complex", `${shots.map((s, i) => `[${i}:v]trim=end_frame=${s.frames},setpts=PTS-STARTPTS,scale=${width}:${height},setsar=1[p${i}]`).join(";")};${shots.map((_, i) => `[p${i}]`).join("")}concat=n=${shots.length}:v=1:a=0[out]`,
  "-map", "[out]", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", previsCut,
]);
const compare = path.join(out, "final-vs-previs.mp4");
ffmpeg([
  "-y", "-i", previsCut, "-i", final,
  "-filter_complex", "[0:v][1:v]vstack=2[v]", "-map", "[v]", "-map", "1:a?", "-c:a", "copy",
  "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", compare,
]);
const ledger = JSON.parse(await readFile(path.join(out, "ledger.json"), "utf8")) as Record<string, { usd?: number }>;
const spent = shots.reduce((t, s) => t + (s.labels.map((l) => ledger[l]?.usd).find((u) => u !== undefined) ?? 0), 0);
console.log(`\n${expected} frames (${(expected / fps).toFixed(1)} s), renders cost $${spent.toFixed(2)}`);
console.log(final);
console.log(compare);
