// Export synchronized control passes (RGB, character mask, inverse depth,
// SCAIL-style 3D pose and pose mask) for open video models on rented GPUs.
// Usage: yarn export:passes [--mode procedural|native] [--camera static|orbit]
//   [--width 832 --height 480 --fps 16 --frames 81] [--passes rgb,mask,...]
import path from "node:path";
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { localBrowser, assetUrl } from "./lib/localBrowser";
import { hash, ffmpeg, probe, writeJson } from "./lib/media";
import type { SkeletonFrame } from "../src/evaluation/types";
import type { ExtraPerformer, ReferenceOptions } from "../src/rendering/realistic";
import { DEFAULT_AMOUNT, type CameraPath } from "../src/cinematography/moves";
import { passNames, type PassName } from "../src/rendering/passes";

const defaults: Record<string, string> = {
  "--mode": "procedural",
  "--proxy-cast": "",
  "--camera": "static",
  "--orbit-degrees": "30",
  "--camera-amount": "",
  "--camera-from": "0",
  "--camera-to": "1",
  "--lens": "",
  "--camera-height": "",
  "--distance": "",
  "--framing": "full",
  "--animation-start": "0",
  "--animation-speed": "1",
  "--elevation": "0",
  "--azimuth": "0",
  "--plant": "false",
  "--amplitude": "1",
  "--hand-contact": "false",
  "--animation-smooth": "0",
  "--in-place": "false",
  "--extras": "",
  "--empty-stage": "false",
  "--width": "832",
  "--height": "480",
  "--fps": "16",
  "--frames": "81",
  "--bpm": "126",
  "--passes": passNames.join(","),
  "--character": "models/mixamo/jeniffer.fbx",
  "--animation": "animations/mixamo/Jumping Jacks.fbx",
  "--label": "",
  "--output": process.env.OUTPUT_ROOT || "../../videos/neural-video-studio",
};
const flags = new Map(Object.entries(defaults));
for (let i = 2; i < process.argv.length; i += 2) {
  const flag = process.argv[i]!,
    value = process.argv[i + 1];
  if (!(flag in defaults) || value === undefined || value.startsWith("--"))
    throw new Error(`Invalid argument ${flag}`);
  flags.set(flag, value);
}
const get = (f: string) => flags.get(f)!;
const num = (f: string) => Number(get(f));
const mode = get("--mode") as "native" | "procedural";
const cameraPath = get("--camera") as CameraPath;
const passes = get("--passes").split(",") as PassName[];
const [width, height, fps, frames, bpm] = [
  "--width",
  "--height",
  "--fps",
  "--frames",
  "--bpm",
].map(num) as [number, number, number, number, number];
if (!["native", "procedural"].includes(mode)) throw new Error("Bad --mode");
if (!(cameraPath in DEFAULT_AMOUNT)) throw new Error("Bad --camera");
const framing = get("--framing") as "full" | "medium" | "closeup" | "legs";
if (!["full", "medium", "closeup", "legs"].includes(framing)) throw new Error("Bad --framing");
if (!passes.every((p) => passNames.includes(p)))
  throw new Error(`--passes must be from ${passNames.join(",")}`);
if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n % 16 === 0))
  throw new Error("Width/height must be multiples of 16");
if (![fps, frames].every((n) => Number.isInteger(n) && n > 0))
  throw new Error("Invalid --fps/--frames");

