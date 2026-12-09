// A production's storyboard: one card per shot with its timing on the music,
// framing, camera and cast, the action, and three previs frames (start,
// middle, end). Written as a self-contained HTML page next to its images.
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { barSeconds, type Production, type Shot } from "../../src/timeline/shotList";
import { DEFAULT_AMOUNT } from "../../src/cinematography/moves";
import { ffmpeg } from "./media";

export interface StoryboardShot {
  shot: Shot;
  startFrame: number;
  frames: number;
  previs: string;
  cast: string[];
  prompt: string;
  usd: number;
  /** A photo of the shot (storyboard still), if one was made. */
  still?: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;

/** The section of the song a bar falls in (production `sections`, in bars). */
export function sectionAt(p: Production, bar: number) {
  return p.sections?.find((s) => bar >= s.from && bar < s.to);
}

export function cameraLabel(shot: Shot) {
  const path = shot.camera ?? "static";
  const amount = shot.cameraAmount ?? (path === "orbit" ? (shot.orbitDegrees ?? 30) : DEFAULT_AMOUNT[path]);
  const unit = { static: "", orbit: "°", push: "", pull: "", crane: "°", truck: " m" }[path];
  const size = path === "static" ? "" : path === "push" || path === "pull" ? ` ${Math.round(amount * 100)}%` : ` ${amount}${unit}`;
  const window =
    (shot.cameraFrom ?? 0) > 0 || (shot.cameraTo ?? 1) < 1
      ? ` (${Math.round((shot.cameraFrom ?? 0) * 100)}–${Math.round((shot.cameraTo ?? 1) * 100)}% of shot)`
      : "";
  return `${path}${size}${window}${shot.lens ? ` · ${shot.lens} mm` : ""}`;
}

export async function writeStoryboard(p: Production, name: string, out: string, shots: StoryboardShot[]) {
  const dir = path.join(out, "storyboard");
  await mkdir(dir, { recursive: true });
  const fps = p.fps;
  const bar = p.music ? barSeconds(p) : 0;
  const cards: string[] = [];
  for (const [i, s] of shots.entries()) {
    const thumbs = [0, Math.floor(s.frames / 2), s.frames - 1].map((f, k) => {
      const file = `${s.shot.id}-${k}.jpg`;
      ffmpeg(["-y", "-i", s.previs, "-vf", `select=eq(n\\,${f}),scale=480:-2`, "-frames:v", "1", "-q:v", "3", path.join(dir, file)]);
      return file;
    });
    const start = s.startFrame / fps;
    const end = (s.startFrame + s.frames) / fps;
    const bars = bar ? `bars ${(start / bar).toFixed(0)}–${(end / bar).toFixed(0)}` : "";
    const section = bar ? sectionAt(p, Math.round(start / bar)) : undefined;
    cards.push(`<article class="shot${section?.kind === "break" ? " break" : ""}">
  <header><span class="n">${i + 1}</span><h2>${esc(s.shot.id)}</h2>
    <span class="time">${clock(start)}–${clock(end)} · ${(s.frames / fps).toFixed(1)} s${bars ? ` · ${bars}` : ""}</span>
    ${section ? `<span class="tag">${esc(section.label)}</span>` : ""}</header>
  ${s.still ? `<img class="still" src="stills/${path.basename(s.still)}" alt="">` : ""}
  <div class="frames">${thumbs.map((t) => `<img src="${t}" alt="">`).join("")}</div>
  <dl>
    <dt>Framing</dt><dd>${s.shot.framing ?? "full"}</dd>
    <dt>Camera</dt><dd>${esc(cameraLabel(s.shot))}</dd>
    <dt>Cast</dt><dd>${esc(s.cast.join(", "))}</dd>
    <dt>Motion</dt><dd>${esc(path.basename(s.shot.motion, ".bvh"))}${s.shot.speed && s.shot.speed !== 1 ? ` × ${s.shot.speed}` : ""}</dd>
    <dt>Action</dt><dd>${esc(s.shot.action)}</dd>
    <dt>Render</dt><dd>≈ $${s.usd.toFixed(2)}</dd>
  </dl>
  <details><summary>Prompt</summary><p>${esc(s.prompt)}</p></details>
</article>`);
  }
  const total = shots.reduce((t, s) => t + s.usd, 0);
  const seconds = shots.reduce((t, s) => t + s.frames, 0) / fps;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(p.title)} · storyboard</title>
<style>
  body { font: 15px/1.45 system-ui, sans-serif; margin: 0; background: #f4f2ee; color: #222; }
  main { max-width: 1560px; margin: 0 auto; padding: 24px; }
  h1 { font-size: 22px; margin: 0 0 4px; } .sub { color: #666; margin: 0 0 20px; }
  .look { display: flex; gap: 16px; align-items: center; margin-bottom: 20px; } .look img { width: 280px; border-radius: 6px; }
  .shot { background: #fff; border-radius: 8px; padding: 14px 16px; margin-bottom: 14px; box-shadow: 0 1px 3px #0001; border-left: 5px solid #d24b3a; }
  .shot.break { border-left-color: #4a7fb0; }
  header { display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap; }
  .n { font-weight: 700; color: #999; } h2 { font-size: 17px; margin: 0; } .time { color: #666; }
  .tag { background: #eee; border-radius: 10px; padding: 1px 9px; font-size: 13px; }
  .frames { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 10px 0; } .frames img { width: 100%; border-radius: 4px; }
  .still { width: 100%; max-width: 1100px; display: block; margin: 10px 0 0; border-radius: 6px; }
  dl { display: grid; grid-template-columns: 90px 1fr; gap: 2px 12px; margin: 0; } dt { color: #888; }
  details { margin-top: 8px; color: #555; font-size: 13px; }
</style></head><body><main>
<h1>${esc(p.title)}</h1>
<p class="sub">${shots.length} shots · ${seconds.toFixed(1)} s · cast ${esc((p.cast ?? []).join(", "))} · render ≈ $${total.toFixed(2)}
${p.music ? ` · ${esc(path.basename(p.music.file))} at ${p.music.bpm} bpm (red: beat, blue: break)` : ""}</p>
${p.look ? `<div class="look"><img src="look.jpg" alt=""><span>Look image: the room, light and colours of every shot.</span></div>` : ""}
${cards.join("\n")}
</main></body></html>
`;
  const file = path.join(dir, "index.html");
  await writeFile(file, html);
  return file;
}
