import { execFileSync } from "node:child_process";

// Compare spatial motion energy, not RGB appearance. Sample both videos on
// the production clock so a 30 fps return is not mistaken for slower motion.
export function motionTrace(file: string, fps: number) {
  const pixels = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-nostdin",
      "-i",
      file,
      "-vf",
      `setpts=PTS-STARTPTS,fps=${fps},scale=96:54,format=gray`,
      "-f",
      "rawvideo",
      "-pix_fmt",
      "gray",
      "-",
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  const size = 96 * 54;
  if (pixels.length < size) throw Error("No frames: " + file);
  const trace: number[][] = [];
  for (let at = size; at < pixels.length; at += size) {
    const bins = Array<number>(9).fill(0);
    for (let i = 0; i < size; i++) {
      const delta = Math.abs(pixels[at + i] - pixels[at + i - size]);
      bins[Math.floor(i / (96 * 18)) * 3 + Math.floor((i % 96) / 32)] +=
        Math.max(0, delta - 5);
    }
    trace.push(bins);
  }
  return trace;
}

export function matchTiming(
  reference: number[][],
  output: number[][],
  frames: number,
) {
  const returned = output.length + 1,
    input = reference.length + 1;
  const ratio = returned / input;
  // Compare identical windows across hypotheses. Subtract each tile's mean
  // so permanent camera motion and static background differences matter less.
  const length = Math.min(frames - 1, reference.length, output.length) - 6;
  function score(scale: number, lag: number) {
    if (length < 12) return 0;
    let xx = 0,
      yy = 0,
      xy = 0;
    for (let tile = 0; tile < reference[0].length; tile++) {
      let sx = 0,
        sy = 0;
      for (let i = 3; i < length + 3; i++) {
        const j = i * scale + lag,
          lo = Math.floor(j);
        if (lo < 0 || lo + 1 >= output.length) return 0;
        const x = reference[i][tile];
        const y =
          output[lo][tile] * (1 - (j - lo)) + output[lo + 1][tile] * (j - lo);
        sx += x;
        sy += y;
        xx += x * x;
        yy += y * y;
        xy += x * y;
      }
      xx -= (sx * sx) / length;
      yy -= (sy * sy) / length;
      xy -= (sx * sy) / length;
    }
    return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
  }
  const native = score(1, 0);
  let best = { scale: 1, lag: 0, correlation: native };
  for (const scale of [1, ratio]) {
    if (Math.abs(scale - 1) > 0.1) continue;
    for (const lag of [0, -1, 1, -2, 2]) {
      const correlation = score(scale, lag);
      if (correlation >= 0.55 && correlation > best.correlation + 0.05)
        best = { scale, lag, correlation };
    }
  }
  const missing = Math.max(
    0,
    Math.ceil(frames * best.scale + best.lag - returned),
  );
  return {
    input,
    returned,
    frames,
    native,
    ...best,
    missing,
    review: best.correlation < 0.55 || missing > 0 || best.lag < 0,
  };
}

export function timingFilter(
  fps: number,
  frames: number,
  scale: number,
  lag: number,
) {
  // Positive lag means the render starts late. Duplicate the first frame
  // for negative lag, and hold only a missing tail on truncated clips.
  return (
    `setpts=PTS-STARTPTS,fps=${fps},trim=start_frame=${Math.max(0, lag)},setpts=PTS-STARTPTS,` +
    `tpad=start_mode=clone:start=${Math.max(0, -lag)}:stop_mode=clone:stop=${frames},` +
    `settb=AVTB,setpts=N/(${fps}*${scale}*TB),fps=${fps},trim=end_frame=${frames},setpts=PTS-STARTPTS`
  );
}
