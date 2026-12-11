import { execFileSync } from "node:child_process";
import { readFile, writeFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
export interface MediaInfo {
  width: number;
  height: number;
  durationSeconds: number | null;
  fps: string;
  codec: string;
  pixelFormat: string;
  frames: number | null;
}
export function probe(file: string): MediaInfo {
  const raw = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-count_frames",
        "-select_streams",
        "v:0",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8" },
    ),
  ) as {
    streams: Array<{
      width: number;
      height: number;
      duration?: string;
      r_frame_rate: string;
      codec_name: string;
      pix_fmt: string;
      nb_read_frames?: string;
    }>;
    format: { duration?: string };
  };
  const stream = raw.streams[0];
  if (
    !stream ||
    !Number.isInteger(stream.width) ||
    !Number.isInteger(stream.height)
  )
    throw new Error(`No video/image stream: ${file}`);
  const duration = Number(stream.duration || raw.format.duration);
  const count = Number(stream.nb_read_frames);
  return {
    width: stream.width,
    height: stream.height,
    durationSeconds: Number.isFinite(duration) ? duration : null,
    fps: stream.r_frame_rate,
    codec: stream.codec_name,
    pixelFormat: stream.pix_fmt,
    frames: Number.isFinite(count) ? count : null,
  };
}
export async function hash(file: string) {
  return createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
}
export async function writeJson(file: string, value: unknown) {
  await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}
export function ffmpeg(args: string[]) {
  execFileSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-nostdin", ...args],
    { stdio: "inherit" },
  );
}

export async function saveVideo(response: Response, file: string) {
  if (!response.ok) throw Error("Video download failed: " + response.status);
  const temp = file + "." + process.pid + ".mp4";
  await writeFile(temp, Buffer.from(await response.arrayBuffer()));
  if (!probe(temp).frames) throw Error("Empty video download");
  await rename(temp, file);
}
