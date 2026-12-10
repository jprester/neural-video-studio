# Shot lists: from previs to a finished cut

> The same shot lists also drive the **hosted route** (previs → HappyWan edit), the current way to finish a video: see [HOSTED_RENDER.md](HOSTED_RENDER.md) for its extra fields (cast, extras, look image, camera moves, slow motion, `revision`). This page covers the format and the GPU-pod (SCAIL-2) route.

A production is one JSON file in `shots/`: a performer, a scene, and an ordered list of shots. Three commands turn it into video, and `yarn dev` previews it before any GPU time is spent.

```sh
yarn dev                                        # previs player: scrub the whole routine
yarn shots:compile shots/golden-hour-v1.json    # passes, chunks, previs.mp4, GPU session plan
yarn comfy:batch ../../videos/neural-video-studio/productions/golden-hour-v1/session.json --server URL
yarn shots:assemble shots/golden-hour-v1.json   # final.mp4 + final-vs-previs.mp4
```

The previs and the export share `src/timeline/shotList.ts`, so a frame in the app is pixel-identical to the frame sent to the GPU (checked on golden-hour-v1, shot 1, frame 40).

## Format

```jsonc
{
  "title": "Golden Hour Aerobics · routine v1",
  "fps": 16, "width": 832, "height": 480,            // multiples of 32; 1280×704 for 720p
  "character": "models/mixamo/jeniffer.fbx",           // under the asset root
  "performer": {
    "description": "A young woman with …",             // start of every prompt
    "reference": { "front": "…/blonde_front.png",      // under the media root;
                   "side": "…", "back": "…", "closeup": "…" }  // front only, or all four
  },
  "scene": "plain light gray studio backdrop, soft even lighting.",
  "seed": 1,
  "shots": [
    { "id": "s01-jacks", "motion": "animations/cmu/14_06.bvh", "start": 1, "duration": 5,
      "action": "does energetic jumping jacks" },
    { "id": "s02-salsa-medium", "motion": "animations/cmu/60_01.bvh", "start": 9, "duration": 5,
      "framing": "medium", "inPlace": true, "camera": "orbit", "orbitDegrees": 40,
      "action": "dances salsa with loose hips" }
  ]
}
```

Medium shots automatically use waist-up references (verified in session 3). Avoid medium framing for overhead-arm moves (the hands leave the frame) and for moves that step wide (the in-place, waist-up camera reads as a jerky zoom). Session-4 review: medium works for knee lifts, which stay in place with the hands in front of the body. SCAIL-2 takes its framing from the reference images, not the driving video (session 2). Give your own in `performer.referenceMedium` (front/side/back); otherwise the compiler crops the top 55% of each full-body view into `productions/<name>/refs/`. The close-up view is used as is.

Per shot: `motion` (a CMU `.bvh` or Mixamo FBX), `start` (seconds into the clip; see [MOTION_LIBRARY.md](MOTION_LIBRARY.md) for good windows), `duration` (seconds in the edit), `framing` (`full` or `medium`), `camera` (`static` or `orbit` with `orbitDegrees`), `inPlace`, `action` (prompt text), and an optional `seed`.

The prompt is `description, action, framing phrase, scene` plus a fixed quality sentence, shown per shot in the app.

## What the compiler does

- **Passes:** for each shot it exports RGB, mask and depth. A shot whose settings haven't changed reuses its passes, so editing one shot re-renders only that shot.
- **Chunks:** a shot renders 81 + 76k frames, the smallest number that covers its duration. It is cut into 81-frame chunks that overlap by 5 frames.
- **Previs:** `previs.mp4` is every shot trimmed to its duration and joined, with no GPU involved.
- **Session plan:** `session.json` gives each shot's first chunk SCAIL-2 animate and each later chunk SCAIL-2 extend, which uploads the previous chunk's output. A 4-view reference switches to the multiview workflows. `comfy:batch` resolves the chaining at run time.
- **Lead frames:** SCAIL-2 can show a fading white blob for about 5 frames at the start of a render (a leak from the reference images). The edit skips up to 6 leading frames when the render has spare ones, and the previs and app skip the same frames, so they stay aligned. A 4.5 s shot at 16 fps (72 of 81 frames) gets the full 6; a 5 s shot (80 of 81) only 1, so prefer shots of 4.6 s or less, or longer than 5.1 s.
- **Assembly:** joins each shot's chunks, dropping the 5 repeated frames, trims to the cut and concatenates the shots. It also stacks the previs above the result for comparison.

Everything goes to `../../videos/neural-video-studio/productions/<name>/`.

## Not yet

- Cuts are hard cuts.
- On the SCAIL route, a shot has one performer, and each shot starts from the reference image, so wardrobe and lighting continuity rest on the reference and prompt. The hosted route has casts with backup dancers and a shared room image: see [HOSTED_RENDER.md](HOSTED_RENDER.md).
- Music and beat-aligned cuts are supported (below).

## Music and cutting on the beat

