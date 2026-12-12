// Local review only. Keep HappyWan and LTX footage off the remote host.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const root = path.resolve("../../videos/neural-video-studio/experiments");
const out = path.join(root, "joyai-E");
mkdirSync(path.join(out, "review"), { recursive: true });
for (const [shot, plain, clay, baseline, len] of [
  ["s05b", "E1", "E2", "D7", 46],
  ["s17", "E3", "E4", "D8", 92],
] as const) {
  const sources = [
    path.join(out, "renders", plain + "-" + shot + "-plain.mp4"),
    path.join(out, "renders", clay + "-" + shot + "-clay.mp4"),
    path.join(root, "ltx-D/renders", baseline + "-" + shot + "-clay-s42.mp4"),
    path.join(root, "ltx-D/happywan", shot + "-happywan-retimed.mp4"),
  ];
  const filters = sources.map((file, i) => {
    const stream = JSON.parse(
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-select_streams",
          "v:0",
          "-count_frames",
          "-show_entries",
          "stream=width,height,avg_frame_rate,nb_read_frames",
          "-of",
          "json",
          file,
        ],
        { encoding: "utf8" },
      ),
    ).streams[0];
    assert.equal(stream.avg_frame_rate, "24/1");
    assert(Number(stream.nb_read_frames) >= len, file);
    if (i < 2) assert.deepEqual([stream.width, stream.height], [1248, 720]);
    const crop = i < 2 ? "crop=1248:686:0:16," : "";
    return `[${i}:v]trim=end_frame=${len},setpts=PTS-STARTPTS,${crop}scale=960:528:flags=lanczos,setsar=1,format=yuv420p[v${i}]`;
  });
  const dest = path.join(out, "review", shot + ".mp4");
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-n",
      ...sources.flatMap((f) => ["-i", f]),
      "-filter_complex",
      [
        ...filters,
        "[v0][v1][v2][v3]xstack=inputs=4:layout=0_0|960_0|0_528|960_528",
      ].join(";"),
      "-an",
      "-c:v",
      "libx264",
      "-crf",
      "14",
      dest,
    ],
    { stdio: "inherit" },
  );
  console.log(dest);
}
