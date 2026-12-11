# Hosted video editing

The proven route since 8 December 2026: each shot's 3D previs (exact choreography, timing and camera) is restyled into photoreal video by **HappyWan's edit task**, with the cast's character sheets and one room image as references. The previs controls the motion and the cut, so the result is cut exactly on the beat, with sharp faces and no face pass, at about **$0.20 per finished second at 720p** (input plus output seconds). The other edit models we tried (Wan 3.0, Seedance 2.5 / 2.0 Mini, Runway Aleph 2, Flux Video Edit) were clearly worse, and prompt-only generation gives generic choreography. See [RESULTS_LOG.md](RESULTS_LOG.md).

The GPU-pod route (SCAIL-2, [SHOT_LISTS.md](SHOT_LISTS.md)) still works and is kept for close-up and floor experiments.

```sh
yarn dev                                                    # scrub the previs with music
yarn shots:hosted shots/NAME.json --dry-run                 # render previs, print prompts + estimate (free)
yarn shots:hosted shots/NAME.json --storyboard              # storyboard page (free)
yarn shots:hosted shots/NAME.json --storyboard --stills all --max-usd 2   # + one photo still per shot (~$0.05 each)
yarn shots:hosted shots/NAME.json --max-usd 20 --provider fal             # render, then cut final.mp4
yarn shots:hosted shots/NAME.json --max-usd 2 --only s05a,s05b           # render only some shots
```

## Choosing an adapter

| --model | Provider | Source seconds | Supported output | Image limit |
| --- | --- | --- | --- | --- |
| happywan (default, also alibaba/happywan) | OpenRouter by default or fal | 2–45 | 480p, 720p, 1080p | 50 |
| happywan-prime | fal | 2–45 | 480p, 720p, 1080p | 50 |
| kling4-flash-edit | fal | 3–20 | 720p | 10 |
| kling4-edit | fal | 3–30 | 720p, 1080p | 10 |

```sh
yarn shots:hosted shots/NAME.json --model kling4-flash-edit --dry-run
yarn shots:hosted shots/NAME.json --model happywan-prime --dry-run
```

All adapters default to 720p. Kling requires both dimensions at least 700 px. The new fal routes have been tested offline only. Motion fidelity needs evaluation on real returns.

Dry runs need local assets, Chrome and FFmpeg. They use offline list-price estimates and require no keys. Paid runs need FAL_KEY for storage and OPENROUTER_API_KEY when using OpenRouter. Keys come from .env. OpenRouter pricing is refreshed before paid submission. The cap applies to estimated requests for this invocation. Stills are a separate paid operation and cannot be combined with --dry-run.

**Never run a paid render without explicit approval of model, cost and cap.**

## Production fields for hosted renders

On top of the [shot-list format](SHOT_LISTS.md):

```jsonc
{
  "fps": 24, "width": 1280, "height": 704,          // HappyWan needs ≥ 24 fps input
  "cast": ["emma", "isabella", "scarlett"],          // ids in characters.json; cast[0] = main performer
  "castRoot": "images/characters/gpt-image",         // default; character sheets + characters.json
  "look": "productions/NAME/look.png",               // room, light and palette, sent with every shot
  "music": { "file": "music/track.m4a", "bpm": 126, "start": 0.298, "beatsPerBar": 4 },
  "sections": [{ "from": 0, "to": 7, "label": "intro" }, { "from": 16, "to": 23, "label": "drop", "kind": "beat" }],
  "shots": [
    { "id": "s05a-trio-high-knees-track", "motion": "animations/generated/kling-high-knees-jog-1.bvh",
      "bars": 1, "duration": 0, "speed": 0.965, "start": 0.3, "inPlace": true,
      "extras": [{ "x": -1.4, "z": -0.4 }, { "x": 1.4, "z": -0.4 }],    // backup dancers: cast[1], cast[2]
      "camera": "truck", "cameraAmount": 1.0, "azimuth": -20,
      "action": "the three women jog in place with high knees in sync, full of energy" },
    { "id": "s05b-isabella-high-knees-push", "cast": ["isabella"], "camera": "push", "lens": 70, "distance": 0.75, … }
  ]
}
```

