# Hosted render: previs → HappyWan edit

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

`--provider openrouter` (default, `alibaba/happywan`) or `fal` (`alibaba/happy-wan/edit-video`). Both need `FAL_KEY` (OpenRouter's route uses fal storage to upload the previs), and OpenRouter also needs `OPENROUTER_API_KEY`. Keys come from `.env`, which git ignores. A shot rendered on either provider counts as rendered. `--resolution 480p|720p|1080p` (default 720p). `--max-usd` caps the whole run; nothing is sent if the estimate is higher.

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
- **`revision`:** previs and renders are cached by the export arguments and motion files. After a fix to rig or retargeting code, bump a shot's `revision` to render that shot again; other shots stay cached.

## What the script does

1. **Previs** per shot at exactly its cut length (one-bar shots render 2 s, fal's minimum input, and are trimmed at assembly). Cached in `hosted.json`.
2. **Prompt:** the shot's camera and framing, the cast with each sheet's look, the action, and the room from the look image. On fal, `neutralWording` swaps phrases its content filter flags (hip sways, hands on hips, high-cut leotard, …) for neutral fitness wording.
3. **Render** one shot at a time. `ledger.json` records every request, its prompt, cost and output, so a job that was already submitted is collected rather than sent again.
4. **Assemble:** each render is retimed to its exact cut length and cut on the bar line, with the music. Until all shots are rendered, the previs stands in (`work-in-progress.mp4`). Then `final.mp4`, `previs.mp4` and `final-vs-previs.mp4`.

Everything goes to `../../videos/neural-video-studio/productions/NAME/hosted/`.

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
- **Short returns:** HappyWan can return a few frames short; assembly retimes to the exact cut.

## Results

| Production | Shots | Length | Spend (list) | Notes |
| --- | --- | --- | --- | --- |
| call-on-me-trio-v2 (9 Dec) | 27 | 76 s | ≈ $5.94 OpenRouter + $10.40 fal | trio with lead and two backup dancers, one-bar cuts, slow-mo breaks; private (commercial track) |
| v2 fixes (9–10 Dec) | 4 re-renders | – | $2.00 fal | 5a/5b high knees without hand contact, 9b recast (no back-to-back solo), 8 with fixed hands |
