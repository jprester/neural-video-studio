# Motion library (CMU motion capture)

Free, license-clear motion for the performers, without recording our own. Clips are retargeted onto the character rig at render time (`src/animation/bvhMotion.ts`), so any `.bvh` from the library works wherever a Mixamo FBX did.

## Source and license

- **CMU Graphics Lab Motion Capture Database** (mocap.cs.cmu.edu), BVH conversion by Bruce Hahne (cgspeed), fetched from the GitHub mirror `una-dinosauria/cmu-mocap` on 6 December 2026.
- From the release's `READMEFIRST.txt`: "CMU places no restrictions on the use of the original dataset, and I (Bruce) place no additional restrictions on the use of this particular BVH conversion." CMU asks for credit: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217."
- Files live outside the repo in `../../assets/animations/cmu/` along with `READMEFIRST.txt` and the full clip index (`cmu-mocap-index-text.txt`, about 2,500 clips). To add one: `curl -sfLO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/<SSS>/<SS_CC>.bvh`, where `SSS` is the subject number padded to three digits.

## Using a clip

```sh
yarn export:passes --mode native --animation animations/cmu/14_06.bvh \
  --animation-start 1 --label cmu14_06-jacks
```

- `--animation-start` takes seconds into the clip. Every CMU clip opens with a T-pose calibration frame, so start at ≥1 s.
- `--in-place true` removes horizontal travel. Use it for travelling dances (salsa) with a fixed camera.
- `--framing medium` works too, but pick an upright window. A deep lunge or split drops out of a waist-up frame.
- Browse all downloaded clips on the instructor rig in `../../videos/neural-video-studio/motion-library/index.html` (one tile per 0.5 s).

## How the retarget works

Rest poses differ between the CMU skeleton and Mixamo rigs, so copying local rotations would twist limbs. Instead, every frame:

1. The pelvis is placed from the source root, scaled by leg-length ratio, turned so the performer starts facing the camera, centred on the shot window and grounded on its lowest foot.
2. Pelvis and chest are aligned with an up/right basis (spine direction plus hip or shoulder line).
3. Each limb segment (upper arm, forearm, thigh, shin, foot) and the neck are aimed along the source segment's world direction.

The character keeps its own proportions. Not transferred: twist around a bone's own axis (forearm roll, head roll), fingers, and foot contact cleanup. Feet can slide slightly where the source and character leg ratios differ.

## Downloaded clips (20)

| Clip | Length | Content | Suggested start |
| --- | --- | --- | --- |
| 13_29 | 38 s | jumping jacks, side twists, bend over, squats | 1 |
| 14_06 | 45 s | jumping jacks, jog, squats, side twists, stretches | 1 (jacks), 8 (squats), 18 (side bends) |
| 22_15 / 22_16 / 23_16 | 4 s | alternating / synchronized jumping jacks (two-person pairs) | 1 |
| 42_01 | 10 s | stretch: head, shoulders, arms, legs | 1 |
| 86_05 | 70 s | walking, jumping jacks, one-foot jumps, punches | 1 |
| 15_04 | 188 s | everyday actions; dance: Egyptian walk, the Dive, the Twist, Cabbage Patch | browse |
| 05_02 / 05_11 | 9 / 5 s | modern dance: expressive arms, pirouette, sideways steps | 1 |
| 55_02 | 18 s | lambada | 2 |
| 60_01 / 61_01 | 19 s | salsa (with `--in-place true`) | 3 full, 9 medium |
| 93_03 / 93_04 | 4 s | Charleston | 1 |
| 90_30 | 12 s | Russian dance | 1 |
| 111_05 / 113_04 | 8 s | dance | 1 |
| 120_05 | 11 s | "Mickey" dance | 1 |
| 138_01 | 7 s | marching | 1 |

22/23 pairs were captured together, so they are a starting point for two-performer shots.
