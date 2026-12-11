import path from "node:path";
import { existsSync } from "node:fs";
import type { Production } from "../../src/timeline/shotList";
import { matchTiming, motionTrace, timingFilter } from "./editTiming";
import { ffmpeg, probe, writeJson } from "./media";
import { addSoundtrack } from "./music";

interface CutShot {
  id: string;
  frames: number;
  previs: string;
  video: string;
}
export async function assembleHosted(
  production: Production,
  shots: CutShot[],
  out: string,
) {
  const output = (shot: CutShot) => shot.video;
  // 4. Assemble: retime each render to its exact cut length. Until every shot is
  // rendered, the previs fills the gaps (a work-in-progress cut, to judge each
  // finished section in context); the final cut needs every render.
  const missing = shots.filter((s) => !existsSync(output(s)));
  const rendered = shots.filter((s) => existsSync(output(s)));
  if (!rendered.length) return;
  const partial = missing.length > 0;
  if (partial)
    console.log(
      `\nprevis stands in for: ${missing.map((s) => s.id).join(", ")}`,
    );
  const source = (s: CutShot) => (existsSync(output(s)) ? output(s) : s.previs);
  const { width, height } = probe(output(rendered[0]!));
  const fps = production.fps;
  const timing = shots.map((s) => {
    if (!existsSync(output(s)))
      return { id: s.id, scale: 1, lag: 0, review: true, placeholder: true };
    return {
      id: s.id,
      ...matchTiming(
        motionTrace(s.previs, fps),
        motionTrace(output(s), fps),
        s.frames,
      ),
    };
  });
  await writeJson(path.join(out, "timing.json"), timing);
  for (const t of timing)
    if (t.review) console.warn(t.id + ": check timing (see timing.json)");
  const filters = shots.map(
    (s, i) =>
      `[${i}:v]${timingFilter(fps, s.frames, timing[i].scale, timing[i].lag)},scale=${width}:${height},setsar=1[v${i}]`,
  );
  const expected = shots.reduce((t, s) => t + s.frames, 0);
  const final = path.join(out, partial ? "work-in-progress.mp4" : "final.mp4");
  ffmpeg([
    "-y",
    ...shots.flatMap((s) => ["-i", source(s)]),
    "-filter_complex",
    `${filters.join(";")};${shots.map((_, i) => `[v${i}]`).join("")}concat=n=${shots.length}:v=1:a=0[out]`,
    "-map",
    "[out]",
    "-r",
    String(fps),
    "-c:v",
    "libx264",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    final,
  ]);
  const got = probe(final).frames;
  if (got !== expected)
    throw new Error(
      `${path.basename(final)} has ${got} frames, expected ${expected}`,
    );
  await addSoundtrack(final, production, expected);
  if (partial) {
    console.log(final);
    return;
  }
  const previsCut = path.join(out, "previs.mp4");
  ffmpeg([
    "-y",
    ...shots.flatMap((s) => ["-i", s.previs]),
    "-filter_complex",
    `${shots.map((s, i) => `[${i}:v]trim=end_frame=${s.frames},setpts=PTS-STARTPTS,scale=${width}:${height},setsar=1[p${i}]`).join(";")};${shots.map((_, i) => `[p${i}]`).join("")}concat=n=${shots.length}:v=1:a=0[out]`,
    "-map",
    "[out]",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    previsCut,
  ]);
  const compare = path.join(out, "final-vs-previs.mp4");
  ffmpeg([
    "-y",
    "-i",
    previsCut,
    "-i",
    final,
    "-filter_complex",
    "[0:v][1:v]vstack=2[v]",
    "-map",
    "[v]",
    "-map",
    "1:a?",
    "-c:a",
    "copy",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    compare,
  ]);
  console.log(final);
  console.log(compare);
}
