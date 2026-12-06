# Milestone 1 validation — 2026-12-06

Implemented a local sunlit studio, articulated procedural adult proxy, original eight-beat step-touch at adjustable tempo, fixed and gentle orbit cameras, and play/pause/scrub/restart controls. No paid or local AI generation adapter was integrated.

## Reproduce

```sh
yarn install --frozen-lockfile
yarn build
yarn test
yarn check:preview
yarn export
```

Validated on Node 22.20.0, Yarn 1.17.3, installed Google Chrome, and FFmpeg 8.1.2. Dependencies are locked in `yarn.lock`.

## Reference artifact

Output relative to repository root:

`../../videos/neural-video-studio/reference-2026-12-06T13-17-49-707Z/reference.mp4`

The adjacent manifest records production settings, frame hashes and full ffprobe output. Timestamped directories preserve earlier captures, including an incomplete initial capture where the Playwright browser binary was absent.

| Check | Result |
| --- | --- |
| Duration | 5.000000 seconds |
| Decoded frames | 150, indices 0–149 |
| Resolution / aspect | 1280×720 / 16:9 |
| Frame rate | 30/1 FPS |
| Codec / pixel format | H.264 / yuv420p |
| Out-of-order recapture | Frames 0, 75, 149 match SHA-256 hashes |
| TypeScript and production build | Passed |
| Automated motion / camera tests | 5 passed |
| Browser checks | Play, pause, scrub, restart, tempo, camera selection passed |
| Alternate capture settings | 640×360 at 24 FPS / 100 BPM / gentle orbit passed |

Motion tests check frame bounds, eight-beat repetition, order-independent evaluation, stationary support feet, floor contact, reachable equal-length legs, and dense continuity samples across 40, 126 and 240 BPM. An added support-foot check exposed and corrected the leftward-step lift timing before the final export.

Inspected the rendered preview, a full-size mid-shot frame, and a ten-image contact sheet sampled from the final encoded video at two samples per second. The performer remains fully framed, floor and contact shadows are visible, and the sampled poses show grounded support feet without visible joint jumps or floor penetration. Visual sampling is complemented by the dense numerical tests; it is not a biomechanical evaluation.

## Known limitations

Playback follow-up: corrected a clock-origin mismatch that could produce frame -1 when the first animation callback timestamp preceded effect setup. Playback now establishes its origin from the first callback. `yarn check:preview` simulates older callback timestamps and checks playback, pause/resume and end-of-shot wrapping; build, all five motion tests and the browser check pass.

The mannequin has deliberately simple geometry and restrained arms. Tempo is illustrative, without audio synchronization. The single shot repeats its eight-beat phrase rather than fitting a complete phrase to exactly five seconds. Pixel determinism is checked within one browser/GPU environment. Vite reports a large bundle warning from the included Three.js runtime; the build succeeds. Neural motion transfer and paid providers remain M2 work.
