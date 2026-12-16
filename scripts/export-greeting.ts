import { createServer } from "vite";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { duration, fps } from "../src/greeting/timeline";
const root = path.resolve(
  process.env.MEDIA_ROOT || "../../videos/neural-video-studio",
  "experiments",
);
await mkdir(root, { recursive: true });
const dir = await mkdtemp(path.join(root, "scarlett-maya-"));
console.log(dir);
const server = await createServer({ server: { port: 5192 } });
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH || (existsSync(chrome) ? chrome : undefined),
  });
  const page = await browser.newPage();
  page.on("pageerror", console.error);
  await page.goto(server.resolvedUrls!.local[0] + "greeting.html?capture");
  await page.waitForFunction(() => window.greeting !== undefined);
  const capture = (f: number) => page.evaluate((n) => window.greeting!(n), f);
  const samples = [
    0, 55, 94, 119, 120, 155, 216, 239, 240, 278, 311, 312, 337, 352, 380, 407,
  ];
  const board = process.argv.includes("--board");
  const frames = board
    ? samples
    : Array.from({ length: duration * fps }, (_, i) => i);
  const saved = new Map<number, string>();
  for (const [i, f] of frames.entries()) {
    const data = await capture(f);
    if (samples.includes(f)) saved.set(f, data);
    await writeFile(
      path.join(dir, i + ".jpg"),
      Buffer.from(data.split(",")[1], "base64"),
    );
  }
  for (const [f, data] of saved)
    if ((await capture(f)) !== data) throw Error("Frame mismatch " + f);
  const ff = (args: string[]) =>
    execFileSync("ffmpeg", ["-v", "error", ...args], { cwd: dir });
  if (!board)
    ff([
      "-framerate",
      String(fps),
      "-i",
      "%d.jpg",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "16",
      "-movflags",
      "+faststart",
      "previs.mp4",
    ]);
  ff([
    "-i",
    "%d.jpg",
    "-vf",
    (board
      ? ""
      : "select='" + samples.map((f) => "eq(n," + f + ")").join("+") + "',") +
      "scale=400:-2,tile=4x4",
    "-frames:v",
    "1",
    "-q:v",
    "2",
    "board.jpg",
  ]);
} finally {
  await browser?.close();
  await server.close();
}
