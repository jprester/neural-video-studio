// Hosted video editing. See docs/HOSTED_RENDER.md for models and timing.
import { videoEdit } from "./lib/videoEdit";
import { assembleHosted } from "./lib/assembleHosted";
import { hash } from "./lib/media";
import { readdir, copyFile } from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cutFrames,
  hostedPrompt,
  shotCast,
  shotExportArgs,
  validateProduction,
  type Production,
} from "../src/timeline/shotList";
import { ffmpeg, probe, writeJson } from "./lib/media";

import { writeStoryboard } from "./lib/storyboard";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args[0];
if (!file || file.startsWith("--"))
  throw new Error(
    "usage: shots:hosted shots/NAME.json --max-usd N [--only ids] [--dry-run]",
  );
// --storyboard writes the storyboard page and spends nothing. --stills IDS|all
// adds a photo of each chosen shot (Nano Banana 3, ~$0.05 each; needs --max-usd).
const stillsFor = flag("--stills")?.split(",");
const storyboard = args.includes("--storyboard") || !!stillsFor;
const dryRun = args.includes("--dry-run") || storyboard;
const maxUsd = Number(flag("--max-usd") ?? 0);
if ((!dryRun || stillsFor) && !(maxUsd > 0))
  throw new Error("--max-usd required (or --dry-run / --storyboard)");
const edit = videoEdit(
  flag("--model"),
  flag("--provider"),
  flag("--resolution"),
);
const { provider, resolution, endpoint: model } = edit;
if (args.includes("--dry-run") && stillsFor)
  throw Error("--dry-run cannot generate stills");
if (!Number.isFinite(maxUsd)) throw Error("Invalid --max-usd");
const only = flag("--only")?.split(",");

const production = validateProduction(
  JSON.parse(await readFile(file, "utf8")) as Production,
);
if (production.fps < 24) throw new Error("hosted renders need fps >= 24");
if (!production.cast?.length) throw new Error("hosted renders need a cast");
const name = path.basename(file, ".json");
const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
const mediaRoot = path.resolve(
  process.env.MEDIA_ROOT || "../../videos/neural-video-studio",
);
const root = path.join(mediaRoot, "productions", name, "hosted");
const out = path.join(root, provider, edit.name, resolution);
if (only?.some((id) => !production.shots.some((s) => s.id === id)))
  throw Error("Unknown shot in --only");
await mkdir(out, { recursive: true });

const castRoot = path.join(
  assetRoot,
  production.castRoot ?? "images/characters/gpt-image",
);
const characters = (
  JSON.parse(
    await readFile(path.join(castRoot, "characters.json"), "utf8"),
  ) as {
    characters: { id: string; sheet: string; look: string }[];
  }
).characters;
const looks = Object.fromEntries(characters.map((c) => [c.id, c.look]));
const sheet = (id: string) => {
  const c = characters.find((x) => x.id === id);
  if (!c) throw new Error(`cast member ${id} is not in characters.json`);
  return path.join(castRoot, c.sheet);
};

// All adapters use the same authored frames. Pad the encoded clip, never
// stretch the camera path or include out-of-cut poses in framing calculations.
const manifestPath = path.join(out, "hosted.json");
const files = (
  await Promise.all(
    [
      "animation",
      "characters",
      "cinematography",
      "rendering",
      "scenes",
      "engine",
    ].map(async (dir) =>
      (await readdir("src/" + dir, { recursive: true }))
        .filter((f) => f.endsWith(".ts"))
        .map((f) => "src/" + dir + "/" + f),
    ),
  )
)
  .flat()
  .sort();
const renderer = createHash("sha256")
  .update(
    JSON.stringify(
      await Promise.all(
        [...files, "scripts/export-passes.ts", "yarn.lock"].map(hash),
      ),
    ),
  )
  .digest("hex");
