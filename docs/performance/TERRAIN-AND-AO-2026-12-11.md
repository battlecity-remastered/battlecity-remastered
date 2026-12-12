# Rolling terrain detail and one-frame ambient occlusion history

The baseline is the [shadow receiver and orthographic AO build](SHADOW-RECEIVERS-2026-12-11.md). Both builds use the rebuilt city, 4× MSAA, the same lighting and shadow settings, and the same AO resolution. Measurements used Chrome via ANGLE on Intel UHD Graphics CML GT2 at 1280 × 720.

## What changed

[Ground cache](../../apps/client-ts/src/render/three/ground-cache.ts) stores the broad tint and stone detail in a 2048² RG16F texture covering 32 × 32 tiles. Crossing a tile boundary redraws one strip per moving axis. A large jump refills the texture. Outside the window and near its edge, the shader computes detail directly. Fine grain, mineral variation, illumination and lava stay live. The first fill during preparation costs an extra draw and is excluded from warm replay timings.

[AO history](../../apps/client-ts/src/render/three/ao-history.ts) alternates eight-pixel bands of raw occlusion. It compensates for camera translation and rejects samples near the screen edge or with inconsistent depth or normals. Reused samples expire after one frame. The denoiser still runs every frame. Resizing, zooming, rotating, jumping a tile, a gap of at least 100 ms, and building or defense layout events invalidate reuse. Both caches reset on WebGL context restoration and require float colour-buffer support.

The terrain texture adds 16 MiB. Two RGBA16F history buffers replacing one R16F buffer add about 3.08 MiB at this resolution. A moving object can change the occlusion of a neighbouring surface whose depth and normal stay constant. Its contact shadow can lag by one frame.

## Paired GPU measurements

[Frame pairs and image metrics](evidence/terrain-ao/replay.json) cover recorded Blida states from 900 ms before first tower fire through 3.1 seconds after it. Each pair repeats the same state in alternating order. Discard indices below eight and incomplete timer pairs. The final column takes the median of the within-frame differences.

| Pass | Pairs | Control median | Candidate median | Median saved |
| --- | ---: | ---: | ---: | ---: |
| Colour and shadows, terrain run 1 | 98 | 16.070 ms | 13.218 ms | 2.840 ms |
| Colour and shadows, terrain run 2 | 99 | 16.052 ms | 12.937 ms | 2.862 ms |
| AO including denoising | 72 | 5.834 ms | 5.203 ms | 0.638 ms |

Terrain measurements disable cache sampling in the control and include strip updates in the candidate. The independent AO probe injects the history shader into the previous build and replays continuous movement without the live time-gap guard. In the first 500 ms of fire, the paired savings were 2.630 and 2.797 ms for terrain and 0.656 ms for AO. These isolated timings cannot predict total FPS.

All 12 comparisons passed the visual guard of mean channel error below 0.5/255 and fewer than 0.5% of pixels differing by over 32 levels. Six terrain comparisons peaked at 0.118/255 mean error. Three matched moving AO frames peaked at 0.030/255 mean and 27/255 maximum. Three separate page captures at normal, close and wide zoom included isolated larger differences up to 177/255, with at most 56 of 921,600 pixels over 32. Those captures cannot isolate animation differences. The checks do not rule out flicker.

## Combined live drives

Each fresh browser started at (4176, 15936) with 281 buildings and drove forward for 6.5 seconds. [Combat frames and build hashes](evidence/terrain-ao/drives.json) cover first tower fire until Y fell below 13,150. First fire varied from Y 14,216 to 14,746. The table restricts all four drives to the common stretch 13,150 ≤ Y < 14,200, in run order.

| Build | Frames | FPS | Median CPU | Median GPU | 95th percentile frame gap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous 1 | 36 | 20.40 | 42.10 ms | 27.82 ms | 89.1 ms |
| New 1 | 27 | 14.95 | 52.90 ms | 34.74 ms | 109.4 ms |
| New 2 | 44 | 25.34 | 28.25 ms | 26.30 ms | 59.2 ms |
| Previous 2 | 38 | 21.35 | 37.55 ms | 27.07 ms | 79.8 ms |

Pooled FPS on that stretch fell from 20.87 to 20.04, and the 95th percentile frame gap rose from 79.8 to 90.7 ms. Across the entire first-fire window, FPS fell from 20.47 to 17.28. No browser errors or failed requests occurred. Machine load was high and CPU timings varied substantially. The live results do not establish an overall speedup, and a regression remains possible. Repeat under stable load before drawing a deployment conclusion.

## Validation

All [14 repository checks](evidence/terrain-ao/checks.json) passed, including 160 renderer tests and 635 tests in the full suite. The focused command passed all 12 tests. The four new source and test files also passed Prettier.

```sh
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/three-{ground-cache,terrain-scale,ao-history,ao-visibility,multisample-pass}.test.ts
PERF_CHECK_OUTPUT=.cache/rolling/checks2 node scripts/performance/checks.mjs
```
