import path from "node:path";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { localBrowser, assetUrl } from "./lib/localBrowser";
import { ffmpeg, probe, hash, writeJson } from "./lib/media";
import {
  detectionSummary,
  evaluateMotion,
  interpolateTruth,
  skeletalPreflight,
} from "../src/evaluation/metrics";
import type { PoseFrame, SkeletonFrame } from "../src/evaluation/types";
const flags = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) {
  const flag = process.argv[i]!,
    value = process.argv[i + 1];
  if (
    !["--video", "--truth", "--output", "--model", "--role"].includes(flag) ||
    !value ||
    value.startsWith("--")
  )
    throw new Error(`Invalid argument ${flag}`);
  flags.set(flag, value);
}
if (!flags.has("--video"))
  throw new Error(
    "Required --video PATH; optional --truth ground-truth.json --output DIR --model ASSET_ROOT-relative.task",
  );
const video = path.resolve(flags.get("--video")!),
  base = path.resolve(flags.get("--output") || path.dirname(video));
const relative = path.relative(process.cwd(), base);
if (
  relative === "" ||
  (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
)
  throw new Error("Diagnostics must be outside repository");
const dir = path.join(
  base,
  `pose-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
);
await mkdir(path.join(dir, "decoded"), { recursive: true });
await mkdir(path.join(dir, "overlay-frames"));
const media = probe(video);
const [rateN, rateD] = media.fps.split("/").map(Number),
  fps = rateN! / rateD!;
const role = flags.get("--role") || "candidate";
if (!["reference", "candidate"].includes(role))
  throw new Error("--role must be reference or candidate");
if (!Number.isFinite(fps) || fps <= 0) throw new Error("Invalid video FPS");
const raw = JSON.parse(
  execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_frames",
      "-show_entries",
      "frame=best_effort_timestamp_time",
      "-of",
      "json",
      video,
    ],
    { encoding: "utf8" },
  ),
) as { frames: Array<{ best_effort_timestamp_time: string }> };
const times = raw.frames.map((f) => Number(f.best_effort_timestamp_time));
const origin = times[0]!;
for (let i = 0; i < times.length; i++) {
  times[i] = times[i]! - origin;
  if (!Number.isFinite(times[i]) || (i > 0 && times[i]! <= times[i - 1]!))
    throw new Error("Non-monotonic video timestamps");
}
ffmpeg([
  "-i",
  video,
  "-fps_mode",
  "passthrough",
  "-start_number",
  "0",
  path.join(dir, "decoded/%06d.png"),
]);
const files = (await readdir(path.join(dir, "decoded")))
  .filter((f) => f.endsWith(".png"))
  .sort();
if (files.length !== times.length)
  throw new Error("Decoded frames do not match presentation timestamps");
const truth = flags.has("--truth")
  ? (
      JSON.parse(
        await readFile(path.resolve(flags.get("--truth")!), "utf8"),
      ) as { frames: SkeletonFrame[] }
    ).frames
  : undefined;
if (role === "reference") {
  if (!truth || !flags.has("--truth"))
    throw new Error("Reference preflight requires its exported ground truth");
  const manifest = JSON.parse(
    await readFile(
      path.join(
        path.dirname(path.resolve(flags.get("--truth")!)),
        "manifest.json",
      ),
      "utf8",
    ),
  ) as { referenceSha256: string };
  if (
    (await hash(video)) !== manifest.referenceSha256 ||
    media.durationSeconds !== 5 ||
    media.frames !== fps * 5 ||
    media.codec !== "h264" ||
    media.pixelFormat !== "yuv420p"
  )
    throw new Error(
      "Reference video does not match the ground-truth export or required encoding",
    );
}
const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets"),
  model = flags.get("--model") || "models/mediapipe/pose_landmarker_full.task";
const session = await localBrowser();
const frames: PoseFrame[] = [];
try {
  const page = await session.context.newPage();
  await page.goto(session.url + "pose.html");
  await page.waitForFunction(() => !!window.poseTool);
  await page.evaluate(
    (model) => window.poseTool!.init(model),
    assetUrl(assetRoot, model),
  );
  for (let i = 0; i < files.length; i++) {
    const png = `data:image/png;base64,${(await readFile(path.join(dir, "decoded", files[i]!))).toString("base64")}`,
      time = times[i]!;
    const sample = await page.evaluate(
      ({ png, time, truth }) =>
        window.poseTool!.detect(png, time * 1000, truth),
      {
        png,
        time,
        truth: truth ? interpolateTruth(truth, time) || undefined : undefined,
      },
    );
    frames.push({
      frame: i,
      time,
      landmarks: sample.landmarks,
      worldLandmarks: sample.worldLandmarks,
    });
    await writeFile(
      path.join(dir, "overlay-frames", files[i]!),
      Buffer.from(sample.overlay.split(",")[1]!, "base64"),
    );
    if (i % 30 === 0) console.log(`Pose: ${i + 1}/${files.length}`);
  }
} finally {
  await session.close();
}
await writeJson(path.join(dir, "landmarks.json"), {
  schemaVersion: 1,
  video,
  media,
  model: {
    path: path.join(assetRoot, model),
    sha256: await hash(path.join(assetRoot, model)),
    package: "@mediapipe/tasks-vision",
    delegate: "CPU",
    runningMode: "VIDEO",
    thresholds: { detection: 0.5, presence: 0.5, tracking: 0.5, landmark: 0.5 },
  },
  frames,
});
const coverage = detectionSummary(frames),
  skeletal = truth ? skeletalPreflight(truth) : null;
const passed =
  coverage.detectionRate >= 0.98 &&
  coverage.essentialCompleteRate >= 0.95 &&
  (skeletal?.passed ?? true);
const evaluation = truth
  ? evaluateMotion(truth, frames, media.width / media.height)
  : null;
const summary = {
  status: role === "reference" ? (passed ? "pass" : "fail") : "evaluated",
  role,
  localScreeningPass: role === "reference" ? passed : null,
  scope:
    role === "reference"
      ? "Detection and ground-truth skeletal screening; framing acceptance is separate"
      : "Candidate motion evaluation only; supplied truth belongs to the reference, not this generated video",
  media,
  coverage,
  skeletal,
  evaluation,
  thresholds: { detectionRate: 0.98, essentialCompleteRate: 0.95 },
  caveat:
    "Local pose screening is not a guarantee of Kling detector acceptance. All visual/identity/background reviews are separate. A local pass does not authorize paid generation.",
};
await writeJson(path.join(dir, "metrics.json"), summary);
ffmpeg([
  "-framerate",
  String(fps),
  "-start_number",
  "0",
  "-i",
  path.join(dir, "overlay-frames/%06d.png"),
  "-frames:v",
  String(frames.length),
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-crf",
  "18",
  "-movflags",
  "+faststart",
  path.join(dir, "skeleton-overlay.mp4"),
]);
ffmpeg([
  "-i",
  video,
  "-i",
  path.join(dir, "skeleton-overlay.mp4"),
  "-filter_complex",
  "[0:v]scale=640:360,fps=30,setpts=PTS-STARTPTS[a];[1:v]scale=640:360,fps=30,setpts=PTS-STARTPTS[b];[a][b]hstack=inputs=2:shortest=1[out]",
  "-map",
  "[out]",
  "-an",
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  path.join(dir, "comparison.mp4"),
]);
ffmpeg([
  "-i",
  path.join(dir, "comparison.mp4"),
  "-vf",
  "fps=2,scale=768:216,tile=2x5",
  "-frames:v",
  "1",
  path.join(dir, "contact.png"),
]);
const missing = Object.entries(coverage.perJoint)
  .map(
    ([name, value]) =>
      `| ${name} | ${value.missingFrames.length} | ${value.meanConfidence.toFixed(3)} | ${value.minConfidence.toFixed(3)} |`,
  )
  .join("\n");
await writeFile(
  path.join(dir, "REPORT.md"),
  `# Local pose preflight: ${summary.status}\n\nInput: ${video}\n\n${frames.length} decoded frames were evaluated in presentation-timestamp order. Detection: ${(coverage.detectionRate * 100).toFixed(1)}%; all essential joints confident: ${(coverage.essentialCompleteRate * 100).toFixed(1)}%. Confidence is min(visibility, presence), threshold 0.5.\n\n| Joint | Unreliable frames | Mean confidence | Minimum |\n| --- | --- | --- | --- |\n${missing}\n\nGround-truth checks: ${skeletal ? JSON.stringify(skeletal, null, 2) : "Not supplied; only detection was checked."}\n\nSee metrics.json for normalized position error, 2D angle deviation, onset delay, lag search, lateral motion and contact estimates. Null means unavailable, never a pass or zero error. Image-based contact and depth are uncertain. Skeleton overlay: green = confident MediaPipe landmarks, cyan = projected Three.js bones when available. Diagnostic playback is normalized to the reported nominal FPS; measurements use actual timestamps.\n\nLocal screening does not guarantee Kling acceptance and does not authorize paid generation. Visual quality, identity and background stability need separate review.\n`,
);
console.log(
  `Preflight ${summary.status}; detected ${(coverage.detectionRate * 100).toFixed(1)}%, essential ${(coverage.essentialCompleteRate * 100).toFixed(1)}%\n${dir}`,
);
