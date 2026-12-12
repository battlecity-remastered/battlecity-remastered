# Fewer shadow draws and cheaper live ambient occlusion, 11 December 2026

The control was the local [rebuilt city](BUILDING-ART-2026-12-11.md) including the housing rotation and [Blida renderer work](BLIDA-2026-12-11.md). Both builds used the same models, 4× MSAA, 2048² PCF shadow map, lights, bloom, AO resolution and sample counts. No gameplay changes.

## What changed

- Three.js tests shadow casters against the sun's camera, which sees much more than the player. [Shadow culling](../../apps/client-ts/src/render/three/shadow-receivers.ts) now also checks whether the caster can project into the player's view. For each camera plane, distance along a sun ray is linear, so its maximum is at the caster or where the ray reaches the floor. Testing those maxima conservatively retains offscreen casters. The extra test uses the same world-space sphere during rendering and restores Three's method even on failure.
- [Orthographic AO](../../apps/client-ts/src/render/three/orthographic-ao.ts) keeps the original positive and negative XY sample offsets instead of calculating them again from projected positions. The original depth taps and Z reconstruction remain. The raw occlusion value is scalar, so on devices with float colour-buffer support it travels to the denoiser in R16F. This saves 1.32 MiB of nominal storage at 640 × 360. The denoised output stays RGBA16F.

The culling calculation assumes the current world-space sun and target, and a receiving floor no lower than −2 tiles. The basin is about −1.06. The margin covers shadow filtering and normal bias. Revisit the floor for deeper terrain. On Three.js upgrades, recheck that the shadow frustum still uses its sphere test and that the shader still visits the two horizon samples in positive then negative order.

## Live drives

Chrome used ANGLE on Intel UHD Graphics CML GT2 at 1280 × 720. Each fresh drive started at (4176, 15936) with 281 buildings and the same Blida fixture. Each held forward for 6.5 seconds. The original combat window runs from first tower fire until player Y falls below 13,150. [Frame data and build hashes](evidence/shadow-receivers/drives.json) include every combat frame.

| Run in order | First shot Y | Frames | Mean draws | FPS | Median gap (ms) | p95 gap (ms) | Median GPU (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Control 1 | 14,316 | 56 | 865 | 28.54 | 34.50 | 48.6 | 28.41 |
| Updated 1 | 14,276 | 55 | 685 | 29.23 | 33.50 | 41.1 | 27.84 |
| Updated 2 | 14,836 | 87 | 611 | 30.92 | 32.20 | 37.2 | 26.52 |
| Control 2 | 14,326 | 56 | 863 | 28.25 | 33.95 | 47.8 | 28.30 |

Pooling the original windows gave 28.39 → 30.25 FPS. Updated 2 includes an extra stretch of lighter work before reaching the city. After seeing the early shot, we also compared **13,150 ≤ Y < 14,200** in all four runs to remove that advantage.

| Same stretch of road | Control | Updated |
| --- | ---: | ---: |
| Frames | 99 | 104 |
| Mean draws | 872.66 | 681.82 |
| Mean triangles | 785,702 | 613,409 |
| Median CPU callback (ms) | 22.90 | 21.65 |
| Median GPU (ms) | 28.40 | 27.30 |
| FPS | 28.12 | 29.70 |
| Median gap (ms) | 34.30 | 33.40 |
| p95 gap (ms) | 48.6 | 39.3 |

FPS is 1,000 divided by the mean browser frame interval. The p95 uses nearest rank. Shot counts, impact timing and host load vary. The four drives give a short sample on one device. An earlier version with just the scalar AO buffer and a second sphere transform per caster cut mean draws from 880 to 688 but pooled FPS fell from 27.90 to 26.07. Alternating culling on and off in two separate drives gave median CPU savings of 2.25 and 2.90 ms across 26 and 23 adjacent combat pairs. The final implementation shares the sphere transform.

## Paired replays

Two additional drives recorded the changing game state. Each replay drew both versions of every frame, reversing order on each successive frame and skipping the first eight pairs in the analysis. Both versions received the same camera and animation state and refreshed their shadow maps. WebGL timer queries measured the colour pass including shadows and the AO pass separately. These measurements exclude bloom and output. [Paired frame records and image comparisons](evidence/shadow-receivers/replay.json) give the inputs for the table.

| Window relative to first shot | Pairs per run | Median draws saved | Median colour and shadow GPU saving (ms) | Median AO GPU saving (ms) |
| --- | ---: | ---: | ---: | ---: |
| Approach | 19 / 12 | 142 / 144 | 0.21 / 0.29 | 0.23 / 0.34 |
| First 500 ms | 10 / 9 | 144.5 / 142 | 0.46 / 1.21 | 0.12 / 0.24 |
| 500 to 3,100 ms | 54 / 72 | 178.5 / 162.5 | 1.08 / 1.10 | 0.39 / 0.32 |

Values are medians of within-frame differences. CPU submission and GPU execution overlap. These savings cannot be added to the live-drive results. The six 1280 × 720 comparisons covered the volley, a factory close-up and a wide view in each run. The largest absolute channel difference was 2/255. All mean errors were below 0.00004/255, within the 0.5/255 guard.

## Experiments left out

- Doubling the spatial batch width to 16 tiles with the smaller raw AO buffer cut average calls from 867 to 791. It increased triangles from 770,499 to 910,135. Individual drives ranged from 21.83 to 28.66 FPS, with little pooled gain. The game keeps eight-tile batches.
- A separate AO trial used R16F for the denoised output too and specialised luminance and normal weighting. Together these changes cost a median 0.07 ms across 110 pairs. The final filter and blend retain their original formats and calculations.
- An initial lighting probe had a shader compilation error after removing loop unrolling. We discarded that run. The corrected comparison used the fixture's zero point-shadow count and 126 matched frames, including eight warm-up frames. In sustained combat a dynamic point-light loop cost 3.34 ms, a facing test per point light cost 0.58 ms, and skipping back-facing sunlight saved only 0.03 ms. All three probes used the same draw counts and triangles. The existing lighting shader remains in use.

## Verification

All [14 configured checks](evidence/shadow-receivers/checks.json) passed, including 155 renderer tests and 630 full-suite tests. The production build retained the large-chunk warning. Prettier passed on the new TypeScript files.

Run the configured checks and the narrow tests from the repository root. Choose a fresh check output path for each run.

```sh
PERF_CHECK_OUTPUT=.cache/dec11-draw/final-checks node scripts/performance/checks.mjs
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/three-{shadow-receivers,multisample-pass,ao-visibility,building-depth}.test.ts
```

The [performance runbook](README.md) also supports a standalone moving replay. To recreate the control in a separate build of the same tree, call `composer.render()` directly in `battlefield-frame.ts` and omit the calls to `useScalarOcclusion` and `simplifyViewDeltas` in `orthographic-ao.ts`. Keep the other orthographic optimisations and the rebuilt models in both builds.

The Blida fixture lives locally in `.cache/city-approach/`. The live runs use `v112-battle-path-run.sh` with `CITY_FRAME_ONLY=1` and `CITY_CLIENT_DIST` pointing to the base or final build under `.cache/dec11-draw/`. The paired driver and hook there are `measured.sh` and `measured-hook.js`. The instrumented bundle routes each replay render through the hook. The run labels in the JSON identify the local files.
