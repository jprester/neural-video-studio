// Run from the repository root. No network access or GPU.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { strict as assert } from "node:assert";
const root = path.resolve("../../videos/neural-video-studio/experiments");
const out = path.join(root, "joyai-E");
const bundle = path.join(out, "bundle");
mkdirSync(out, { recursive: true });
mkdirSync(bundle); // Never overwrite an earlier experiment.
const copy = (src: string, dest: string) =>
  copyFileSync(src, path.join(bundle, dest));
for (const file of ["run.py", "setup.sh", "HANDOFF.md"])
  copy(path.join("scripts/joyai", file), file);
const pairs: {
  id: string;
  passes: string[];
  previsFrames: number;
  cutFrames: number;
}[] = JSON.parse(
  readFileSync(path.join(root, "ltx-enhanced/pairs.json"), "utf8"),
);
for (const shot of ["s05b", "s17"]) {
  const pair = pairs.find((p) => p.id === shot)!;
  const clay = readdirSync(path.join(root, "mesh-pilot")).filter((d) =>
    d.startsWith("passes-clay-" + shot + "-"),
  );
  assert.equal(clay.length, 1);
  const plain = pair.passes[0]!;
  const sources = [
    path.join(root, "ltx-enhanced/passes", plain),
    path.join(root, "mesh-pilot", clay[0]!),
  ];
  const still = path.join(root, "ltx-C", shot, "builtin.png");
  assert(
    readFileSync(still).equals(
      readFileSync(path.join(root, "ltx-D/bundle", shot + "-look.png")),
    ),
  );
  copy(still, shot + ".png");
  for (const [i, src] of sources.entries()) {
    const opts = JSON.parse(
      readFileSync(path.join(src, "manifest.json"), "utf8"),
    ).options;
    assert.equal(opts.frames, pair.previsFrames);
    assert.equal(opts.fps, 24);
    assert.equal(opts.proxyCast, undefined);
    // Keep the entire field of view. Pad to JoyAI's native aspect ratio.
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-n",
      "-i",
      path.join(src, "rgb/rgb.mp4"),
      "-an",
      "-vf",
      "scale=1248:686:flags=lanczos,pad=1248:720:0:16:color=black,setsar=1",
      "-c:v",
      "libx264",
      "-crf",
      "10",
      "-pix_fmt",
      "yuv420p",
      path.join(bundle, shot + (i ? "-clay" : "-plain") + ".mp4"),
    ]);
  }
}
execFileSync("python3", ["run.py", "--check"], {
  cwd: bundle,
  stdio: "inherit",
});
const files = readdirSync(bundle).sort();
writeFileSync(
  path.join(bundle, "SHA256SUMS"),
  files
    .map(
      (f) =>
        createHash("sha256")
          .update(readFileSync(path.join(bundle, f)))
          .digest("hex") +
        "  " +
        f +
        "\n",
    )
    .join(""),
);
execFileSync(
  "tar",
  ["-czf", path.join(out, "joyai-E.tar.gz"), ...files, "SHA256SUMS"],
  { cwd: bundle, env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
console.log(out);
