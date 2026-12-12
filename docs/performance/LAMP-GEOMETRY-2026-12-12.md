# Vehicle lamp geometry, 12 December 2026

Each amber lamp spans roughly three pixels at the normal 48 pixels per tile. The [Blender exporter](../../scripts/blender/build_demo_assets.py) used a 48-segment, 24-ring sphere for each one. Using 16 segments and eight rings keeps the centre, radii, smooth normals and emissive material. The two lamps use 448 triangles together, down from 4,416. The editable Blender files and runtime GLBs both include the change. The GLBs retain the original non-lamp buffers to avoid unrelated changes from the current exporter.

| Model | Previous triangles | Updated triangles | Previous bytes | Updated bytes |
| --- | ---: | ---: | ---: | ---: |
| Recruit | 13,300 | 9,332 | 606,812 | 514,384 |
| Mayor | 14,252 | 10,284 | 597,732 | 505,304 |

[Three.js measurements](evidence/lamp-geometry/bounds.txt) confirmed identical model bounds and byte-identical non-lamp vertex and index data. The building models, gameplay footprints, camera scale and draw groups are unchanged.

## Paired measurements

The [previous renderer](POSTPROCESSING-2026-12-12.md) ran in Chrome on Intel UHD Graphics CML GT2 via ANGLE at 1280 × 720 with 4× MSAA. The Blida fixture starts at (4176, 15936) with 281 buildings. The instrumented client substituted only the tested geometry on visible objects before timing. Each state was drawn in alternating order with fresh shadows and AO history reuse disabled. The first four pairs, readbacks and pairs missing a GPU timer were excluded. Combat covers 13150 ≤ player Y < 14200. Savings are medians of control minus candidate within each pair. Negative values mean a slowdown.

| Geometry | Timed combat pairs | Triangles saved | Composer GPU ms saved | Peak RGB change across captures |
| --- | ---: | ---: | ---: | ---: |
| [16 segments A](evidence/lamp-geometry/16A.json) | 31 | 31,744 | −0.014 | 0 |
| [16 segments B](evidence/lamp-geometry/16B.json) | 32 | 47,616 | −0.332 | 0 |
| [24 segments](evidence/lamp-geometry/24A.json) | 30 | 26,880 | −0.091 | 0 |
| [16 segments plus simpler track and grille bevels](evidence/lamp-geometry/bevelA.json) | 23 | 48,640 | −1.322 | 53 |

The two 16-segment runs kept the same draw counts and matched all 12 RGB captures exactly. The 24-segment alternative retained more geometry without a visible benefit in these captures. Simpler bevels changed highlights and were discarded. The evidence stores player Y, mean absolute RGB difference, peak channel difference and number of pixels above eight levels of error per capture.

## Visual checks and live drives

The [isolated model comparisons](evidence/lamp-geometry/views.json) rendered both GLBs at 16 headings spaced 22.5 degrees apart, at 1× and 2× zoom using the battlefield renderer, camera elevation and material finish on a 256 × 256 canvas. All 64 RGB readbacks were pixel-identical. These checks exclude ground, shadows and post-processing. The paired game captures above include those effects.

[Live frame data](evidence/lamp-geometry/drives.json) include SHA-256 hashes for the renderer and both assets. Four 6.5-second drives used the same bundle in control, updated, updated, control order. Each figure below uses the same combat Y window. FPS is 1000 divided by mean frame interval in milliseconds.

| Matched combat | Original | Reduced lamps |
| --- | ---: | ---: |
| Frames | 112 | 104 |
| First drive FPS | 27.60 | 26.87 |
| Second drive FPS | 36.10 | 32.11 |
| Pooled FPS | 31.89 | 29.46 |
| Median GPU time | 22.58 ms | 22.39 ms |
| Median CPU time | 20.05 ms | 24.85 ms |
| 95th percentile frame interval | 43.3 ms | 55.3 ms |

The control runs varied by 8.5 FPS. Both updated drives had lower FPS than their corresponding controls. The paired measurements also show no reliable GPU time saving. The benefit is fewer submitted triangles and 184,856 fewer asset bytes. A frame rate improvement remains unproven.

[Focused tests](evidence/lamp-geometry/focused.txt) verify both lamp meshes, model dimensions and related gameplay and camera assumptions. See also the [repository checks](evidence/lamp-geometry/checks.json).
