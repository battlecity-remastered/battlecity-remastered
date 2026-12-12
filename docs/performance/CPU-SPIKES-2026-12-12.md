# CPU frame times in Blida, 12 December 2026

The baseline includes the [lamp mesh changes](LAMP-GEOMETRY-2026-12-12.md). This pass changes how Three.js submits geometry. Building and vehicle dimensions, model files, camera, lighting, resolution and four-sample antialiasing stay the same.

## Where the time went

Chrome timeline marks around the animation callback distinguish elapsed time from time executing on the renderer thread. In [trace A](evidence/frame-spikes/profileA.json) and [trace B](evidence/frame-spikes/profileB.json), the six slowest callbacks per run took a median 36.9 and 35.2 ms. The thread was active for 36.4 and 35.0 ms respectively. World projection, shadows and colour submission all cost more on these frames. One exceptional 72 ms callback in B included a 21.2 ms major garbage collection and 13.6 ms off the thread. The collection cannot explain the recurring cost.

In the [updated trace A](evidence/frame-spikes/afterA.json) and [updated trace B](evidence/frame-spikes/afterB.json), the slowest six callbacks still took a median 36.2 and 37.6 ms. B included a 60.1 ms callback with a 16.8 ms major collection. These instrumented trials show no consistent improvement in the slowest callbacks. Allocation sampling around city entry would help identify which objects contribute to the remaining collections.

Trace records give stage deltas in milliseconds as [elapsed, thread]. The shadow stage includes scene setup through the first shadow render. Pass 0 covers the rest of depth and colour, pass 1 covers AO. The gap measures time to the next callback. Profiling and marks add overhead, so these traces only diagnose where time goes.

Three.js repeatedly rebuilt program keys as geometry layouts and face settings changed. In [separate instrumented drives](evidence/frame-spikes/lookups.json), median calls to WebGLRenderer's getProgram fell from 130 to 63.5 per combat frame. Both drives recorded zero shader events. Reusing a compiled program still costs CPU time to select it.

- Solid, depth-writing vehicle parts can draw both sides together in the same queue. Cloaking restores separate back and front draws for blending. Loading prepares both shader paths.
- The building depth pass keeps separate materials for ordinary and instanced meshes. AO keeps separate normal materials for ordinary, instanced and batched geometry, with the terrain shader hooks preserved.

## Live route

Chrome on Intel UHD (CML GT2), 1280 × 720, 281 buildings. Drive north from (4176, 15936) for 6.5 seconds. Compare the same stretch with player Y from 13150 inclusive to 14200 exclusive. [Drive data and bundle hashes](evidence/frame-spikes/drives.json) include per-frame samples. The matched_13150_to_14200 section pools frames by build, using nearest-rank percentiles and FPS from mean callback interval.

| Run in order | Frames | Median callback | p95 callback | Over 33 ms | FPS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline A | 59 | 23.6 ms | 34.6 ms | 6 | 33.96 |
| Updated A | 60 | 16.2 ms | 23.9 ms | 0 | 34.67 |
| Updated B | 59 | 16.6 ms | 26.6 ms | 0 | 33.97 |
| Baseline B | 51 | 25.8 ms | 49.5 ms | 13 | 28.39 |

Pooled median callback time fell from 23.85 to 16.60 ms and p95 from 46.0 to 25.5 ms. Median draw submission fell from 18.2 to 11.3 ms. GPU medians were 22.44 and 21.90 ms. The callback includes waits. Its duration differs from the interval between frames, whose p95 fell from 53.3 to 40.7 ms. Stutters remain. Pooled FPS rose from 31.13 to 34.32. The slower second baseline, variable host load and differing encounters make the size of that gain uncertain.

## Same-state comparisons

Each pair renders both paths at the same game state, alternating order, refreshing shadows and disabling AO history reuse. Omit the first four pairs, screenshot pairs and incomplete GPU timers from timing. Approach covers Y 14200 to 14700. Combat uses the live comparison window. The CPU timer covers culling and composer submission. Switching material flags between draws can itself invalidate cached state.

[Paired A](evidence/frame-spikes/verifyA.json) and [paired B](evidence/frame-spikes/verifyB.json) use the updated build with switches for the previous material paths. Across 44 timed combat pairs, CPU submission improved in 33. The median saving was 1.6 ms in A and 2.6 ms in B. Pooled by draw order, the medians were 3.1 ms when the baseline drew first and 2.1 ms when the updated path drew first. The median reduction was 16 calls and 19,616 submitted triangles. Median paired GPU time increased by 0.17 ms. These results support a CPU improvement smaller than the pooled live difference.

Nine of ten full-frame RGB comparisons matched exactly. In A at Y 13796, mean absolute channel difference was 0.00000362 on a 0–255 scale with a maximum of 3. Both drives recorded zero shader events. These checks sample the route and do not cover every possible camera or role change.

Earlier diagnostics isolated [depth and AO A](evidence/frame-spikes/variantA.json) and [B](evidence/frame-spikes/variantB.json). Their median combat savings were small at 0.4 and 0 ms, with 1.4 and 0.8 ms on approach. The [first vehicle prototype](evidence/frame-spikes/singleA.json) stalled before finishing the route and is excluded. The [second](evidence/frame-spikes/singleB.json) saved 1.3 ms in combat but recorded six shader events. This motivated preparing both paths during loading.

## Verification

[Focused tests](evidence/frame-spikes/focused.txt) cover both real vehicle models, cloak transitions, warmup failure, material reuse and disposal, depth, AO, and scene preparation.

```sh
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/golden-tank.test.ts apps/client-ts/test/three-{render-variants,building-depth,ao-history,ao-visibility,ao-composite,multisample-pass,city-preparation,light-warmup}.test.ts
PERF_CHECK_OUTPUT=.cache/spike12/checks node scripts/performance/checks.mjs
```

All 659 tests and [14 repository checks](evidence/frame-spikes/checks.json) passed. The rebuilt renderer matched the updated bundle SHA-256 in the drive data.
