# Combining visible building instances, 12 December 2026

The [building render list](BUILDING-RENDER-LIST-2026-12-12.md) still submits separate draws for identical building parts in different spatial cells. [Structure instances](../../apps/client-ts/src/render/three/structure-instances.ts) reuse a single GPU instance buffer across compatible cells. The CPU selects instances and uploads their world matrices. The GPU draws them together.

Cells must agree on geometry, material, shadow flags, layers and draw order. Casters must intersect both camera and shadow frusta to join. A shadow-only cell retains its normal path. Within joined cells, a part remains if its bounding sphere intersects either relevant frustum. The original hierarchy is restored after the draw. Each group allocates lazily in powers of two, using 64 bytes per matrix on each of the CPU and GPU. Removing the last cell releases its buffer.

## Same-state measurements

Chrome used Intel UHD Graphics CML GT2 via ANGLE at 1280 × 720. The Blida fixture starts at (4176, 15936) with 281 buildings and drives forward for 6.5 seconds. For each sampled state, the instrumented build rendered twice in alternating order, bypassing only the instance combination for the control. Both draws refreshed shadows and disabled AO history reuse. GPU queries covered the composer, and CPU submission includes driver waits.

Exclude the first four pairs, image readbacks and pairs missing a GPU result. Approach covers 14200 ≤ Y ≤ 14700 and combat covers 13150 ≤ Y < 14200. Values are medians of control minus candidate within each pair. Negative savings indicate a slowdown.

| Metric | [Run A](evidence/structure-instances/pairA.json) | [Run B](evidence/structure-instances/pairB.json) | [Run C](evidence/structure-instances/pairC.json) |
| --- | ---: | ---: | ---: |
| Timed approach pairs | 9 | 10 | 9 |
| Approach draws saved | 51 | 51 | 51 |
| Approach CPU saved | 1.60 ms | −0.10 ms | 0.00 ms |
| Approach GPU saved | 1.664 ms | −0.932 ms | 0.698 ms |
| Timed combat pairs | 27 | 29 | 27 |
| Combat draws saved | 12 | 12 | 12 |
| Combat triangles saved | 5,856 | 8,640 | 8,640 |
| Combat CPU saved | 0.60 ms | −0.10 ms | −0.80 ms |
| Combat GPU saved | 0.357 ms | 0.047 ms | −0.270 ms |

Runs A and B and the live drives preceded extraction of the cell selection helper for the complexity check. Run C used the rebuilt client after that refactor.

All 16 RGB comparisons were pixel-identical. Across 139 pairs the candidate never submitted more triangles. The evidence records player Y, mean absolute RGB difference, maximum channel difference and pixel count above eight levels for each capture.

Earlier experiments grouped [towers alone](evidence/structure-instances/pair1.json), [towers with cells](evidence/structure-instances/pair2.json) and [both with individual culling](evidence/structure-instances/paired3.json). These reduced draw counts further but changed some pixels and increased median paired combat GPU time. The [building-only pilot](evidence/structure-instances/cells.json) preserved all six captures, so the final build leaves towers unchanged.

## Live drives

[Frame data and bundle hashes](evidence/structure-instances/drives.json) cover four production drives in control, candidate, candidate, control order. Matched combat FPS was 31.96, 33.83, 31.77 and 33.40 respectively. Each build contributed 115 frames in the same combat window. FPS is 1000 divided by mean frame interval in milliseconds.

| Matched combat | Control | Combined |
| --- | ---: | ---: |
| FPS | 32.68 | 32.79 |
| Median CPU | 17.60 ms | 17.50 ms |
| Median GPU | 23.29 ms | 23.38 ms |
| 95th percentile frame interval | 38.5 ms | 42.5 ms |

Draw savings repeated. The live FPS difference is smaller than run-to-run variation, and slow frames worsened in the pooled sample. Host load and battle activity varied. These runs establish no overall speedup.

[Focused test output](evidence/structure-instances/focused.txt) and [repository checks](evidence/structure-instances/checks.json) cover the final implementation.
