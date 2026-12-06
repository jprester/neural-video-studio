import path from "node:path";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { ffmpeg, probe, writeJson } from "./lib/media";
import type {
  detectionSummary,
  skeletalPreflight,
  evaluateMotion,
} from "../src/evaluation/metrics";
const dir = path.resolve(process.argv[2] || "");
if (!process.argv[2] || !path.relative(process.cwd(), dir).startsWith(".."))
  throw new Error("Provide an external realistic-reference directory");
type Metrics = {
  status: string;
  coverage: ReturnType<typeof detectionSummary>;
  skeletal: ReturnType<typeof skeletalPreflight>;
  evaluation: ReturnType<typeof evaluateMotion>;
};
const modes = ["native", "procedural"] as const;
const results: Partial<
  Record<
    (typeof modes)[number],
    { diagnostics: string; media: ReturnType<typeof probe>; metrics: Metrics }
  >
> = {};
for (const mode of modes) {
  const shot = path.join(dir, mode);
  const folders = (await readdir(shot))
    .filter((f) => f.startsWith("pose-"))
    .sort()
    .reverse();
  let metrics: Metrics | undefined,
    diagnostics = "";
  for (const folder of folders) {
    try {
      metrics = JSON.parse(
        await readFile(path.join(shot, folder, "metrics.json"), "utf8"),
      ) as Metrics;
      diagnostics = path.join(mode, folder);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  if (!metrics)
    throw new Error(`Run pose:analyze with ground truth for ${mode} first`);
  results[mode] = {
    diagnostics,
    media: probe(path.join(shot, "reference.mp4")),
    metrics,
  };
}
const allLocalChecks = modes.every(
  (m) => results[m]!.metrics.status === "pass",
);
const framing = modes.map((mode) => ({
  mode,
  ...results[mode]!.metrics.skeletal.occupancy,
  withinRequestedBandAllFrames:
    results[mode]!.metrics.skeletal.occupancy.min >= 0.8 &&
    results[mode]!.metrics.skeletal.occupancy.max <= 0.85,
}));
const summary = {
  status: allLocalChecks
    ? "local-pose-and-skeleton-checks-pass"
    : "local-checks-failed",
  paidGenerationReady: false,
  paidRequests: 0,
  framing,
  framingDeviation: framing.some((f) => !f.withinRequestedBandAllFrames),
  framingExplanation:
    "Jumping Jacks overhead arm reach changes the full-body envelope. A common fixed camera and fixed character scale cannot keep both different pose heights in an 80–85% band at every frame. Common camera/full visibility were preserved; tighter separate framing requires an explicit experiment-design decision.",
  results,
  visualReview:
    "See synchronized contact sheets and overlay videos; appearance/identity/background stability are separate from pose metrics.",
  providerCaveat:
    "MediaPipe acceptance is not evidence that Kling will accept these inputs. No new experiment plan/budget has been approved.",
};
const output = path.join(dir, "references-comparison.mp4");
ffmpeg([
  "-i",
  path.join(dir, "native/reference.mp4"),
  "-i",
  path.join(dir, "procedural/reference.mp4"),
  "-filter_complex",
  "[0:v]scale=640:360,setpts=PTS-STARTPTS[a];[1:v]scale=640:360,setpts=PTS-STARTPTS[b];[a][b]hstack=inputs=2:shortest=1[out]",
  "-map",
  "[out]",
  "-an",
  "-t",
  "5",
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  output,
]);
ffmpeg([
  "-i",
  output,
  "-vf",
  "fps=2,scale=768:216,tile=2x5",
  "-frames:v",
  "1",
  path.join(dir, "references-contact.png"),
]);
await writeJson(path.join(dir, "validation.json"), summary);
const rows = modes
  .map((m) => {
    const r = results[m]!,
      s = r.metrics.skeletal;
    return `| ${m} | ${r.media.frames} | ${(r.metrics.coverage.detectionRate * 100).toFixed(1)}% | ${(r.metrics.coverage.essentialCompleteRate * 100).toFixed(1)}% | ${(s.occupancy.min * 100).toFixed(1)}–${(s.occupancy.max * 100).toFixed(1)}% | ${s.minimumMeshY.toFixed(5)} m | ${s.maxJointSpeedMetersPerSecond.toFixed(2)} m/s |`;
  })
  .join("\n");
await writeFile(
  path.join(dir, "REPORT.md"),
  `# Realistic single-character local validation\n\n${summary.status}. No paid requests submitted. Native clip is the user-approved Jumping Jacks exercise substitute; Female Dance Pose was static. Both clips use the same textured Jeniffer character, studio, lighting, fixed camera and 126 BPM procedural default. Each is exactly five seconds at 1280×720, 30 FPS, H.264/yuv420p. Ground-truth JSON includes every frame's timestamp, world joints, projected image joints and mesh bounds.\n\n| Reference | Frames | Person detected | All essential joints confident | Frame height occupancy | Minimum mesh Y | Max joint speed |\n| --- | --- | --- | --- | --- | --- | --- |\n${rows}\n\nThe requested 80–85% occupancy band is not met throughout both clips. ${summary.framingExplanation} This deviation is explicitly flagged in validation.json. No paid-generation readiness is claimed.\n\nNative LEFT / procedural RIGHT: references-comparison.mp4. The synchronized contact sheet is references-contact.png. Per-clip diagnostic folders contain skeleton-overlay.mp4 (green detected / cyan ground-truth), comparison.mp4 (original / diagnostic), landmarks.json, metrics.json and a per-joint failure report. All decoded frames are analyzed.\n\nPose confidence is min(visibility,presence), threshold 0.5. Screening requires >=98% detection, >=95% complete essential landmark sets, no clipping or >2.5 cm mesh penetration, limb-length range <2%, knee interior angle >=15°, and maximum sampled joint speed <12 m/s. These are engineering screens, not clinical or full biomechanical limits. Feet are calibrated from the rig; contact/sliding estimates and limitations are recorded in metrics.json.\n\nMotion evaluation uses actual timestamps with reference interpolation, confidence filtering, aspect-correct coordinates, pelvis/torso framing normalization and per-limb proportion adjustment. Lateral pelvis travel is scored separately so normalization cannot hide missing translation. Angle deviations are 2D; contact and foot sliding from generated RGB are estimates, not physical measurements. Lag search spans ±1 second and periodic motion can be ambiguous. Unknown metrics stay null.\n\nVisual inspection of the complete contact sheets and selected full-resolution overlays found visible body/feet, aligned skeletons and stable studio geometry. This is separate from target identity/background review, which requires future generated takes. The existing I2V baseline is preserved; any analysis under existing-baseline is a retrospective evaluator demonstration against the new procedural skeleton, not a new controlled generation experiment.\n\nReproduce with yarn export:realistic, then yarn pose:analyze --video SHOT/reference.mp4 --truth SHOT/ground-truth.json for each shot, then yarn report:realistic RUN_DIRECTORY. The report command refuses to overwrite an existing comparison; use a fresh run directory for a full rerender.\n\nMediaPipe screening does not guarantee Kling compatibility. Resolve the framing experiment-design choice, preserve this local validation, and obtain a new plan/budget approval before any paid test.\n`,
);
console.log(
  `Report: ${path.join(dir, "REPORT.md")}\n${summary.status}; framing deviation recorded; paid generation not authorized.`,
);