const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
const base = path.resolve(get("--output"));
const relative = path.relative(process.cwd(), base);
if (
  relative === "" ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Output must be outside repository");
const label = get("--label") ? `${get("--label")}-` : "";
const dir = path.join(
  base,
  `passes-${label}${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
);
await mkdir(dir, { recursive: true });

const commit = (() => {
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], {
      encoding: "utf8",
    }).trim();
    return { sha, dirty: dirty.length > 0 };
  } catch {
    return null;
  }
})();

const session = await localBrowser();
try {
  const page = await session.context.newPage();
  await page.setViewportSize({ width, height });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.text().startsWith("DBG")) console.log(m.text()); });
  await page.goto(session.url + "capture.html");
  await page.waitForFunction(() => !!window.reference);
  const options: ReferenceOptions = {
    character: assetUrl(assetRoot, get("--character")),
    ...(get("--proxy-cast") ? { proxyCast: get("--proxy-cast").split(",") } : {}),
    animation: assetUrl(assetRoot, get("--animation")),
    width,
    height,
    fps,
    frames,
    bpm,
    fitModes: [mode],
    cameraPath,
    orbitDegrees: num("--orbit-degrees"),
    ...(get("--camera-amount") ? { cameraAmount: num("--camera-amount") } : {}),
    cameraFrom: num("--camera-from"),
    cameraTo: num("--camera-to"),
    ...(get("--lens") ? { lens: num("--lens") } : {}),
    ...(get("--camera-height") ? { cameraHeight: num("--camera-height") } : {}),
    ...(get("--distance") ? { distance: num("--distance") } : {}),
    framing,
    animationStart: num("--animation-start"),
    animationSpeed: num("--animation-speed"),
    elevation: num("--elevation"),
    azimuth: num("--azimuth"),
    plant: get("--plant") === "true",
    amplitude: num("--amplitude"),
    handContact: get("--hand-contact") === "true",
    animationSmooth: num("--animation-smooth"),
    inPlace: get("--in-place") === "true",
    emptyStage: get("--empty-stage") === "true",
    ...(get("--extras")
      ? {
          extras: (JSON.parse(get("--extras")) as ExtraPerformer[]).map((e) => ({
            ...e,
            animation: assetUrl(assetRoot, e.animation),
          })),
        }
      : {}),
  };
  const info = await page.evaluate((o) => window.reference!.init(o), options);
  const skeletons: SkeletonFrame[] = [];
  const firstHash: Partial<Record<PassName, string>> = {};
  const render = (frame: number, pass: PassName) =>
    page.evaluate(
      ({ frame, mode, pass }) =>
        window.reference!.renderPass(frame, mode, pass),
      { frame, mode, pass },
    );
  for (const pass of passes) {
    const folder = path.join(dir, pass);
    await mkdir(path.join(folder, "frames"), { recursive: true });
    for (let frame = 0; frame < frames; frame++) {
      const sample = await render(frame, pass);
      const bytes = Buffer.from(sample.png.split(",")[1]!, "base64");
      await writeFile(
        path.join(folder, "frames", `${String(frame).padStart(6, "0")}.png`),
        bytes,
      );
      if (pass === "rgb" && sample.skeleton) skeletons.push(sample.skeleton);
      if (frame === 0)
        firstHash[pass] = createHash("sha256").update(bytes).digest("hex");
    }
    // Determinism spot check: re-render frame 0 after the full sequence.
    const again = await render(0, pass);
    const againHash = createHash("sha256")
      .update(Buffer.from(again.png.split(",")[1]!, "base64"))
      .digest("hex");
    if (againHash !== firstHash[pass])
      throw new Error(`${pass}: frame 0 is not deterministic`);
    ffmpeg([
      "-framerate",
      String(fps),
      "-start_number",
      "0",
      "-i",
      path.join(folder, "frames/%06d.png"),
      "-frames:v",
      String(frames),
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "12",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      path.join(folder, `${pass}.mp4`),
    ]);
    const media = probe(path.join(folder, `${pass}.mp4`));
    if (
      media.frames !== frames ||
      media.width !== width ||
      media.height !== height
    )
      throw new Error(`${pass}: encoded video failed validation`);
    console.log(`${pass}: ${frames} frames`);
  }
  if (errors.length) throw new Error(errors.join("\n"));
  if (skeletons.length)
    await writeJson(path.join(dir, "ground-truth.json"), {
      schemaVersion: 1,
      coordinateSystem:
        "Y up, meters; image coordinates normalized top-left; projected depth NDC",
      fps,
      duration: frames / fps,
      frames: skeletons,
    });
  // SCAIL-2 example-folder layout (see docs/OPEN_MODELS.md).
  const scail = path.join(dir, "scail");
  await mkdir(scail, { recursive: true });
  const layout: Array<[PassName, string]> = [
    ["rgb", "driving.mp4"],
    ["scailPose", "rendered_v2.mp4"],
    ["scailPoseMask", "rendered_mask_v2.mp4"],
    ["mask", "driving_mask_e2e.mp4"],
  ];
  for (const [pass, name] of layout)
    if (passes.includes(pass))
      await copyFile(
        path.join(dir, pass, `${pass}.mp4`),
        path.join(scail, name),
      );
  // Side-by-side contact sheet: one row per pass, five sampled frames.
  const step = Math.max(1, Math.floor(frames / 5));
  ffmpeg([
    ...passes.flatMap((p) => ["-i", path.join(dir, p, `${p}.mp4`)]),
    "-filter_complex",
    passes
      .map(
        (_, i) =>
          `[${i}]select='not(mod(n\\,${step}))',scale=320:-2,tile=5x1${passes.length > 1 ? `[r${i}]` : ""}`,
      )
      .join(";") +
      (passes.length > 1
        ? `;${passes.map((_, i) => `[r${i}]`).join("")}vstack=${passes.length}`
        : ""),
    "-frames:v",
    "1",
    path.join(dir, "contact.png"),
  ]);
  await writeJson(path.join(dir, "manifest.json"), {
    createdAt: new Date().toISOString(),
    commit,
    options: { ...options, mode, passes },
    rig: info,
    frame0Sha256: firstHash,
    assets: {
      character: {
        path: get("--character"),
        sha256: await hash(path.join(assetRoot, get("--character"))),
      },
      animation: {
        path: get("--animation"),
        sha256: await hash(path.join(assetRoot, get("--animation"))),
      },
    },
    conventions: {
      mask: "character silhouette, person 0 RGB (0,0,255) on black",
      depth:
        "inverse depth, white = near, fixed range per shot (rig.camera.depthRange)",
      scailPose:
        "SCAIL-Pose 3D capsules (radius 21.5 mm, palette P1, view-axis light); no face/hand 2D overlay",
      scailPoseMask: "same capsules, flat person-0 color on black",
    },
  });
  console.log(dir);
} finally {
  await session.close();
}
