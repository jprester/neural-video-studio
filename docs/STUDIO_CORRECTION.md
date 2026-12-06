# Studio composition correction — 6 December 2026

**No-go under unchanged criteria.** The single approved image edit reduced performer size and retained the photographic studio, but shifted the performer too far right and below the required height range. No retry, additional image or video was submitted.

- [Raw correction image](../../../videos/neural-video-studio/studio-correction-2026-12-06T18-07-02-902Z-fb58ff2c/correction-61126/raw.png)
- [Full report](../../../videos/neural-video-studio/studio-correction-2026-12-06T18-07-02-902Z-fb58ff2c/REPORT.md)
- [Machine-readable evaluation](../../../videos/neural-video-studio/studio-correction-2026-12-06T18-07-02-902Z-fb58ff2c/correction-review.json)
- [Annotated input guide](../../../videos/neural-video-studio/studio-correction-2026-12-06T18-07-02-902Z-fb58ff2c/inputs/target-guide.png)
- [Read-only exact plan](../../../videos/neural-video-studio/studio-correction-2026-12-06T18-07-02-902Z-fb58ff2c/PLAN.md)

## Protocol and cost

One request to `fal-ai/nano-banana-2/edit`, seed 61126, 1K/nominal 16:9 PNG, minimal thinking, no web/image search, no retries/fallbacks. Three inputs: annotated structural target with 80–85% box/hip crosshair, previous photographic studio seed 61124, and an unretouched face crop of the approved instructor (x565, y0, 150×170). The full-body identity reference stayed local to avoid supplying its competing layout again.

User explicitly approved **$0.10 maximum** for this sealed single-image plan. Provider reports one billable unit, implying **$0.08** at the checked rate; invoice reconciliation remains unavailable. This approval is exhausted. The previous $0.20 image approval was not reused.

Plan SHA-256: `49a2ca6a78a101059c09cc7e1bd4d7f9bf7f95283d3934b8c906c765ff2698da`.

Request ID: `01a24c8b-0685-7f43-a786-65952acbd687`.

## Results

| Metric | Previous studio 61124 | Correction 61126 | Limit |
| --- | --- | --- | --- |
| Pelvis x offset, canonical pixels | -76.53 | **+140.17 — fail** | ±38.4 |
| Pelvis y offset, canonical pixels | -30.32 | **-19.28 — pass** | ±21.6 |
| Visible RGB body height estimate | ~95% | **76.8% — fail** | 80–85% |
| Confident essential joints | 12/12 | 12/12 | All ≥0.5 |
| Adjusted static joint error | 0.0524 | 0.0538 | Diagnostic only |
| Mean static joint-angle deviation | 3.44° | 5.47° | Diagnostic only |

Detected pelvis is approximately (0.668661,0.466942), versus target (0.559154,0.493713). Horizontal error is 10.95% of frame width. Landmarks are in-frame; high confidence and small normalized joint-shape error do not imply correct global placement. Body bounds were estimated from native rows 89–679/768 with about ±4 pixels per edge; even that uncertainty leaves the silhouette below 80%. Landmark span and the proxy's projected 3D bounding envelope are separate quantities.

Provisional RGB review rates identity/photorealism 4/5 and outfit 5/5. Face/hand details soften at the smaller scale; human approval remains pending. Room appearance and coherent rightward floor shadow are largely retained, with no obvious guide annotations left in the image. Room-anchor matching remains unvalidated and is not counted as a pass. Several controls changed together, so this is not an isolated causal test of face cropping or annotations.

Native **1376×768 PNG** is preserved without resizing/cropping; raw SHA-256 is `fee18b1c84b811111a78ad77b4234eeb37156aacef7cd7943d878c6fd3b84c53`. Queue/status/result bodies, available HTTP metadata, exact wire inputs, upload bindings, source crops/guides, pose overlays and artifact hashes are stored externally. Existing image/motion plans, source assets and historical scores remain unchanged.

## Next decision and reproducibility

Stop a prompt-only placement loop. The next proposed offline test is explicit single-frame layout construction using a clean room plate and an instructor matte, placed by a deterministic transform; check mask/edge quality, identity, anatomy, contact shadow and background seams separately. Discover local capabilities before introducing downloads or paid cleanup. This is a proposed input-image technique, not implemented compositing infrastructure or permission to expand to multiple actors, moving cameras or M3.

```sh
node --import tsx scripts/studio-correction.ts verify /absolute/correction-directory
node --import tsx scripts/check-studio-keyframes.ts /absolute/correction-directory
node --import tsx scripts/report-studio-correction.ts /absolute/correction-directory
```

Reporting contains observations guarded by the exact plan/image hashes; it is not an automatic visual scorer. Current build and all **38 tests pass**, including single-generation/config/order restrictions, preserved thresholds, stale/reused budget approval, and queue-origin checks. Earlier immutable plans still verify. No database, UI expansion, model download or multi-actor work was added.