- **Cast and extras:** `cast` names who plays the main performer and each extra, in order; a shot's own `cast` overrides it (e.g. a solo). Each extra dances the shot's motion unless given its own `motion`/`start`/`speed`.
- **Look image:** without one, each shot invents its own room. With one, all shots share the room, light and colours.
- **Camera:** `camera` static/orbit/push/pull/crane/truck with `cameraAmount`, `cameraFrom`/`cameraTo` (when the move runs), `lens` (mm), `azimuth`, `elevation`, `cameraHeight` (m), `distance` (fraction of the framing's own). `framing` adds `legs` (low, close on legs and feet).
- **`slowmo`:** the motion plays at this fraction of its speed and the prompt asks for slow motion; the shot keeps its length.
- **`handContact`:** pins hands that touch the hips or thighs in the source onto the rig's body. Use it for hands-on-hips moves; **turn it off for swinging arms** (running, high knees): it snaps a passing hand onto the hip, and the render copies the jerk.
- **`revision`** forces a fresh take. Motion, rig, renderer and dependency changes can rebuild the free previs. Paid takes and storyboard stills remain reusable when the uploaded content and request settings are unchanged. Two independent 72-frame exports of s05a produced identical SHA-256 hashes on the same machine. Only OpenRouter receives the seed.

## Inputs, timing and existing footage

The renderer exports the exact cut first. FFmpeg holds its final frame for up to three spare frames within the same started second, or longer to meet a minimum or whole-second constraint. This keeps camera timing independent of the model. Long holds may affect model output on very short shots.

Shared inputs live in `../../videos/neural-video-studio/productions/NAME/hosted/inputs/`. Each provider, model and resolution has its own `hosted/PROVIDER/MODEL/RESOLUTION/` directory, manifest, ledger, storyboard and final cut. A submitted request resumes by ID. Missing takes use previs in work-in-progress.mp4. A complete run produces final.mp4, previs.mp4 and final-vs-previs.mp4.

**Previous mixed-provider ledgers stay in place.** A new hosted run starts a separate cache and can quote every shot again. To apply timing correction to an existing completed manifest, give an unused output directory and keep the original production JSON and music available.

```sh
yarn shots:retime ../../videos/neural-video-studio/productions/call-on-me-trio-v2/hosted/hosted.json /tmp/trio-retimed
```

This offline command checks shot IDs and cut lengths and uses the first available recorded label for each shot. It never submits jobs.

Hosted assembly defaults to stretching the returned take across the padded input and trimming to the cut. For experimental motion matching, use `--motion-timing` on `shots:hosted` or the offline `shots:retime` command above. Placeholders are marked separately and never trigger review warnings.

Motion matching compares frame differences in nine image regions on the production clock. It tests native speed and the returned/input duration ratio within 10%, with offsets up to two frames. A correction needs correlation of at least 0.55 and an improvement over the current choice greater than 0.05. Otherwise it keeps native timing. Positive lag removes leading frames. Missing edges use held frames. Review `timing.json` for weak matches and held edges. Camera motion can dominate this heuristic. It cannot certify individual footfalls.

Validation on 11 December 2026 used the existing 27-shot trio renders. Assembly preserved 1,824 frames at 24 fps and 76 seconds of audio. The motion option changed speed for 19 shots from native playback and flagged 10 for review. In the saved `hosted/motion-review-pr12/final-vs-previs.mp4` comparison, the raised knee at frame 404 of the full edit matched the previs better with the original stretch in s05a. Keep motion matching opt-in. Run `yarn test` and `yarn build` for the regression suite and strict type check.

## Planning the edit

- **Cut on the music.** Measure the track (`yarn music:beats FILE`) and its sections by bass energy per bar. Workout moves go on bars with the beat; close-ups, breathers and slow-mo in the breaks; a relaxed close-up at the end.
- **Cut rhythm:** about 2 s (one bar at 120–130 BPM) in the drops, 2-bar slow-mo shots in breaks: about 25–30 cuts per minute. A moving camera nearly always.
- **Render chunks vs cuts:** a 2-bar take can be cut into two edit shots (e.g. `s05a` trio then `s05b` solo from the same motion, offset by one bar via `start`). Cost is per second, so the number of shots barely changes the price, but shorter takes make retakes cheap.
- **Variety:** never cut from one solo shot of a performer to another of the same performer (including into slow-mo); alternate performers, with wide trio shots between.
- **One provider per video:** OpenRouter and fal renders of the same request differ slightly in colour (fal came out warmer in v2). Render a whole video on one provider, or grade to match.

### Shorter edits of a song

`scripts/splice-bars.py` cuts a beat-exact edit from whole bars (inclusive ranges, counted as in `beats.py`), with an equal-power crossfade at each bar line, so the edit keeps the original grid:

```sh
python3 scripts/splice-bars.py "song.m4a" "song (edit).wav" --bpm 126 --first-beat 0.298 --bars 0-23,52-77
```

## Known artefacts and fixes

- **Splayed thumbs (fixed 2026-12-09):** extracted motion has no fingers, so the rig adds a relaxed curl and tucks the thumb toward the palm (`src/animation/bvhMotion.ts`). Mixamo FBX rigs carry a zero-length duplicate of each finger joint, which made the curl silently do nothing before; renders made earlier show flat hands with the thumb out. HappyWan copies the previs hands faithfully.
- **Content filter (fal):** stricter than OpenRouter; neutral wording is applied automatically.
- **Short returns** can be checked against the previs using `--motion-timing`. Inspect flagged shots in final-vs-previs.mp4.

## Results

| Production | Shots | Length | Spend (list) | Notes |
| --- | --- | --- | --- | --- |
| call-on-me-trio-v2 (9 Dec) | 27 | 76 s | ≈ $5.94 OpenRouter + $10.40 fal | trio with lead and two backup dancers, one-bar cuts, slow-mo breaks; private (commercial track) |
| v2 fixes (9–10 Dec) | 4 re-renders | – | $2.00 fal | 5a/5b high knees without hand contact, 9b recast (no back-to-back solo), 8 with fixed hands |
