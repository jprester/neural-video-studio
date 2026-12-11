// Lay a production's soundtrack under a rendered video (in place): the video's
// frame 0 plays the music at `music.start`; a short fade ends the cut.
import path from "node:path";
import { rename } from "node:fs/promises";
import type { Production } from "../../src/timeline/shotList";
import { ffmpeg } from "./media";

export async function addSoundtrack(video: string, production: Pick<Production, "fps" | "music">, frames: number) {
  const music = production.music;
  if (!music) return;
  const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
  const seconds = frames / production.fps;
  const fade = Math.min(0.5, seconds / 4);
  const tmp = video.replace(/\.mp4$/, ".silent.mp4");
  await rename(video, tmp);
  ffmpeg([
    "-y", "-i", tmp,
    "-ss", String(music.start), "-t", String(seconds), "-i", path.join(assetRoot, music.file),
    "-map", "0:v", "-map", "1:a", "-c:v", "copy",
    "-af", `afade=t=out:st=${(seconds - fade).toFixed(3)}:d=${fade.toFixed(3)}`,
    "-c:a", "aac", "-b:a", "192k", "-shortest", video,
  ]);
  const { rm } = await import("node:fs/promises");
  await rm(tmp);
}