const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
const hashFile = (file: string) => hash(path.join(assetRoot, file));
interface HostedShot {
  id: string;
  key: string;
  previs: string;
  frames: number;
  previsFrames: number;
  label: string;
  prompt: string;
  refs: string[];
  refHashes: string[];
  seed?: number;
}
const shots: HostedShot[] = [];
const cache = path.join(root, "inputs");
await mkdir(cache, { recursive: true });
for (const shot of production.shots) {
  const frames = cutFrames(shot, production.fps);
  const previsFrames = edit.inputFrames(frames, production.fps);
  const cast = shotCast(production, shot);
  const refs = [
    ...cast.map(sheet),
    ...(production.look ? [path.join(mediaRoot, production.look)] : []),
  ];
  edit.validate(
    previsFrames / production.fps,
    refs.length,
    production.width,
    production.height,
    production.fps,
  );
  const refHashes = await Promise.all(refs.map(hash));
  const exportArgs = shotExportArgs(production, shot, frames);
  const motions = [
    shot.motion,
    ...(shot.extras ?? []).map((e) => e.motion ?? shot.motion),
  ];
  const key = digest({
    renderer,
    exportArgs,
    motions: await Promise.all(motions.map(hashFile)),
    rig: await hashFile(shot.character ?? production.character),
    revision: shot.revision,
  });
  const base = path.join(cache, key + ".mp4");
  if (!existsSync(base)) {
    console.log(`${shot.id}: rendering previs (${frames} frames)`);
    const r = spawnSync(
      "yarn",
      [
        "-s",
        "tsx",
        "scripts/export-passes.ts",
        ...exportArgs,
        "--passes",
        "rgb",
        "--label",
        `${name}-${shot.id}`,
        "--output",
        path.join(out, "passes"),
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    );
    if (r.status !== 0)
      throw new Error(`${shot.id}: previs export failed\n${r.stdout}`);
    const rgb = path.join(r.stdout.trim().split("\n").pop()!, "rgb", "rgb.mp4");
    if (probe(rgb).frames !== frames) throw Error("Wrong previs length");
    await copyFile(rgb, base);
  }
  const previs =
    previsFrames === frames
      ? base
      : path.join(cache, key + "-" + previsFrames + ".mp4");
  if (!existsSync(previs)) {
    const temp = previs + "." + process.pid + ".mp4";
    ffmpeg([
      "-y",
      "-i",
      base,
      "-vf",
      "tpad=stop_mode=clone:stop=" + (previsFrames - frames),
      "-c:v",
      "libx264",
      "-crf",
      "12",
      "-pix_fmt",
      "yuv420p",
      temp,
    ]);
    if (probe(temp).frames !== previsFrames) throw Error("Wrong padded length");
    await rename(temp, previs);
  }
  const prompt = edit.prompt(hostedPrompt(production, shot, looks));
  const seed =
    provider === "openrouter" ? (shot.seed ?? production.seed ?? 1) : undefined;
  const label =
    name +
    "-" +
    shot.id +
    "-" +
    digest({
      key,
      source: await hash(previs),
      prompt,
      refHashes,
      seed,
      provider,
      model,
      resolution,
    }).slice(0, 24);
  shots.push({
    id: shot.id,
    key,
    previs,
    frames,
    previsFrames,
    label,
    prompt,
    refs,
    refHashes,
    seed,
  });
}
await writeJson(manifestPath, {
  createdAt: new Date().toISOString(),
  production: path.resolve(file),
  provider,
  model,
  resolution,
  shots,
});
console.log(manifestPath);
let perSecond = edit.rate;
if (provider === "openrouter" && !dryRun) {
  const pricing = (await (
    await fetch("https://openrouter.ai/api/v1/videos/models")
  ).json()) as {
    data: { id: string; pricing_skus: Record<string, string> }[];
  };
  const sku = pricing.data.find((m) => m.id === model)?.pricing_skus;
  perSecond =
    Number(sku?.["duration_seconds_" + resolution]) +
    Number(sku?.["input_video_seconds_" + resolution] ?? 0);
  if (!Number.isFinite(perSecond) || perSecond <= 0)
    throw Error("Unknown OpenRouter price");
}
const output = (s: HostedShot) => path.join(out, s.label + ".mp4");
const todo = shots.filter(
  (s) => (!only || only.includes(s.id)) && !existsSync(output(s)),
);
const shotUsd = (s: HostedShot) =>
  edit.estimate(s.previsFrames / production.fps, perSecond);
const total = Number(todo.reduce((t, s) => t + shotUsd(s), 0).toFixed(6));
for (const s of todo)
  console.log(
    `\n${s.id} (${(s.frames / production.fps).toFixed(2)} s, ≈ $${shotUsd(s).toFixed(2)}):\n  ${s.prompt}`,
  );
console.log(
  `\n${todo.length} shot(s) to render with ${model} at ${resolution}${provider === "fal" ? " (list price; fal promos may halve it)" : ""}: ≈ $${total.toFixed(2)}${dryRun ? "" : ` (cap $${maxUsd})`}`,
);
console.log(`previs: ${shots.map((s) => s.previs).join("\n        ")}`);
const stills: Record<string, string> = {};
if (storyboard) {
  await mkdir(path.join(out, "storyboard", "stills"), { recursive: true });
  // Existing stills for the shots as they are now; new ones when asked for.
  const stillJobs = shots.map((s, i) => {
    const shot = production.shots[i]!;
    const prompt = hostedPrompt(production, shot, looks, "still");
    const tag = createHash("sha1")
      .update(JSON.stringify({ key: s.key, prompt, refs: s.refHashes }))
      .digest("hex")
      .slice(0, 8);
    return {
      s,
      prompt,
      file: path.join(out, "storyboard", "stills", `${s.id}-${tag}.png`),
    };
  });
  const wanted = stillJobs.filter(
    (j) =>
      stillsFor &&
      (stillsFor.includes("all") || stillsFor.includes(j.s.id)) &&
      !existsSync(j.file),
  );
  const stillUsd = 0.05 * wanted.length;
  if (wanted.length)
    console.log(
      `\n${wanted.length} still(s) ≈ $${stillUsd.toFixed(2)} (cap $${maxUsd})`,
    );
  if (stillUsd > maxUsd)
    throw new Error(
      `stills estimate $${stillUsd.toFixed(2)} exceeds --max-usd ${maxUsd}`,
    );
  for (const j of wanted) {
    const frame = j.file.replace(/\.png$/, "-previs.png");
    ffmpeg([
      "-y",
      "-i",
      j.s.previs,
      "-vf",
      `select=eq(n\\,${Math.floor(j.s.frames / 2)})`,
      "-frames:v",
      "1",
      frame,
    ]);
    const r = spawnSync(
      "node",
      [
        "--import",
        "tsx",
        "scripts/openrouter-image.ts",
        j.file,
        j.prompt,
        frame,
        ...j.s.refs,
        "--aspect",
        "16:9",
        ...(existsSync(".env") ? ["--env-file", ".env"] : []),
      ],
      { stdio: "inherit" },
    );
    if (r.status !== 0) console.log(`${j.s.id}: still failed (skipped)`);
    // The model may return JPEG data; store a real PNG under the .png name.
    else if (
      (await readFile(j.file)).subarray(0, 2).equals(Buffer.from([0xff, 0xd8]))
    ) {
      ffmpeg(["-y", "-f", "jpeg_pipe", "-i", j.file, j.file + ".tmp.png"]);
      await rename(j.file + ".tmp.png", j.file);
    }
  }
  for (const j of stillJobs) if (existsSync(j.file)) stills[j.s.id] = j.file;
  if (production.look)
    ffmpeg([
      "-y",
      "-i",
      path.join(mediaRoot, production.look),
      "-vf",
      "scale=560:-2",
      "-q:v",
      "3",
      path.join(out, "storyboard", "look.jpg"),
    ]);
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
if (total > maxUsd)
  throw new Error(`estimate $${total.toFixed(2)} exceeds --max-usd ${maxUsd}`);

// 3. Render one shot at a time (openrouter-edit keeps the ledger and collects
// a job that was already submitted).
const envFile = existsSync(".env") ? ["--env-file", ".env"] : [];
for (const s of todo) {
  const [script, ...options] = edit.cli(s.seed ?? 1);
  const r = spawnSync(
    "node",
    [
      "--import",
      "tsx",
      script,
      s.previs,
      out,
      s.label,
      s.prompt,
      ...s.refs,
      ...options,
      "--max-usd",
      String(shotUsd(s)),
      "--resolution",
      resolution,
      ...envFile,
    ],
    { stdio: "inherit" },
  );
  if (r.status !== 0)
    throw new Error(
      `${s.id}: hosted render failed; rerun to retry or collect it`,
    );
}

await assembleHosted(
  production,
  shots.map((s) => ({ ...s, video: output(s) })),
  out,
);
if (!shots.every((s) => existsSync(output(s)))) process.exit(0);
const ledger = JSON.parse(
  await readFile(path.join(out, "ledger.json"), "utf8"),
) as Record<string, { usd?: number }>;
const expected = shots.reduce((t, s) => t + s.frames, 0);
const fps = production.fps;
const spent = shots.reduce((t, s) => t + (ledger[s.label]?.usd ?? 0), 0);
console.log(
  `\n${expected} frames (${(expected / fps).toFixed(1)} s), renders cost $${spent.toFixed(2)}`,
);
