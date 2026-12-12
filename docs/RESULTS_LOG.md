# Results log

One row per run. Details live in each run's `run.json`. Cost = GPU $/h × wall seconds (setup and download time are tracked per session, below). Wall time includes model loading when the previous job used a different model, so the first run after a switch is slower. Pose err = proportion-adjusted joint error (torso lengths) / mean 2D joint-angle error, from `yarn pose:analyze` against the shot's ground truth. Run dirs are under `../../videos/neural-video-studio/`; curated clips: session 1 in `highlights/2026-12-06/`, session 2 in `highlights/2026-12-07/`, session 3 in `highlights/2026-12-07-s3/` (open `index.html`).

| Date | Shot | Model / mode | Steps | Seed | Res × frames | Wall s | $ | Pose err | Visual notes | Run dir |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-08 | A100 SXM 80 GB (US-KS-2, Secure) | 2.19 | ~3 | ~21 | 0.76 (balance 21.75 → 20.99) | session 12: GVHMR on 15 Kling clips (batches 5 and 6, standing + hip/groove moves), all converted to BVH; pod terminated and confirmed gone |
| 2026-12-08 | RTX PRO 6000 Blackwell 96 GB (EUR-IS-2, Secure) | 2.69 | ~6 | ~45 | ~2.0 (est.; balance was topped up meanwhile) | session 11, face-fix test: 3 waist-up SCAIL renders (~4.5 min each) of v8 full-body shots, then SeedVR2 3B on originals, composites and head crops. A second pod for GVHMR extraction was not created (permission check). Pod terminated and confirmed gone |
| 2026-12-08 | facepass-test (s04 jumping jacks, s07 skater hops, s11 front kicks) | SCAIL-2 waist-up pass + `scripts/facepass/composite.py` → SeedVR2 3B | 6 | v8 seeds | 1280×704 × 81 → 2560×1408 | ~250 per waist-up pass | ~0.19 per shot | face fit rms 1.7–3.5 px (8 px on front kicks' waist-up pass) | WIN: face pass replaces the smeared full-body faces with clean, on-model faces (2.5x the pixels); head-crop SeedVR2 restore at 4x came out softer than doing nothing, rejected | `productions/facepass-test/face-fix-compare.mp4` |
| 2026-12-08 | RTX PRO 6000 Blackwell 96 GB (CA-MTL-3, Secure) | 2.69 | ~6 (SCAIL weights + SeedVR2/RIFE install, via `bootstrap.sh`) | ~80 | 3.56 (balance 12.04 → 8.48) | session 10, v8 via the one-command runner `yarn session run`: 4 new standing SCAIL shots (~5 min each), then SeedVR2 3B upscale of all 22 shots + RIFE 32 fps on the pod. First post run hit CUDA OOM (ComfyUI still held ~46 GB); fixed by `/free` before post + tiled VAE decode, rerun with `--skip-batch`. Pod terminated and confirmed gone |
| 2026-12-08 | golden-hour-v8 | SCAIL-2 (s12–s15 new; rest reused from v6/v7) → SeedVR2 3B → RIFE 4.7 | 6 | 31–34 | 2560×1408 × 2432 @ 32 fps, 76 s | ~280 per new shot; ~100 per shot upscale | – | – | floor moves replaced by hamstring curls, V-step, grapevine, step-touch: clean, grounded, on-model | `productions/golden-hour-v8/final-up-32fps.mp4` |
| 2026-12-08 | RTX PRO 6000 Blackwell 96 GB (US-PA-1, Secure) | 2.69 | ~3 (I2V-only weights, very fast host) | ~71 (incl. ~20 idle: client hung on a dropped proxy connection after the job finished) | 3.07 (balance 15.11 → 12.04) | session 9: SeedVR2 upscale test, Wan speed test, 15 s chained close-up; all renders succeeded on the pod (two result downloads dropped and were recovered by copying from the pod); pod terminated and confirmed gone |
| 2026-12-08 | seedvr2 s01/s04/s21 (v7 full-body shots) | SeedVR2 7B fp16 (+3B on s01), CLI | 1 | – | 1280×704 → 2560×1408 × 61 | ~90–120 per shot | ~0.08 | – | big detail gain on faces, fingers, laces, piping; identity holds; 3B ≈ 7B; check for halos in motion | `productions/seedvr2-test-2026-12-08` |
| 2026-12-08 | wan-speed-* (jacks, cross-punch medium) | Wan 2.1 I2V: no LoRA cfg 5 / 20 steps vs LoRA 0.6 cfg 2 / 8 steps | 20 / 8 | 1 | 1280×704 × 65 | 534–1040 / ~220 | 0.40–0.78 / 0.16 | – | slow-motion test vs the 6-step LoRA baseline; awaiting the user's view | `productions/wan-speed-2026-12-08/speed-compare.mp4` |
| 2026-12-08 | wan-chain c1–c3 (s22 close-up start) | Wan 2.1 I2V + lightx2v, chained by last frame | 6 | 22–24 | 1280×704 × 81 ×3 | ~130 each | ~0.10 each | – | 15 s with three actions; identity and outfit hold through a full turn away; framing creeps closer from clip 2 | `productions/wan-chain-2026-12-08/chain-15s.mp4` |
| 2026-12-08 | RTX PRO 6000 Blackwell 96 GB (EUR-IS-2, Secure) | 2.69 | ~8 (SCAIL on /workspace, I2V 720p on container disk: the 50 GB volume quota cannot hold both) | ~52 | 2.14 (balance 17.46 → 15.32) | session 8: routine v7 (8 jobs: 4 planted floor shots via SCAIL at 233–419 s, 4 Wan 2.1 I2V close-ups at 84–119 s), 14 v6 shots reused, RIFE 32 fps on the pod; then a prompt-driven A/B on the same pod (Wan I2V, 4 shots × 2 seeds, ~90 s each). All 16 succeeded; pod terminated and confirmed gone |
| 2026-12-08 | golden-hour-v7 close-ups (s10, s17, s18, s22) | Wan 2.1 I2V 720p + lightx2v | 6 | 12+ | 1280×704 × 61 | 84–119 | ~0.07 each | – | first I2V run: natural hand-to-face/hair motion, warm smiles, headband stays on; a white wristband appears in some takes | `runs/golden-hour-v7-s*-closeup-c1-*` |
| 2026-12-08 | ab-prompt-wan-* (jacks, cross-punch medium, squat press, donkey kicks) | Wan 2.1 I2V 720p, prompt only | 6 | 1, 2 | 1280×704 × 65 | ~90 | ~0.07 each | – | clean frames, stable identity and camera; moves only approximate (jacks without the foot jump, squat-press arms out instead of overhead); donkey kick reads as a leg extension | `runs/ab-prompt-wan-*` |
| 2026-12-08 | ab-prompt-kling-* (same 4 shots, same start frames and prompts) | Kling 4 Flash I2V via Fal | – | 2 takes | 1292×712 × 97 (24 fps, 4 s) | ~3 min queue | 0.376 each (3.01 total) | – | most energy and weight (real jumps, hair whip, high donkey kick, grounded); motion blur on fast moves; camera drifts/zooms out on the medium shot despite "steady camera"; ships an audio track | `runs/ab-prompt-kling-2026-12-08` |
| 2026-12-07 | RTX PRO 6000 Blackwell 96 GB (US-NE-1, Secure) | 2.69 | ~5.5 (SCAIL-only weights) | ~17 | 0.74 (balance 6.07 → 5.33) | session 4: routine v3 cut to music, 8 chunks, all succeeded; pod terminated and confirmed gone |
| 2026-12-07 | golden-hour-v3-s01-step-touch-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 135 | 0.101 | – | retimed 0.963, plant on cut; incl. model load | `runs/golden-hour-v3-s01-step-touch-c1-2026-12-07T15-54-00-409Z-e27e64` |
| 2026-12-07 | golden-hour-v3-s02-knee-lifts-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 61 | 0.045 | – | retimed 0.833 | `runs/golden-hour-v3-s02-knee-lifts-c1-2026-12-07T15-56-21-990Z-42d20b` |
| 2026-12-07 | golden-hour-v3-s03-side-lunges-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 61 | 0.045 | – | retimed 1.158 (half-time) | `runs/golden-hour-v3-s03-side-lunges-c1-2026-12-07T15-57-29-363Z-99ff33` |
| 2026-12-07 | golden-hour-v3-s04-knee-lifts-medium-c1 | SCAIL-2 (animate-multiview) | 6 | 2 | 832×480 × 81 | 61 | 0.046 | – | head fix confirmed: face up to camera | `runs/golden-hour-v3-s04-knee-lifts-medium-c1-2026-12-07T15-58-37-068Z-e1b975` |
| 2026-12-07 | golden-hour-v3-s05-hamstring-curls-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 61 | 0.046 | – | retimed 1.012 | `runs/golden-hour-v3-s05-hamstring-curls-c1-2026-12-07T15-59-47-246Z-1b913c` |
| 2026-12-07 | golden-hour-v3-s06-hamstring-medium-c1 | SCAIL-2 (animate-multiview) | 6 | 3 | 832×480 × 81 | 63 | 0.047 | – | medium, face to camera | `runs/golden-hour-v3-s06-hamstring-medium-c1-2026-12-07T16-00-57-169Z-f678f3` |
| 2026-12-07 | golden-hour-v3-s07-side-lunges-orbit-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 61 | 0.046 | – | 30° orbit | `runs/golden-hour-v3-s07-side-lunges-orbit-c1-2026-12-07T16-02-09-465Z-5f544f` |
| 2026-12-07 | golden-hour-v3-s08-step-touch-orbit-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 61 | 0.046 | – | 30° orbit | `runs/golden-hour-v3-s08-step-touch-orbit-c1-2026-12-07T16-03-21-220Z-32b9e8` |
| 2026-12-07 | RTX PRO 6000 Blackwell 96 GB (US-NE-1, Secure) | 2.69 | ~6.5 (SCAIL-only weights, 7 files) | ~24 | 1.01 (balance 7.08 → 6.07) | session 3: routine v2 (6 chunks) + 4 extras, all succeeded; pod terminated and confirmed gone |
| 2026-12-07 | golden-hour-v2-s01-step-touch-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 152 | 0.114 | – | routine v2 shot 1 (Kling-derived side taps); incl. model load; clean | `runs/golden-hour-v2-s01-step-touch-c1-2026-12-07T15-10-43-551Z-c3d105` |
| 2026-12-07 | golden-hour-v2-s02-knee-lifts-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 61 | 0.046 | – | knee lifts, full body, clean | `runs/golden-hour-v2-s02-knee-lifts-c1-2026-12-07T15-13-21-343Z-70460a` |
| 2026-12-07 | golden-hour-v2-s03-knee-lifts-medium-c1 | SCAIL-2 (animate-multiview) | 6 | 2 | 832×480 × 81 | 62 | 0.046 | – | medium via auto-cropped refs: waist-up works; head tilted down (converter bug, fixed after) | `runs/golden-hour-v2-s03-knee-lifts-medium-c1-2026-12-07T15-14-28-031Z-d87cba` |
| 2026-12-07 | golden-hour-v2-s04-side-lunges-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 61 | 0.045 | – | side lunges with overhead press, strong | `runs/golden-hour-v2-s04-side-lunges-c1-2026-12-07T15-15-35-602Z-c8d157` |
| 2026-12-07 | golden-hour-v2-s05-hamstring-curls-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 61 | 0.046 | – | wide steps with arm pulls | `runs/golden-hour-v2-s05-hamstring-curls-c1-2026-12-07T15-16-42-550Z-1b7adf` |
| 2026-12-07 | golden-hour-v2-s06-lunges-medium-c1 | SCAIL-2 (animate-multiview) | 6 | 3 | 832×480 × 81 | 62 | 0.046 | – | medium framing too tight for overhead arms; head down | `runs/golden-hour-v2-s06-lunges-medium-c1-2026-12-07T15-17-49-479Z-437485` |
| 2026-12-07 | s3-v2-knee-lifts-medium-s5 | SCAIL-2 (animate-multiview) | 6 | 5 | 832×480 × 81 | 61 | 0.045 | – | seed check: same framing, head down | `runs/s3-v2-knee-lifts-medium-s5-2026-12-07T15-18-58-779Z-38b2fd` |
| 2026-12-07 | s3-v2-lunges-medium-s5 | SCAIL-2 (animate-multiview) | 6 | 5 | 832×480 × 81 | 61 | 0.045 | – | seed check | `runs/s3-v2-lunges-medium-s5-2026-12-07T15-20-06-219Z-5a0793` |
| 2026-12-07 | s3-v2-side-lunges-720p | SCAIL-2 (animate-multiview) | 6 | 1 | 1280×704 × 81 | 223 | 0.166 | – | 720p full body, sharper detail | `runs/s3-v2-side-lunges-720p-2026-12-07T15-21-13-314Z-231018` |
| 2026-12-07 | s3-v2-knee-lifts-medium-720p | SCAIL-2 (animate-multiview) | 6 | 2 | 1280×704 × 81 | 224 | 0.168 | – | 720p medium, much sharper face and hair; head down | `runs/s3-v2-knee-lifts-medium-720p-2026-12-07T15-25-02-339Z-84d487` |
| 2026-12-07 | RTX PRO 6000 Blackwell 96 GB (CA-MTL-3, Secure) | 2.69 | ~3 image pull + ~6.5 weights | ~34 | 1.48 (balance 4.91 → 3.43) | session 5: routine v4, 12 chunks, all succeeded. Slow host: ~110 s/chunk vs ~61 s in US-NE-1. Floor shots levitate (no floor cue). Pod terminated and confirmed gone |
| 2026-12-08 | RTX PRO 6000 Blackwell 96 GB (EUR-IS-2, Secure) | 2.69 | ~7 (SCAIL weights; RIFE setup in parallel) | ~101 | ~4.50 (07:40:50–09:21 UTC; balance 17.66 after, with a mid-session top-up) | session 7: routine v6 (40 bars, 22 shots, 1280×704), all 22 succeeded at 226–272 s each; floor shots grounded on the mat with outfit-matched refs; RIFE 4.7 doubled v6 to 32 fps on the pod in ~1.5 min (no ghost arms, holds across cuts); pod terminated and confirmed gone |
| 2026-12-08 | A100 SXM 80 GB (US-MO-1, Secure) | 2.19 | ~14 (slow pip setup) | ~38 | 1.18 (balance 13.25 → 12.07) | GVHMR batch 4: 10 clips (high-knees-jog, front-kicks, skater-hops, twist-jumps, squat-press, side-crunch, donkey-kicks, crunches, hands-on-knees-breath, ponytail-fix), ~2 min each on this host vs ~55 s in US-WA-1; stop timer extended once (user OK); all ok; pod terminated and confirmed gone |
| 2026-12-07 | A100 SXM 80 GB (US-WA-1, Secure) | 2.19 | ~2 (pip setup) | ~10 | ~0.35 | GVHMR batch 3: hair-tuck, wipe-sweat, fix-strap, head-turn-smile, overhead-stretch, warm-up-bounce, about 55 s each, all ok; pod terminated and confirmed gone |
| 2026-12-07 | RTX PRO 6000 Blackwell 96 GB (CA-MTL-3, Secure) | 2.69 | ~6 weights | ~103 | 4.64 (balance 17.99 → 13.35) | session 6: routine v5 at 1280×704 (15 chunks, ~284 s each) plus A/Bs: X Bot vs jeniffer (1 chunk, 480p), floor shots with jeniffer (2), floor shots with floor reference + mat prompt (2). All succeeded; pod terminated and confirmed gone |
| 2026-12-07 | A100 SXM 80 GB (US-WA-1, Secure) | 2.19 | ~1 (pip setup) | ~7 | 0.43 (balance 5.33 → 4.91) | GVHMR batch 2: jumping-jacks, cross-punches, glute-bridges, side-leg-lifts, about 50 s each, all ok; pod terminated and confirmed gone |
| 2026-12-07 | A100 SXM 80 GB (US-WA-1, Secure) | 2.19 | ~11 (GVHMR setup 3 min, 6 clips × ~55 s) | 11 | 0.46 (balance 7.54 → 7.08) | video-to-motion pilot: 6 Kling clips → GVHMR → BVH, all succeeded; RTX 4090/3090/6000 Ada sold out at create time; pod terminated and confirmed gone |
| 2026-12-07 | RTX PRO 6000 Blackwell 96 GB (US-MO-2, Secure) | 2.69 | ~31 (pod boot + 79 GB weights in 1801 s, 5× slower than session 1) | 66 | 2.83 (balance 10.37 → 7.54) | 17 generations (6-chunk routine + 11 comparisons); pod terminated and confirmed gone |
| 2026-12-07 | golden-hour-v1-s01-jacks-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 261 | 0.195 | – | routine shot 1; first job incl. model load; white blob on frame 0 | `runs/golden-hour-v1-s01-jacks-c1-2026-12-07T06-58-53-305Z-41d810` |
| 2026-12-07 | golden-hour-v1-s02-salsa-medium-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 80 | 0.060 | – | meant medium, came out full body (reference framing wins) | `runs/golden-hour-v1-s02-salsa-medium-c1-2026-12-07T07-03-19-818Z-ddb279` |
| 2026-12-07 | golden-hour-v1-s03-squats-orbit-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 77 | 0.058 | – | squats clean; orbit invisible on plain backdrop | `runs/golden-hour-v1-s03-squats-orbit-c1-2026-12-07T07-04-46-029Z-719631` |
| 2026-12-07 | golden-hour-v1-s04-side-bends-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 73 | 0.054 | – | side bends clean | `runs/golden-hour-v1-s04-side-bends-c1-2026-12-07T07-06-08-801Z-f57940` |
| 2026-12-07 | golden-hour-v1-s04-side-bends-c2 | SCAIL-2 (extend-multiview) | 6 | 1 | 832×480 × 81 | 207 | 0.154 | – | extend from c1 output (auto-chained); joins cleanly | `runs/golden-hour-v1-s04-side-bends-c2-2026-12-07T07-07-27-819Z-8d4ba4` |
| 2026-12-07 | golden-hour-v1-s05-cooldown-c1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 74 | 0.055 | – | cool-down stretch | `runs/golden-hour-v1-s05-cooldown-c1-2026-12-07T07-11-01-854Z-bf5c63` |
| 2026-12-07 | s2-m1-jacks-cmu-burgundy-s1 | SCAIL-2 (animate) | 6 | 1 | 832×480 × 81 | 66 | 0.050 | – | CMU jacks vs session-1 Mixamo: comparable quality, more natural arms and transitions | `runs/s2-m1-jacks-cmu-burgundy-s1-2026-12-07T07-12-20-895Z-f5ccbd` |
| 2026-12-07 | s2-m1-jacks-cmu-burgundy-s2 | SCAIL-2 (animate) | 6 | 2 | 832×480 × 81 | 64 | 0.048 | – | seed check, consistent | `runs/s2-m1-jacks-cmu-burgundy-s2-2026-12-07T07-13-31-493Z-b33096` |
| 2026-12-07 | s2-m2-salsa-burgundy-s1 | SCAIL-2 (animate) | 6 | 1 | 832×480 × 81 | 69 | 0.052 | – | CMU salsa in place, hips and turns read well | `runs/s2-m2-salsa-burgundy-s1-2026-12-07T07-14-39-035Z-6f2a06` |
| 2026-12-07 | s2-m3-salsa-blonde-mv-s1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 73 | 0.055 | – | salsa, 4-view ref, identity stable through turns | `runs/s2-m3-salsa-blonde-mv-s1-2026-12-07T07-15-52-344Z-f03ade` |
| 2026-12-07 | s2-m3-salsa-blonde-mv-s2 | SCAIL-2 (animate-multiview) | 6 | 2 | 832×480 × 81 | 76 | 0.057 | – | seed check | `runs/s2-m3-salsa-blonde-mv-s2-2026-12-07T07-17-12-215Z-020446` |
| 2026-12-07 | s2-m4-salsa-medium-blonde-mv-s1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 76 | 0.057 | – | medium driving + full-body refs -> full-body output | `runs/s2-m4-salsa-medium-blonde-mv-s1-2026-12-07T07-18-34-692Z-b2b7d9` |
| 2026-12-07 | s2-m4-salsa-medium-blonde-mv-s2 | SCAIL-2 (animate-multiview) | 6 | 2 | 832×480 × 81 | 76 | 0.057 | – | same as s1 | `runs/s2-m4-salsa-medium-blonde-mv-s2-2026-12-07T07-19-56-740Z-2d2701` |
| 2026-12-07 | s2-m7-salsa-medium-blonde-frontonly-s1 | SCAIL-2 (animate) | 6 | 1 | 832×480 × 81 | 66 | 0.049 | – | front ref only: still full body (not a multiview effect) | `runs/s2-m7-salsa-medium-blonde-frontonly-s1-2026-12-07T07-21-18-760Z-c22a99` |
| 2026-12-07 | s2-m8-salsa-medium-blonde-mv-medrefs-s1 | SCAIL-2 (animate-multiview) | 6 | 1 | 832×480 × 81 | 76 | 0.057 | – | waist-up cropped refs: proper medium shot, large face | `runs/s2-m8-salsa-medium-blonde-mv-medrefs-s1-2026-12-07T07-22-29-477Z-351521` |
| 2026-12-07 | s2-m6-salsa-medium-vace14b-s1 | VACE 14B + CausVid | 4 | 1 | 832×480 × 81 | 167 | 0.125 | – | VACE depth after near-plane fix; generated studio | `runs/s2-m6-salsa-medium-vace14b-s1-2026-12-07T07-23-51-613Z-3d81ae` |
| 2026-12-07 | s2-m5-salsa-medium-blonde-mv-720p-s1 | SCAIL-2 (animate-multiview) | 6 | 1 | 1280×704 × 81 | 401 | 0.300 | – | 720p, but full body (full-body refs) | `runs/s2-m5-salsa-medium-blonde-mv-720p-s1-2026-12-07T07-26-43-581Z-c21417` |
| 2026-12-06 | RTX PRO 6000 Blackwell 96 GB (US-CO-1, Secure) | 2.69 | ~8 (pod boot + 79 GB weights in 336 s) | 102 | 4.46 (balance 15.00 → 10.54) | 51 generations; pod terminated and confirmed gone |
| 2026-12-06 | b2-vace1.3b-depth-s1 | VACE 1.3B | 20 | 1 | 832×480 × 81 | 75 | 0.056 | 0.0252 / 3.42° | generic face, right outfit; bright studio, orbit followed | `runs/b2-vace1.3b-depth-s1-2026-12-06T18-54-42-845Z-bacff3` |
| 2026-12-06 | b2-vace1.3b-depth-s2 | VACE 1.3B | 20 | 2 | 832×480 × 81 | 68 | 0.051 | 0.0236 / 3.56° | generic face, right outfit; bright studio, orbit followed | `runs/b2-vace1.3b-depth-s2-2026-12-06T18-56-30-612Z-cfbdb3` |
| 2026-12-06 | b2-vace1.3b-depth-s3 | VACE 1.3B | 20 | 3 | 832×480 × 81 | 68 | 0.051 | 0.0264 / 3.76° | generic face, right outfit; bright studio, orbit followed | `runs/b2-vace1.3b-depth-s3-2026-12-06T18-57-42-962Z-23d4e5` |
| 2026-12-06 | b1-scail2-e2e-turbo-s1-letterboxref | SCAIL-2 | 6 | 1 | 832×480 × 81 | 81 | 0.061 | 0.0439 / 2.64° | letterboxed ref -> flat side panels in output | `runs/b1-scail2-e2e-turbo-s1-letterboxref-2026-12-06T18-59-05-934Z-a2a565` |
| 2026-12-06 | b1-scail2-e2e-turbo-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 55 | 0.041 | 0.0259 / 2.26° | strong identity; hair moves naturally | `runs/b1-scail2-e2e-turbo-s1-2026-12-06T19-01-07-615Z-9a0f8a` |
| 2026-12-06 | b1-scail2-e2e-turbo-s2 | SCAIL-2 | 6 | 2 | 832×480 × 81 | 55 | 0.041 | 0.0335 / 3.30° | strong identity; hair moves naturally | `runs/b1-scail2-e2e-turbo-s2-2026-12-06T19-02-06-508Z-98835c` |
| 2026-12-06 | b1-scail2-e2e-turbo-s3 | SCAIL-2 | 6 | 3 | 832×480 × 81 | 54 | 0.041 | 0.0286 / 2.68° | strong identity; hair moves naturally | `runs/b1-scail2-e2e-turbo-s3-2026-12-06T19-03-06-235Z-42ca07` |
| 2026-12-06 | b1-scail2-pose-turbo-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 55 | 0.041 | 0.0409 / 4.72° | identity good; pose follows less tightly than e2e | `runs/b1-scail2-pose-turbo-s1-2026-12-06T19-04-05-621Z-ebd36f` |
| 2026-12-06 | b1-scail2-pose-turbo-s2 | SCAIL-2 | 6 | 2 | 832×480 × 81 | 55 | 0.041 | 0.0463 / 4.19° | identity good; pose follows less tightly than e2e | `runs/b1-scail2-pose-turbo-s2-2026-12-06T19-05-05-251Z-871126` |
| 2026-12-06 | b1-scail2-pose-turbo-s3 | SCAIL-2 | 6 | 3 | 832×480 × 81 | 55 | 0.041 | 0.0396 / 3.94° | identity good; pose follows less tightly than e2e | `runs/b1-scail2-pose-turbo-s3-2026-12-06T19-06-06-509Z-99c3bb` |
| 2026-12-06 | b3-scail2-e2e-turbo-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 54 | 0.040 | 0.0332 / 4.36° | accurate jumps; hair puffs up on vertical moves | `runs/b3-scail2-e2e-turbo-s1-2026-12-06T19-07-06-517Z-489db8` |
| 2026-12-06 | b3-scail2-pose-turbo-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 52 | 0.039 | 0.0372 / 5.95° | as e2e, looser arms | `runs/b3-scail2-pose-turbo-s1-2026-12-06T19-08-05-268Z-a1a4ac` |
| 2026-12-06 | b1-scail2-e2e-base40-s1 | SCAIL-2 | 40 | 1 | 832×480 × 81 | 615 | 0.460 | 0.0299 / 2.89° | no visible gain over 6-step turbo | `runs/b1-scail2-e2e-base40-s1-2026-12-06T19-09-01-646Z-1bc407` |
| 2026-12-06 | b2-vace14b-causvid-s1 | VACE 14B | 4 | 1 | 832×480 × 81 | 48 | 0.036 | 0.0193 / 2.63° | best accuracy; full studio, outfit right, generic face | `runs/b2-vace14b-causvid-s1-2026-12-06T19-19-21-813Z-1f7cd7` |
| 2026-12-06 | b4-scail2-chunk1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 106 | 0.079 |  | chunk 1 of 2 (includes model reload) | `runs/b4-scail2-chunk1-2026-12-06T19-20-20-189Z-93a862` |
| 2026-12-06 | b4-scail2-chunk2 | SCAIL-2 extend | 6 | 1 | 832×480 × 81 | 52 | 0.039 |  | extends chunk 1 from its last 5 frames; no visible seam | `runs/b4-scail2-chunk2-2026-12-06T19-22-11-795Z-13b3ff` |
| 2026-12-06 | b2-twopass-vace1.3b | SCAIL-2 replace | 6 | 1 | 832×480 × 81 | 54 | 0.040 | 0.0246 / 4.36° | VACE scene + SCAIL identity: works | `runs/b2-twopass-vace1.3b-2026-12-06T19-23-09-394Z-382b83` |
| 2026-12-06 | b2-twopass-vace14b | SCAIL-2 replace | 6 | 1 | 832×480 × 81 | 55 | 0.041 | 0.0204 / 3.20° | best-looking orbit shot of batch 2 | `runs/b2-twopass-vace14b-2026-12-06T19-24-08-179Z-5c3536` |
| 2026-12-06 | b1-scail2-e2e-multiview-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 68 | 0.051 | 0.0287 / 2.56° | no visible change vs single ref | `runs/b1-scail2-e2e-multiview-s1-2026-12-06T19-25-09-151Z-649503` |
| 2026-12-06 | b2-scail2-e2e-multiview-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 62 | 0.046 | 0.0209 / 3.99° | no visible change at +-15 deg orbit | `runs/b2-scail2-e2e-multiview-s1-2026-12-06T19-26-23-869Z-f50cd1` |
| 2026-12-06 | b2-scail2-e2e-frontonly-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 54 | 0.040 | 0.0206 / 3.97° | control for multiview | `runs/b2-scail2-e2e-frontonly-s1-2026-12-06T19-27-30-750Z-962934` |
| 2026-12-06 | b2-twopass-multiview | SCAIL-2 replace | 6 | 1 | 832×480 × 81 | 62 | 0.046 | 0.0265 / 4.51° | no visible change vs single ref at +-15 deg | `runs/b2-twopass-multiview-2026-12-06T19-28-30-219Z-eba281` |
| 2026-12-06 | qwenedit-mj6 | Qwen-Image-Edit-2511 | 30 | 1 | 1664×928 image | 105 | 0.079 |  | turnaround from full-body MJ image: 4 good panels | `runs/qwenedit-mj6-2026-12-06T19-30-45-616Z-309615` |
| 2026-12-06 | qwenedit-mj4 | Qwen-Image-Edit-2511 | 30 | 1 | 1664×928 image | 51 | 0.038 |  | from close-up only: invented outfit, generic face | `runs/qwenedit-mj4-2026-12-06T19-32-34-310Z-19a539` |
| 2026-12-06 | b3-blonde-scail2-mv | SCAIL-2 | 6 | 1 | 832×480 × 81 | 162 | 0.121 | 0.0357 / 4.48° | MJ character via Qwen turnaround, 4 views: identity holds | `runs/b3-blonde-scail2-mv-2026-12-06T19-34-39-437Z-fa972f` |
| 2026-12-06 | b2-blonde-vace14b | VACE 14B | 4 | 1 | 832×480 × 81 | 116 | 0.087 | 0.0197 / 2.70° | neon 80s studio from prompt; outfit right | `runs/b2-blonde-vace14b-2026-12-06T19-37-26-389Z-a98436` |
| 2026-12-06 | b2-blonde-twopass | SCAIL-2 replace | 6 | 1 | 832×480 × 81 | 126 | 0.094 | 0.0241 / 3.17° | neon studio + locked identity | `runs/b2-blonde-twopass-2026-12-06T19-39-27-198Z-ecfdd8` |
| 2026-12-06 | duo-scail2-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 61 | 0.046 |  | two performers keep own identity + motion; split bg comes from ref | `runs/duo-scail2-s1-2026-12-06T19-41-39-236Z-eba7ef` |
| 2026-12-06 | duo-scail2-s2 | SCAIL-2 | 6 | 2 | 832×480 × 81 | 54 | 0.041 |  | two performers keep own identity + motion; split bg comes from ref | `runs/duo-scail2-s2-2026-12-06T19-42-46-128Z-b707a1` |
| 2026-12-06 | b2-style-clay | VACE 14B | 4 | 1 | 832×480 × 81 | 94 | 0.070 |  | style prompt mostly ignored with 4-step CausVid: generic CG look | `runs/b2-style-clay-2026-12-06T19-43-45-221Z-63c2b7` |
| 2026-12-06 | b2-style-anime | VACE 14B | 4 | 1 | 832×480 × 81 | 34 | 0.026 |  | style prompt mostly ignored with 4-step CausVid: generic CG look | `runs/b2-style-anime-2026-12-06T19-45-23-298Z-d2231a` |
| 2026-12-06 | b2-style-painterly | VACE 14B | 4 | 1 | 832×480 × 81 | 35 | 0.026 |  | style prompt mostly ignored with 4-step CausVid: generic CG look | `runs/b2-style-painterly-2026-12-06T19-46-00-355Z-58bd8f` |
| 2026-12-06 | b6-scail2-720p-s1 | SCAIL-2 | 6 | 1 | 1280×704 × 81 | 236 | 0.176 | 0.0174 / 3.93° | face recognizable; ~4x the 480p cost | `runs/b6-scail2-720p-s1-2026-12-06T19-46-40-030Z-09a0d3` |
| 2026-12-06 | b2-style-anime-base20 | VACE 14B | 20 | 1 | 832×480 × 81 | 307 | 0.229 |  | no speed LoRA, 20 steps, cfg 5 | `runs/b2-style-anime-base20-2026-12-06T19-50-48-125Z-7083d3` |
| 2026-12-06 | b7-chunk1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 119 | 0.089 |  | 15 s shot in 3 chunks; seams invisible, face softens slightly by chunk 3 | `runs/b7-chunk1-2026-12-06T19-56-23-855Z-0fcb55` |
| 2026-12-06 | b7-chunk2 | SCAIL-2 extend | 6 | 1 | 832×480 × 81 | 54 | 0.041 |  | 15 s shot in 3 chunks; seams invisible, face softens slightly by chunk 3 | `runs/b7-chunk2-2026-12-06T19-58-28-149Z-4adad8` |
| 2026-12-06 | b7-chunk3 | SCAIL-2 extend | 6 | 1 | 832×480 × 81 | 54 | 0.040 |  | 15 s shot in 3 chunks; seams invisible, face softens slightly by chunk 3 | `runs/b7-chunk3-2026-12-06T19-59-28-516Z-2d9dc0` |
| 2026-12-06 | b8-orbit90-frontonly | SCAIL-2 | 6 | 1 | 832×480 × 81 | 54 | 0.041 |  | 90 deg orbit, front ref only: background leaks from driving render | `runs/b8-orbit90-frontonly-2026-12-06T20-00-28-599Z-c6a938` |
| 2026-12-06 | b8-orbit90-multiview | SCAIL-2 | 6 | 1 | 832×480 × 81 | 62 | 0.047 |  | 90 deg orbit, 4 views: clean and stable | `runs/b8-orbit90-multiview-2026-12-06T20-01-28-741Z-446f09` |
| 2026-12-06 | qwen-duo-plate | Qwen-Image-Edit-2511 | 30 | 1 | 1248×720 image | 145 | 0.108 |  | "image 1/2" prompt: duplicated the blonde | `runs/qwen-duo-plate-2026-12-06T20-02-36-418Z-1300dc` |
| 2026-12-06 | duo-sharedbg-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 136 | 0.101 |  | shared backdrop, but identities drift (no clean 2-person ref) | `runs/duo-sharedbg-s1-2026-12-06T20-05-05-015Z-1d58a0` |
| 2026-12-06 | b9-relaxedarms-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 55 | 0.041 | 0.0253 / 3.31° | arm fix: natural hanging arms; tracking unchanged | `runs/b9-relaxedarms-s1-2026-12-06T20-07-28-338Z-5da5c3` |
| 2026-12-06 | b9-relaxedarms-s2 | SCAIL-2 | 6 | 2 | 832×480 × 81 | 55 | 0.041 | 0.0303 / 2.37° | arm fix: natural hanging arms; tracking unchanged | `runs/b9-relaxedarms-s2-2026-12-06T20-08-27-771Z-a8d732` |
| 2026-12-06 | b10-medium-shot-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 55 | 0.041 |  | --framing medium: recognizable face at 480p cost; gaze slightly down | `runs/b10-medium-shot-s1-2026-12-06T20-09-31-896Z-70d9f1` |
| 2026-12-06 | b11-hero-vace14b-720p | VACE 14B | 4 | 3 | 1280×704 × 81 | 159 | 0.119 |  | 720p neon studio pass | `runs/b11-hero-vace14b-720p-2026-12-06T20-10-34-821Z-9f2755` |
| 2026-12-06 | b11-hero-twopass-720p | SCAIL-2 replace | 6 | 1 | 1280×704 × 81 | 267 | 0.200 |  | HERO: 720p, MJ character, 4 views, relaxed arms, orbit, neon studio | `runs/b11-hero-twopass-720p-2026-12-06T20-13-21-172Z-9bdc3e` |
| 2026-12-06 | b2-style-clay-base20 | VACE 14B | 20 | 1 | 832×480 × 81 | 306 | 0.229 |  | 20 steps: wooden toy more than clay | `runs/b2-style-clay-base20-2026-12-06T20-17-53-478Z-ef8f50` |
| 2026-12-06 | b2-style-painterly-base20 | VACE 14B | 20 | 1 | 832×480 × 81 | 253 | 0.189 |  | 20 steps: painted background, figure fairly realistic | `runs/b2-style-painterly-base20-2026-12-06T20-23-02-900Z-524f84` |
| 2026-12-06 | qwen-duo-plate-v2-s1 | Qwen-Image-Edit-2511 | 30 | 1 | 1248×720 image | 121 | 0.090 |  | "Picture 1/2" prompt: both women correct on one backdrop | `runs/qwen-duo-plate-v2-s1-2026-12-06T20-27-24-301Z-2fc6bc` |
| 2026-12-06 | qwen-duo-plate-v2-s2 | Qwen-Image-Edit-2511 | 30 | 2 | 1248×720 image | 59 | 0.044 |  | "Picture 1/2" prompt: both women correct on one backdrop | `runs/qwen-duo-plate-v2-s2-2026-12-06T20-29-28-623Z-7767c2` |
| 2026-12-06 | duo-qwenplate-s1 | SCAIL-2 | 6 | 1 | 832×480 × 81 | 139 | 0.104 |  | two performers with the Qwen plate: both identities correct | `runs/duo-qwenplate-s1-2026-12-06T20-30-43-381Z-a34965` |

## Sessions

| Date | GPU | $/h | Setup min | Total min | Total $ | Notes |
| --- | --- | --- | --- | --- | --- | --- |

## Open renderer handoff · 12 December 2026

Work branch `codex/enhanced-previs`, based on main through PR #12. Check
`git status -sb` before editing the shared checkout. Update this log when a
run finishes. Keep media, weights and run logs outside Git under the existing
asset and video roots. Paths below are relative to
`../../videos/neural-video-studio/experiments/`.

| Stage | Status | Evidence |
|---|---|---|
| A/B · LTX | Local and cloud tests completed. The two-stage 1080 renders improved faces but still showed motion artifacts. | `ltx-layout-A/`, `ltx-cloud-s05b/RESULTS.md` |
| C · independent stills | Three shots rendered. Costumes and room transferred. Fast faces degraded. | `ltx-C/BUILTIN.md`, `ltx-C/renders/RESULTS.md` |
| D · layout geometry | D1–D8 complete. Gray Jeniffer improved silhouettes. Faces and hands still broke. HappyWan remains the production baseline. | `mesh-pilot/RESULTS.md`, `ltx-D/RESULTS.md`, `ltx-D/happywan/` |
| E · JoyAI 1.1 | Package verified locally. GPU setup and output quality unverified at handoff. Check for existing outputs before renting. | `joyai-E/joyai-E.tar.gz`, expected outputs in `joyai-E/renders/` |

Use the [Experiment E instructions](../scripts/joyai/HANDOFF.md) after separate
budget approval. One operator handles rental, download and termination.
Record the GPU, elapsed setup and render times, total cost, results and
termination status here. Run the [local review](../README.md#joyai-pilot-experiment-e)
after download. Compare against the actual HappyWan clips at normal speed.
YuNet found a face in every solo frame, including visibly distorted ones.
Neither landmark confidence nor small joint error implies production quality.

## Hosted renders (HappyWan edit)

Per-shot requests, prompts and costs are in each production's `hosted/ledger.json`; see [HOSTED_RENDER.md](HOSTED_RENDER.md).

| Date | Production | Provider | Shots | Length | $ (list) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-09 | call-on-me-trio-v2 | OpenRouter (8) + fal (19) | 27 | 76 s | ≈ 5.94 + 10.40 | trio, one-bar cuts, slow-mo breaks; beat-exact. Light warmer from 0:15, where fal takes over |
| 2026-12-09/10 | call-on-me-trio-v2 fixes | fal | 4 | – | 2.00 | 5a/5b high knees without hand contact (arms now pump instead of jerking onto the hips); 9b recast as Scarlett (no back-to-back Isabella solos); 8 with the fixed relaxed hands |

## Baselines (closed API, December 2026)

Kling 2.6 Standard Motion Control via Fal: $0.07 per output second, 3 procedural takes. Adjusted joint error 0.024–0.026 torso lengths, angle error 3.1–4.6°, onset −33 ms. See [REPEATABILITY_EXPERIMENT.md](REPEATABILITY_EXPERIMENT.md).
