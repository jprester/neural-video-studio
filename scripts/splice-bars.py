"""Cut a shorter edit of a steady-tempo track from whole bars (numpy + ffmpeg).

  python3 scripts/splice-bars.py track.m4a out.wav --bpm 126 --first-beat 0.298 \
      --bars 0-23,52-77 [--beats-per-bar 4] [--fade 0.015] [--tail 2]

Bar n starts at first-beat + n * bar length (bars counted from 0, as in
scripts/beats.py). Ranges are inclusive. The audio before bar 0 is kept when
the first range starts at bar 0, and --tail seconds after the last bar are
kept with a fade out (reverb ring). Each splice is an equal-power crossfade of
--fade seconds centred on the bar line, so the edit stays on the beat grid:
bar k of the edit starts at first-beat + k * bar length.
"""
import argparse
import subprocess

import numpy as np

SR = 44100


def load(path):
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", path, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--bpm", type=float, required=True)
    ap.add_argument("--first-beat", type=float, required=True)
    ap.add_argument("--bars", required=True, help="inclusive ranges, e.g. 0-23,52-77")
    ap.add_argument("--beats-per-bar", type=int, default=4)
    ap.add_argument("--fade", type=float, default=0.015)
    ap.add_argument("--tail", type=float, default=2.0)
    a = ap.parse_args()

    x = load(a.src)
    bar = a.beats_per_bar * 60 / a.bpm
    at = lambda b: int(round((a.first_beat + b * bar) * SR))
    ranges = [tuple(int(v) for v in r.split("-")) for r in a.bars.split(",")]
    half = int(a.fade * SR / 2)
    t = np.linspace(0, np.pi / 2, 2 * half)
    fade_in, fade_out = np.sin(t)[:, None] ** 1, np.cos(t)[:, None] ** 1

    out = None
    for i, (b0, b1) in enumerate(ranges):
        start = 0 if (i == 0 and b0 == 0) else at(b0)
        end = at(b1 + 1)
        last = i == len(ranges) - 1
        piece = x[max(0, start - (half if i else 0)) : min(len(x), (end + int(a.tail * SR)) if last else end + half)].copy()
        if last and a.tail > 0:
            n = min(len(piece), int(a.tail * SR))
            piece[-n:] *= np.linspace(1, 0, n)[:, None]
        if out is None:
            out = piece
        else:
            # Overlap the previous piece's extra half-fade with this one's lead-in.
            head = out[-2 * half :] * fade_out + piece[: 2 * half] * fade_in
            out = np.concatenate([out[: -2 * half], head, piece[2 * half :]])
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", a.out],
        input=out.astype(np.float32).tobytes(), check=True,
    )
    total = sum(b1 - b0 + 1 for b0, b1 in ranges)
    print(f"{a.out}: {total} bars, {len(out) / SR:.2f} s; bar k starts at {a.first_beat:.3f} + k * {bar:.4f} s")


if __name__ == "__main__":
    main()
