# Results log

One row per run. Details live in each run's `run.json`. Cost = GPU $/h × wall seconds (setup and download time are tracked per session, below).

| Date | Shot | Model / mode | Steps | Seed | Res × frames | Wall s | $ | Pose err | Visual notes | Run dir |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

## Sessions

| Date | GPU | $/h | Setup min | Total min | Total $ | Notes |
| --- | --- | --- | --- | --- | --- | --- |

## Baselines (closed API, December 2026)

Kling 2.6 Standard Motion Control via Fal: $0.07 per output second, 3 procedural takes. Adjusted joint error 0.024–0.026 torso lengths, angle error 3.1–4.6°, onset −33 ms. See [REPEATABILITY_EXPERIMENT.md](REPEATABILITY_EXPERIMENT.md).
