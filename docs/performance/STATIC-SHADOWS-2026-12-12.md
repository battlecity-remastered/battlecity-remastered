# Static shadow replay, 12 December 2026

**Keep native shadow rendering in gameplay.** On Intel UHD Graphics CML GT2, copying cached depth cost more GPU time than redrawing the static geometry. The fixed-state benchmark and both experimental modes live in the separate performance entry. Gameplay allocates no extra shadow target.

## Stationary camera results

Each run had 85 timed hits after excluding the first eight frames and all readbacks. Savings are medians of paired differences within the same simulation frame. GPU values time the shadow pass alone. CPU time measures submission and may overlap GPU execution.

| Trial | Native GPU ms | Cached GPU ms | GPU cost added | CPU time saved |
| --- | ---: | ---: | ---: | ---: |
| [Full map pilot](evidence/shadow-probe12/shadows.json) | 0.85 | 2.25 | 1.39 ms | 0.60 ms |
| [Cropped pilot](evidence/shadow-crop12/shadows.json) | 0.89 | 1.78 | 0.83 ms | 0.50 ms |
| [Full map repeat](evidence/shadow-fixed-full12/shadows.json) | 0.86 | 2.28 | 1.40 ms | 0.60 ms |
| [Cropped repeat](evidence/shadow-fixed-crop12/shadows.json) | 0.90 | 1.74 | 0.77 ms | 0.60 ms |

Median draws fell from 196 to 124 and triangles from 173,245 to 100,210. The crop covered 45.5% of the map initially and 82.7% after removal changed the batches. The extra 2048² target costs about 32 MiB for colour and depth before driver overhead. All 40 comparisons of the resolved half-float RGBA scene were bit-identical. These results cover one GPU and the Balkh demo. They do not measure overall FPS or live multiplayer performance.

## How it works

The [experimental cache](../../apps/client-ts/src/performance/shadow-cache.ts) draws rigid building meshes to a separate shadow target. It copies depth with a nearest WebGL2 framebuffer blit before drawing dynamic casters with normal depth testing. The cropped mode clears the destination and copies only the projected bounding rectangle with a two-texel margin. Both keep native PCF, bias, resolution and 4× scene MSAA.

The benchmark checks the sun and view matrices, the visible caster list and world transforms. It excludes animated transforms, custom depth materials and multi-draw batches. Instanced meshes leave the cache when their matrix buffer version changes. Terrain rocks and other unclassified casters stay in the native pass. The fixture assumes a single sun, fixed map size and immutable rigid geometry and materials. In-place geometry edits and context restoration would need additional invalidation for production.

The [replay](../../apps/client-ts/src/performance/shadow-replay.ts) warms up for 60 simulation steps, then draws each of 120 seeded states twice, alternating which path runs first. Simulation advances at 60 Hz independently of the wall clock. Animation continues while the tank holds position. Frames 40–59 move east by three pixels per step. The shadow camera follows the tank, so these frames bypass reuse to preserve sub-texel placement. Frames 1 and 60 populate the cache after settling. Frame 72 removes the factory at (26, 31) with the demo preview API and triggers a rebuild. Every run recorded 96 hits, three fills and 21 bypasses including the initial frame.

## Reproduction

Start Vite and hardware Chrome as in the [benchmark runbook](README.md#run). Use fresh labels. The [runner](../../scripts/performance/run-shadows.mjs) opens a fresh tab for each trial at 1280 × 720 and DPR 1. It requires WebGL2 disjoint timer queries and checks the ten image pairs, movement bypass and cache fills. A positive medianSaving value means less work for the candidate. Host scheduling and driver behaviour can still affect timer queries.

```sh
node scripts/performance/run-shadows.mjs my-full-trial full
node scripts/performance/run-shadows.mjs my-cropped-trial crop
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/three-{shadow-cache,shadow-receivers,building-visibility}.test.ts
PERF_CHECK_OUTPUT=.cache/static12/checks node scripts/performance/checks.mjs
```

All [ten focused tests](evidence/shadow-fixed-crop12/focused.txt), 169 renderer tests and 644 total tests passed. The [repository run](evidence/shadow-fixed-crop12/checks.json) passed 13 checks initially. After applying four-space indentation to the runner, [benchmark lint passed on retry](evidence/shadow-fixed-crop12/benchmark-lint-retry.json), completing all 14 checks. Prettier passed on the new files.