A production can carry a soundtrack (`music`), and shots can be measured in bars instead of seconds:

```json
"music": { "file": "music/track.m4a", "bpm": 126.3, "start": 31.43, "beatsPerBar": 4 },
"shots": [{ "id": "s01", "bars": 2, "duration": 0, "speed": 0.963, "start": 0.431, ... }]
```

- `music.file` sits under the asset root (`../../assets/music/`). The edit's frame 0 plays the file at `music.start`. Pick a downbeat, ideally where a section starts.
- A `bars` shot ends on the frame nearest its bar line, counted from the start of the edit, so rounding never accumulates. At 126.3 BPM and 16 fps, 2 bars come out as 61, 61, 60, … frames.
- `speed` is the motion's playback rate (BVH only). Set it to `track BPM / move tempo` so the steps fall on the beat, and set `start` so that a foot plant lands on the shot's first frame.
- The previs and `final.mp4` include the music (AAC), and `final-vs-previs.mp4` carries it too.

`yarn music:beats FILE` (numpy and FFmpeg only) prints the tempo, the tempo of each half (to show drift) and the phase of the first beat. It can't tell a downbeat from beats 2–4, so check where the bass comes in: for "Call on Me", every bass entry fell on beat index 2 mod 4. Hence the downbeat at 31.43 s, not 30.48 s.

Routine v3 (`shots/golden-hour-v3.json`) covers 16 bars from the drop at 31.43 s. Its 8 shots last 2 bars each, 30.4 s in all. The move tempi were measured from the hip-height autocorrelation of each BVH: step-touch 131, knee lifts 152, hamstring curls 125 and side lunges 54.5 (half time) steps per minute.

The track ("Call on Me", radio mix) is the user's purchased copy. It stays outside the repository and is for private use only: publishing the video would need a sync licence. The choreography and shots are original and don't recreate the song's music video.

Session-4 review: strict beat lock (one step per beat) made the opening moves look sluggish against the track. Energy matters more than exact phase, so the opening shots run at 1.1× (step-touch) and 1.0× (knee lifts). Hamstring curls (shots 5–6) lose the hands and blur, because the arms swing close to the body; they're due for replacement.

## Floor moves

Floor moves (`shots/golden-hour-v4.json`, s09–s10) need nothing special in the shot list:
- **Facing:** the retargeter turns the torso normal toward the camera. When that normal is mostly vertical (lying on the back or front), it turns the hip axis toward the camera instead, which gives a side view.
- **Grounding:** joints are grounded with per-joint flesh radii. The renderer then drops BVH performances so their lowest mesh point over the shot touches the floor, if it is more than 2 cm off. This also lowers standing moves by a few centimetres, because the old toe-joint grounding left the soles slightly above the floor.
- **Camera and floor cue:** the full-framing fit frames the whole motion envelope, so a lying figure gets a wide, side-on camera. SCAIL takes the setting from the reference images, so a floor shot needs a floor in them: give it a per-shot `"reference": {"front": "refs/floor/floor-back-1.png"}` (her lying on a mat, under the media root) and a `"scene"` that mentions the mat on the floor (`shots/ab-floor-ref.json`). Without that she levitates (session 5); a raised camera alone (`"elevation": 20`) did not help and made glute bridges render as standing (session 6).
- **Kling:** generate floor clips in 16:9 from a start frame already on the mat (`start-frames/floor-*.png`). Otherwise half the clip is spent getting down.

## What SCAIL-2 sees

The SCAIL jobs send the **rendered previs video** (`scail/driving.mp4`, the RGB pass) as `pose_video`, plus the person mask (`driving_mask_e2e.mp4`) and the reference images. The model derives pose from that video. The separate `scailPose` skeleton pass is exported but not used by these workflows. Session 6 tested a character swap: X Bot and jeniffer driving the same shot gave almost identical renders, so SCAIL reads the pose rather than the look. Close-ups are the exception. When hands touch the head, the previs head must be realistically sized, so close-ups set `"character"` per shot.

## Per-shot overrides

- `framing`: `full`, `medium` (waist-up) or `closeup` (chest-up). Medium and close-up shots get cropped references automatically.
- `character`: the rig for this shot (e.g. a realistic head for close-ups).
- `reference` / `scene`: replace reference views and the scene text for one shot (floor moves).
- `smooth`: motion smoothing window in seconds; defaults to 0.15 for close-ups, which hides extraction jitter.
- `handContact`: keep hands that touch the hips or thighs in the source on the rig's body. Leave it off for swinging arms (running, high knees): it snaps a passing hand onto the hip.
- `revision`: bump to re-render a shot after a code fix the cache can't see (rig, retargeting).
- Camera and cast fields (`camera`, `cameraAmount`, `lens`, `azimuth`, `distance`, `slowmo`, `extras`, `cast`, …): see [HOSTED_RENDER.md](HOSTED_RENDER.md).
- Put an expression cue in every `action` ("smiling at the camera"): the best-rated shot so far had one.
