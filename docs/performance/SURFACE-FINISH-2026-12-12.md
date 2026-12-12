# Procedural surface detail, 12 December 2026

The [surface shader](../../apps/client-ts/src/render/three/surface-finish.ts) interpolates four sine hashes per noise sample. Brushing uses UV coordinates, while patina, stains, stone grain and relief use local position. The experiment tested whether a shared texture could replace these hashes while retaining material detail on moving and merged parts.

## Experiment

The [overdraw build](OVERDRAW-2026-12-12.md) was the baseline. Its ThreeBattlefield bundle SHA-256 was `8277228bc6a1747b78765920f0e89687cef7c47f20db5daebe9b3fe7ed8c1e79`. Experiments ran in instrumented copies. Chrome used ANGLE on Intel UHD Graphics CML GT2 at 1280 × 720, with 4× MSAA. The Blida fixture started at (4176, 15936) with 281 buildings.

The GPU baked four adjacent lattice hashes into each texel of a 512 × 584 target at startup. The first 512 rows cover local noise cells from −256 to 255 on each axis. Two 36-row strips cover brushed UV cells from −1 to 1022 horizontally and −1 to 34 vertically. Each sample reads one texel with `texelFetch` and uses the original cubic interpolation. Paint flecks continue to use the original hash. This layout assumes the bounds of the current models. The full texture costs 4.56 MiB and the half-float texture 2.28 MiB. Another candidate computed the four hashes together with vector arithmetic.

Each state rendered twice in alternating order with fresh shadows and AO history reuse disabled. The first four pairs, image captures and incomplete GPU queries were excluded. Approach covers 14200 ≤ Y ≤ 14700 and combat covers 13150 ≤ Y < 14200. Times are median paired GPU savings in milliseconds, control minus candidate. Negative values mean a slowdown. Image records contain player Y, mean absolute RGB difference, maximum channel difference and count of pixels with a channel difference above eight.

## Results

The [constant noise diagnostic](evidence/surface-finish/pilot.json) replaced all noise including cutouts with 0.5. It saved 0.162 ms in the median combat pair and won only 17 of 33 pairs. It visibly changed the image. This is a sensitivity test and excludes neither compiler effects nor timing noise.

| Shader experiment | Timer | Approach pairs | Approach saved | Combat pairs | Combat saved | Max RGB channel change |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [RGBA32F A](evidence/surface-finish/atlasA.json) | Composer | 11 | −0.604 | 26 | −1.014 | 7 |
| [RGBA32F B](evidence/surface-finish/atlasB.json) | Composer | 13 | −0.201 | 30 | −0.460 | 7 |
| [RGBA32F](evidence/surface-finish/testA.json) | Colour and resolve | 14 | −0.146 | 30 | −0.149 | 7 |
| [RGBA16F](evidence/surface-finish/halfA.json) | Colour and resolve | 12 | −0.709 | 27 | −0.732 | 8 |
| [Vector arithmetic](evidence/surface-finish/vectorA.json) | Colour and resolve | 14 | 0.047 | 30 | −0.163 | 0 |
| [Separate RGBA32F shader](evidence/surface-finish/dualtestA.json) | Colour and resolve | — | — | 32 | −0.022 | 6 |
| [Separate vector shader](evidence/surface-finish/dualvectorA.json) | Colour and resolve | — | — | 27 | −0.281 | 0 |

The first five comparisons selected the algorithm with a uniform. The final two compiled each algorithm separately on the original materials with distinct program cache keys. The RGBA32F variant also specified high precision for the sampler. Compilation stalled approach frames, so only combat timings are reported for these two runs. Each combat pair submitted identical draw and triangle counts, with at least 79 candidate finish draws. The texture won 15 of 32 pairs and the vector shader won 8 of 27. Three earlier trials with cloned materials were excluded because they changed the image substantially even for equivalent arithmetic and did not cover the combat window reliably.

## Decision

Keep the existing procedural finish. Both full-composer texture trials were slower. The separate texture shader was effectively tied in combat, required extra memory and changed some pixels. Vector arithmetic matched all 11 captured images across its two runs but offered no repeatable saving. These measurements apply to the tested hardware and scene. No production code or quality settings changed, and there is no new live FPS claim.

[Focused renderer test output](evidence/surface-finish/focused.txt) covers the unchanged production path.
