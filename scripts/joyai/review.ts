// Fixed front-facing benchmarks. The lead stays close to the horizontal center.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  readdirSync,
  existsSync,
  writeFileSync,
  mkdtempSync,
} from "node:fs";
import path from "node:path";
import { localBrowser, assetUrl } from "../lib/localBrowser";
import { probe } from "../lib/media";
import { alignStill, confident } from "../../src/evaluation/stillAlignment";
import type { SkeletonFrame } from "../../src/evaluation/types";

type Face = {
  frame: number;
  confidence: number | null;
  jitter: number | null;
  detections: number;
};
const root = path.resolve("../../videos/neural-video-studio/experiments");
const assets = path.resolve("../../assets/models");
const out = mkdtempSync(path.join(root, "review-DE-"));
console.log(out);
const browser = await localBrowser();
try {
  const page = await browser.context.newPage();
  await page.goto(browser.url + "pose.html");
  await page.waitForFunction(() => !!window.poseTool);
  await page.evaluate(
    (m) => window.poseTool!.init(m, true),
    assetUrl(assets, "mediapipe/pose_landmarker_full.task"),
  );
  const report = [
    "# Lead performer diagnostics",
    "",
    "Face confidence and jitter are detector diagnostics only. Errors measure 2D screen position, including framing and body proportions. Missing joints are excluded. Frame numbers start at zero.",
    "",
    "| Shot | Take | Face detected | Pose joints measured | Median joint error at 1280×704 | Lowest confidence frames | Highest jitter frames |",
    "|---|---|---:|---:|---:|---|---|",
  ];
  const pairs = JSON.parse(
    readFileSync(path.join(root, "ltx-enhanced/pairs.json"), "utf8"),
  ) as { id: string; passes: string[]; cutFrames: number }[];
  for (const shot of ["s05b", "s17"]) {
    const pair = pairs.find((p) => p.id === shot)!;
    const n = pair.cutFrames;
    const solo = shot === "s05b";
    const mesh = path.join(root, "mesh-pilot");
    const clay = readdirSync(mesh).filter((d) =>
      d.startsWith("passes-clay-" + shot + "-"),
    );
    assert.equal(clay.length, 1);
    const truth = (folder: string) =>
      JSON.parse(readFileSync(path.join(folder, "ground-truth.json"), "utf8"))
        .frames as SkeletonFrame[];
    const plain = truth(
      path.join(root, "ltx-enhanced/passes", pair.passes[0]!),
    );
    const gray = truth(path.join(mesh, clay[0]!));
    const jobs: [string, string, SkeletonFrame[]][] = [
      ["HappyWan", "ltx-D/happywan/" + shot + "-happywan-retimed.mp4", plain],
    ];
    for (const id of solo ? [1, 3, 4, 5, 7] : [2, 6, 8]) {
      const file = readdirSync(path.join(root, "ltx-D/renders")).find(
        (f) => f.startsWith("D" + id + "-" + shot + "-") && f.endsWith(".mp4"),
      );
      assert(file);
      jobs.push(["D" + id, "ltx-D/renders/" + file, id >= 7 ? gray : plain]);
    }
    for (const i of [0, 1]) {
      const id = "E" + ((solo ? 1 : 3) + i);
      const name =
        "joyai-E/renders/" +
        id +
        "-" +
        shot +
        (i ? "-clay" : "-plain") +
        ".mp4";
      if (existsSync(path.join(root, name)))
        jobs.push([id, name, i ? gray : plain]);
    }
    for (const [id, file, gt] of jobs) {
      const video = path.join(root, file);
      const padded = id.startsWith("E");
      const info = probe(video);
      assert(info.fps === "24/1" && (info.frames ?? 0) >= n && gt.length >= n);
      if (padded) assert(info.width === 1248 && info.height === 720);
      const faces = JSON.parse(
        execFileSync(
          ".venv-facepass/bin/python",
          [
            "scripts/joyai/face_check.py",
            video,
            path.join(assets, "yunet/face_detection_yunet_2023mar.onnx"),
            String(n),
            padded ? "padded" : "normal",
          ],
          { encoding: "utf8" },
        ),
      ) as Face[];
      // Use a fixed crop to isolate the center dancer. Map x back to the full frame.
      const width = solo ? 640 : 384;
      const frames = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          video,
          "-frames:v",
          String(n),
          "-vf",
          (padded ? "crop=1248:686:0:16," : "") +
            "scale=960:528,crop=" +
            width +
            ":528,setsar=1",
          "-c:v",
          "mjpeg",
          "-q:v",
          "2",
          "-f",
          "image2pipe",
          "-",
        ],
        { maxBuffer: 32 * 1024 * 1024 },
      );
      const rows = [];
      let start = 0;
      for (const face of faces) {
        const end = frames.indexOf(Buffer.from([255, 217]), start);
        assert(end > start);
        const poses = await page.evaluate(
          (src) => window.poseTool!.still(src),
          "data:image/jpeg;base64," +
            frames.subarray(start, end + 2).toString("base64"),
        );
        start = end + 2;
        const joints = gt[face.frame]!.joints;
        const candidates = poses
          .filter((p) => confident(p[23]) && confident(p[24]))
          .map((p) =>
            p.map((l) => ({ ...l, x: 0.5 + ((l.x - 0.5) * width) / 960 })),
          )
          .filter(
            (p) =>
              Math.abs((p[23]!.x + p[24]!.x) / 2 - joints.hips!.image[0]) <
              0.12,
          );
        const person = alignStill(
          { width: 1280, height: 704, references: [{ id: "lead", joints }] },
          candidates,
        ).people[0]!;
        rows.push({ ...face, visible: person.visible, errors: person.errors });
      }
      assert.equal(start, frames.length);
      const errors = rows
        .flatMap((r) => r.errors.map((e) => e.pixels))
        .sort((a, b) => a - b);
      const median = errors.length
        ? (
            (errors[Math.floor((errors.length - 1) / 2)]! +
              errors[Math.floor(errors.length / 2)]!) /
            2
          ).toFixed(1)
        : "—";
      const ranked = (key: "confidence" | "jitter", direction: number) =>
        faces
          .filter((f) => f[key] != null)
          .sort((a, b) => direction * (a[key]! - b[key]!))
          .slice(0, 5)
          .map((f) => f.frame)
          .join(", ");
      const line = `| ${shot} | ${id} | ${faces.filter((f) => f.confidence != null).length}/${n} | ${errors.length}/${rows.reduce((s, r) => s + r.visible, 0)} | ${median} | ${ranked("confidence", 1)} | ${ranked("jitter", -1)} |`;
      report.push(line);
      console.log(line);
      writeFileSync(
        path.join(out, shot + "-" + id + ".json"),
        JSON.stringify({ file, rows }, null, 2),
      );
    }
  }
  writeFileSync(path.join(out, "review.md"), report.join("\n") + "\n");
} finally {
  await browser.close();
}
