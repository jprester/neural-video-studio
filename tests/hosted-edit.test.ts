import { test } from "node:test";
import assert from "node:assert/strict";
import { videoEdit } from "../scripts/lib/videoEdit";
import { matchTiming, timingFilter } from "../scripts/lib/editTiming";
import { execFileSync } from "node:child_process";

test("provider routing, pricing and source constraints", () => {
  assert.equal(videoEdit().endpoint, "alibaba/happywan");
  assert.equal(
    videoEdit("alibaba/happywan", "fal").endpoint,
    "alibaba/happy-wan/edit-video",
  );
  assert.equal(videoEdit("happywan-prime").estimate(2), 0.448);
  assert.throws(() => videoEdit("kling4-edit", "openrouter"));
  assert.throws(() => videoEdit("invented", "fal"));
  assert.throws(() => videoEdit("kling4-flash-edit", "fal", "1080p"));
  const flash = videoEdit("kling4-flash-edit");
  assert.equal(flash.provider, "fal");
  assert.equal(flash.estimate(3), 0.378);
  assert.throws(() => flash.validate(3, 4, 832, 480, 24));
  assert.throws(() => flash.validate(21, 4, 1280, 704, 24));
  assert.throws(() => videoEdit("flux31-edit").validate(5, 8, 1280, 704, 24));
});
test("provider inputs and padded durations", () => {
  const text = "Video 1 and Image 4";
  const k = videoEdit("kling4-flash-edit"),
    f = videoEdit("flux31-edit"),
    h = videoEdit("happywan", "fal");
  assert.equal(k.prompt(text), "@Video1 and @Image4");
  assert.equal(f.prompt(text), "video 1 and image 4");
  assert.equal(h.prompt(text), text);
  assert.deepEqual(k.falInput("p", "v", ["a"], 3), {
    prompt: "p",
    video_url: "v",
    image_urls: ["a"],
    resolution: "720p",
    keep_audio: false,
  });
  assert.deepEqual(f.falInput("p", "v", ["a"], 5), {
    prompt: "p",
    video_urls: ["v"],
    image_urls: ["a"],
    resolution: "720p",
    duration: "5",
  });
  assert.deepEqual(
    [h, k, f].map((m) => m.inputFrames(46, 24)),
    [48, 72, 120],
  );
  assert.equal(h.inputFrames(91, 24), 94);
  assert.equal(h.inputFrames(96, 24), 96);
  assert.ok(!h.cli(7).includes("--seed"));
  assert.ok(videoEdit().cli(7).includes("--seed"));
});
test("motion comparison distinguishes truncated, compressed, delayed and static returns", () => {
  const trace = (n: number, s = 1) =>
    Array.from({ length: n - 1 }, (_, i) => [
      Math.cos((i / s) * 0.7) + Math.sin((i / s) * 0.29) + 3,
    ]);
  const a = trace(96);
  assert.equal(matchTiming(a, a.slice(0, 90), 91).scale, 1);
  assert.equal(matchTiming(a, trace(90, 90 / 96), 91).scale, 90 / 96);
  assert.equal(matchTiming(a, [[0], [0], ...a.slice(0, -2)], 91).lag, 2);
  const still = a.map(() => [0]);
  const weak = matchTiming(still, still.slice(0, 89), 91);
  assert.equal(weak.scale, 1);
  assert.equal(weak.review, true);
  assert.equal(weak.missing, 1);
});
test("FFmpeg pins short and shifted clips to the exact cut on the production clock", () => {
  for (const [scale, lag] of [
    [45 / 48, 0],
    [1, 1],
    [1, -1],
  ]) {
    const pixels = execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=size=16x16:rate=24:duration=1.875",
      "-vf",
      timingFilter(24, 46, scale, lag),
      "-pix_fmt",
      "gray",
      "-f",
      "rawvideo",
      "-",
    ]);
    assert.equal(pixels.length, 46 * 16 * 16);
  }
});
