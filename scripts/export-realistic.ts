import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { localBrowser, assetUrl } from "./lib/localBrowser";
import { hash, ffmpeg, probe, writeJson } from "./lib/media";
import type { SkeletonFrame } from "../src/evaluation/types";
import type { ReferenceOptions } from "../src/rendering/realistic";
const flags = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) {
  const flag = process.argv[i]!,
    value = process.argv[i + 1];
  if (
    ![
      "--output",
      "--character",
      "--animation",
      "--width",
      "--height",
      "--fps",
      "--mode",
    ].includes(flag) ||
    !value ||
    value.startsWith("--")
  )
    throw new Error(`Invalid argument ${flag}`);
  flags.set(flag, value);
}
const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
const selection = flags.get("--mode") || "both";
if (!["both", "native", "procedural"].includes(selection))
  throw new Error("--mode must be both, native or procedural");
const selectedModes: Array<"native" | "procedural"> =
  selection === "both"
    ? ["native", "procedural"]
    : [selection as "native" | "procedural"];
const character = flags.get("--character") || "models/mixamo/jeniffer.fbx",
  animation = flags.get("--animation") || "animations/mixamo/Jumping Jacks.fbx";
const width = Number(flags.get("--width") || 1280),
  height = Number(flags.get("--height") || 720),
  fps = Number(flags.get("--fps") || 30);
if (
  ![width, height].every((n) => Number.isInteger(n) && n > 0 && n % 2 === 0) ||
  !Number.isInteger(fps) ||
  fps <= 0
)
  throw new Error("Invalid dimensions/FPS");
const base = path.resolve(
  flags.get("--output") ||
    process.env.OUTPUT_ROOT ||
    "../../videos/neural-video-studio",
);
const relative = path.relative(process.cwd(), base);
if (
  relative === "" ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Output must be outside repository");
const dir = path.join(
  base,
  `realistic-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
);
await mkdir(dir, { recursive: true });
const session = await localBrowser();
try {
  const page = await session.context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(session.url + "capture.html");
  await page.waitForFunction(() => !!window.reference);
  const options: ReferenceOptions = {
    character: assetUrl(assetRoot, character),
    animation: assetUrl(assetRoot, animation),
    width,
    height,
    fps,
    frames: fps * 5,
    bpm: 126,
    fitModes: selectedModes,
  };
  console.log(
    "Loading textured rig and measuring complete motion envelopes...",
  );
  const info = await page.evaluate(
    (options) => window.reference!.init(options),
    options,
  );
  await writeJson(path.join(dir, "rig.json"), info);
  for (const mode of selectedModes) {
    const shot = path.join(dir, mode);
    await mkdir(path.join(shot, "frames"), { recursive: true });
    const frames: SkeletonFrame[] = [],
      hashes: Record<number, string> = {};
    for (let frame = 0; frame < options.frames; frame++) {
      const sample = await page.evaluate(
        ({ frame, mode }) => window.reference!.render(frame, mode),
        { frame, mode },
      );
      const bytes = Buffer.from(sample.png.split(",")[1]!, "base64");
      await writeFile(
        path.join(shot, "frames", `${String(frame).padStart(6, "0")}.png`),
        bytes,
      );
      frames.push(sample.skeleton);
      if ([0, 37, options.frames - 1].includes(frame))
        hashes[frame] = createHash("sha256").update(bytes).digest("hex");
      if (frame % 30 === 0)
        console.log(`${mode}: ${frame + 1}/${options.frames}`);
    }
    for (const frame of Object.keys(hashes).map(Number).reverse()) {
      const sample = await page.evaluate(
        ({ frame, mode }) => window.reference!.render(frame, mode),
        { frame, mode },
      );
      const actual = createHash("sha256")
        .update(Buffer.from(sample.png.split(",")[1]!, "base64"))
        .digest("hex");
      if (actual !== hashes[frame])
        throw new Error(`${mode}: non-deterministic frame ${frame}`);
    }
    if (errors.length) throw new Error(errors.join("\n"));
    await writeJson(path.join(shot, "ground-truth.json"), {
      schemaVersion: 1,
      coordinateSystem:
        "Y up, meters; image coordinates normalized top-left; projected depth NDC",
      fps,
      duration: 5,
      frames,
    });
    ffmpeg([
      "-framerate",
      String(fps),
      "-start_number",
      "0",
      "-i",
      path.join(shot, "frames/%06d.png"),
      "-frames:v",
      String(options.frames),
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      path.join(shot, "reference.mp4"),
    ]);
    const media = probe(path.join(shot, "reference.mp4"));
    if (
      media.durationSeconds !== 5 ||
      media.width !== width ||
      media.height !== height ||
      media.fps !== `${fps}/1` ||
      media.codec !== "h264" ||
      media.pixelFormat !== "yuv420p" ||
      media.frames !== options.frames
    )
      throw new Error("Encoded reference failed validation");
    ffmpeg([
      "-i",
      path.join(shot, "reference.mp4"),
      "-vf",
      "fps=2,scale=384:216,tile=5x2",
      "-frames:v",
      "1",
      path.join(shot, "contact.png"),
    ]);
    await writeJson(path.join(shot, "manifest.json"), {
      mode,
      options,
      media,
      deterministicRecapture: true,
      hashes,
      referenceSha256: await hash(path.join(shot, "reference.mp4")),
    });
  }
  await writeJson(path.join(dir, "manifest.json"), {
    createdAt: new Date().toISOString(),
    options,
    sourceCharacter: {
      path: path.join(assetRoot, character),
      sha256: await hash(path.join(assetRoot, character)),
    },
    sourceAnimation: {
      path: path.join(assetRoot, animation),
      sha256: await hash(path.join(assetRoot, animation)),
      note: "User approved Jumping Jacks as native exercise substitute; Female Dance Pose is static",
    },
    provenance:
      "User-supplied Mixamo downloads; originals preserved, no raw assets committed",
    paidRequests: 0,
    posePreflight: "not-run",
  });
  console.log(`Exported ${selectedModes.join(" / ")} reference(s): ${dir}`);
} finally {
  await session.close();
}
