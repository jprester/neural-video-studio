"""Estimate tempo and beat grid of a music file (numpy + ffmpeg only).

  python3 scripts/beats.py track.wav [--min-bpm 90 --max-bpm 170] [--json]

Onset strength is half-wave-rectified spectral flux on a log-magnitude STFT.
Tempo is the autocorrelation peak inside the BPM range, refined to 0.1 BPM by
maximizing comb energy; the phase (first beat) is the offset whose comb hits
the most onset energy. It also reports the tempo of each half separately, so a
drifting track shows up. Good enough for steady drum-machine music, which is
what the shot lists use; not a general-purpose beat tracker.
"""
import argparse
import json
import subprocess
import sys

import numpy as np

SR, HOP, WIN = 22050, 256, 1024


def load(path):
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32)


def onset_strength(x):
    frames = 1 + (len(x) - WIN) // HOP
    idx = np.arange(WIN)[None, :] + HOP * np.arange(frames)[:, None]
    spec = np.abs(np.fft.rfft(x[idx] * np.hanning(WIN), axis=1))
    logm = np.log1p(100 * spec)
    flux = np.maximum(0, np.diff(logm, axis=0)).sum(axis=1)
    flux = np.concatenate([[0], flux])
    flux -= np.convolve(flux, np.ones(16) / 16, mode="same")  # remove slow trend
    return np.maximum(0, flux)


def comb_score(env, period, phase):
    pos = np.arange(phase, len(env) - 1, period)
    i = pos.astype(int)
    frac = pos - i
    return float(((1 - frac) * env[i] + frac * env[i + 1]).mean())


def tempo(env, fps, lo, hi):
    ac = np.correlate(env, env, mode="full")[len(env) - 1:]
    lags = np.arange(len(ac))
    ok = (lags >= fps * 60 / hi) & (lags <= fps * 60 / lo)
    lag = lags[ok][np.argmax(ac[ok])]
    bpm0 = 60 * fps / lag
    best = (0.0, bpm0, 0.0)
    for bpm in np.arange(bpm0 - 2, bpm0 + 2, 0.05):
        period = 60 * fps / bpm
        for phase in np.linspace(0, period, 24, endpoint=False):
            s = comb_score(env, period, phase)
            if s > best[0]:
                best = (s, bpm, phase)
    return best[1], best[2] / fps


def analyze(path, lo=90, hi=170):
    x = load(path)
    env = onset_strength(x)
    fps = SR / HOP
    bpm, first = tempo(env, fps, lo, hi)
    half = len(env) // 2
    halves = [round(tempo(e, fps, lo, hi)[0], 1) for e in (env[:half], env[half:])]
    duration = len(x) / SR
    period = 60 / bpm
    beats = np.arange(first, duration, period)
    return {"file": path, "duration": round(duration, 3), "bpm": round(bpm, 2), "halves": halves,
            "firstBeat": round(first, 3), "beats": len(beats)}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--min-bpm", type=float, default=90)
    ap.add_argument("--max-bpm", type=float, default=170)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    for f in a.files:
        r = analyze(f, a.min_bpm, a.max_bpm)
        print(json.dumps(r) if a.json else
              f"{f}: {r['bpm']} BPM (halves {r['halves'][0]} / {r['halves'][1]}), first beat {r['firstBeat']} s, {r['duration']} s")


if __name__ == "__main__":
    sys.exit(main())
