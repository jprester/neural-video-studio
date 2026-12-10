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

The character keeps its own proportions. Not transferred: twist around a bone's own axis (forearm roll, head roll), fingers, and foot contact cleanup. Instead of finger motion the rig gets a fixed relaxed hand: a gentle curl per knuckle and the thumb tucked toward the palm (`fingerCurls` in `src/animation/bvhMotion.ts`). Mixamo FBX rigs hold a zero-length duplicate of each finger joint as its first child; the code skips it (before 9 December 2026 it didn't, so the curl silently did nothing and renders copied splayed rest-pose thumbs). Feet can slide slightly where the source and character leg ratios differ.

## Downloaded clips (107)

`yarn motion:library` renders an overview sheet for every clip on the instructor rig (only clips that lack one) and writes `../../videos/neural-video-studio/motion-library/index.html`, grouped by category. Each tile is 0.5 s, so tile *n* (from 0) sits at *n*/2 s: use that as `start` in a shot list.

| Category | Clips | Highlights |
| --- | --- | --- |
| Fitness & cardio | 12 | 13_29–31, 14_06/14_14/14_20 (jacks, squats, side twists), 22/23 pairs (two-person jacks and squats), 86_* (mixed workouts) |
| Stretch & yoga | 16 | 42_01, 111_38–41, 113_28–29 (yoga), 114_10/12 |
| Modern dance | 25 | subject 05 (arabesques, pirouettes, jetés), 49_* (balances, arching arms) |
| Social & street dance | 46 | salsa (60, 61), Charleston (93, 103), Indian dance (94), lambada, Russian dance, breakdance, the Twist/Cabbage Patch (15_04/05) |
| Marching | 6 | 91_19, 111_13, 113_09, 138_01–03 |
| Boxing | 2 | 13_17, 14_01 (cardio-boxing material) |

Travelling dances (salsa, Indian dance) need `"inPlace": true` with a fixed camera. Mixamo's dance clips also work (`.fbx`), but they are mostly salsa, hip hop and breakdance rather than aerobics.

## Motion from generated video

For moves no library has (80s aerobics: grapevines, knee lifts, step-touch arm patterns), generate a short clip with any video model and extract the motion. Generated footage is original, so there is no rights question about the choreography.

1. **Generate** (by hand, in Grok, Kling or Midjourney): full body head to toe with the feet always visible, a locked-off camera, one performer on a plain contrasting backdrop, fitted clothing, a front or three-quarter view, one move per clip, 5–10 s. Make several takes and keep the cleanest. Put them in `../../assets/motion-sources/`.
2. **Extract** 3D motion on a GPU pod with a video-to-SMPL model. GVHMR is the first choice because its root and foot motion are grounded in the world; NLF is the fallback.
3. **Convert:** `yarn motion:from-smpl hmr4d_results.pt ../../assets/animations/generated/grapevine-kling-1.bvh --fps 30`. The converter also reads `.npz` and AIST++ `.pkl` files (`--up z` for AMASS). It writes a BVH with CMU joint names, so no other code changes.
4. **Check and use:** `yarn motion:library` adds the clip to the index under "Generated". Then name it in a shot list like any CMU clip.

**Pilot result (7 December 2026):** six Kling 4.0 Flash clips (5 s each, start frame from the local image model, prompts in `../../assets/motion-sources/kling/PROMPTS.md`) went through GVHMR on an A100 pod ($0.46, see `scripts/gvhmr/README.md`). All six extracted cleanly: the SMPL fit overlays the generated performer closely, and the converted BVH drives the instructor rig in sync with the source, including lunges, knee lifts and overhead presses. The motion is only as good as the generated clip: where Kling simplified the footwork (V-step, grapevine), the extraction faithfully reproduces the simplified version. The clips are in `animations/generated/kling-*.bvh`; the side-by-side review is `../../videos/neural-video-studio/motion-extraction/2026-12-07/index.html`.

**Prerequisite for step 2:** GVHMR and NLF need the SMPL/SMPL-X body model files. These require a free registration at the SMPL project site, under a non-commercial license. Check the terms before registering. Only the user can do this, and the files must stay outside the repo.

**Batches 5 and 6 (8 December 2026):** 15 more Kling 4.0 Flash clips (prompts in `../../assets/motion-sources/kling/PROMPTS.md`): 8 standing replacements for the floor moves (kickbacks, knee crunches, side leg raises, hip circles, step with arm sweeps, windmill toe touches, heel digs, march with arm circles) and 7 hip and groove moves (hip sways, hip bumps, twist, figure-eight hips, squat hip sway, side-step hip pop, samba bounce). All 15 extracted and converted (GVHMR on an A100 SXM, $0.76). Groove moves are now the preferred vocabulary for routines. Review: `../../videos/neural-video-studio/motion-extraction/2026-12-08/index.html`.

**Gesture clips (9 December 2026):** neck-roll-shrug, hair-flick, head-back-exhale and over-shoulder-look went through the same GVHMR route on a RunPod A100 ($0.21, about 50 s per clip) and were converted with `yarn motion:from-smpl … --fps 24` into `animations/generated/kling-*-1.bvh`. Head rotation comes through, though weaker than in the source (the neck roll reads as tilts rather than a full circle), so close-ups also name the gesture in the prompt. Turn hand contact off for these: their hands hang by the thighs, and contact pulls the arms outward. Overlays: `../../videos/neural-video-studio/motion-extraction/2026-12-09/`.
