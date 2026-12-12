# Full-screen post-processing, 12 December 2026

The [previous build](OVERDRAW-2026-12-12.md) spent a median 14.11 ms in the scene pass, 4.67 ms in GTAO, 1.43 ms in bloom and 1.11 ms in heat and output across [62 combat frames](evidence/postprocessing/profileA.json). Chrome used Intel UHD Graphics CML GT2 via ANGLE at 1280 × 720 with 4× MSAA. The Blida fixture starts at (4176, 15936) with 281 buildings.

## Changes

- [AO composition](../../apps/client-ts/src/render/three/ao-composite.ts) applies the denoised occlusion while copying the resolved scene into the plain HDR buffer. This replaces a separate multiplicative draw. The default offscreen path uses Three's Diffuse output with a dedicated material. Diagnostic modes, screen output and unrecognised copy shaders retain the native path.
- [Bloom composition](../../apps/client-ts/src/render/three/bloom-output.ts) retains the bright pass, all five blur levels and the composite at their existing sizes. The [output shader](../../apps/client-ts/src/render/three/heat-pass.ts) samples that composite alongside the scene at both heat probes and any distorted coordinate. This skips a separate additive draw and reuses the half-float conversion before heat detection. Masked draws, direct bloom output and disabled heat retain native blending.

The two eliminated full-resolution RGBA16F draws each wrote 7.03 MiB at 720p. This is a logical write volume. Physical bandwidth depends on caching and the extra bloom reads. No new render targets are needed. Sampling bloom directly at a displaced coordinate can differ slightly from filtering a previously combined image.

## Paired comparisons

The instrumented client rendered each state twice, alternating order with fresh shadows and AO history reuse disabled. Exclude the first four pairs, image readbacks and incomplete GPU timers. Approach covers 14200 ≤ Y ≤ 14700 and combat covers 13150 ≤ Y < 14200. Positive values are median paired GPU savings in milliseconds. Isolated AO timers cover the final copy and blend. Isolated bloom timers cover the additive blend through output. Full timers cover the composer.

| Experiment | Timer | Approach saved | Combat saved |
| --- | --- | ---: | ---: |
| [AO A](evidence/postprocessing/aoA.json) | Full | 0.643 | −0.501 |
| [AO B](evidence/postprocessing/aoB.json) | Full | 0.656 | 0.369 |
| [Bloom](evidence/postprocessing/bloomA.json) | Full | 0.431 | 0.136 |
| [AO](evidence/postprocessing/isoaoA.json) | Isolated | 0.508 | 0.463 |
| [AO with rounded multiplier](evidence/postprocessing/roundaoA.json) | Isolated | 0.357 | 0.340 |
| [Bloom](evidence/postprocessing/isobloomA.json) | Isolated | 0.660 | 0.485 |
| [Bloom with HDR truncation](evidence/postprocessing/truncateA.json) | Isolated | 0.577 | 0.431 |
| [Combined A](evidence/postprocessing/verifyA.json) | Full | 1.136 | 0.436 |
| [Combined B](evidence/postprocessing/verifyB.json) | Full | 1.250 | 0.021 |

Rounding the AO multiplier increased error. Truncating the combined bloom colour reduced it. The combined build uses only the latter. Its control used native AO and additive bloom with the output shader's bloom sampler disabled. Each run timed 13 approach pairs and respectively 32 and 29 combat pairs. Both paths ran with the same scene, blur kernels, lighting and resolution. The two isolated gains cannot be assumed to add up in live frames.

Across 107 pairs the combined path submitted two fewer full-screen triangles and two fewer calls each time. The 12 RGB comparisons had mean absolute channel error below 0.003 and a maximum change of 3 on a 0–255 scale. The image arrays record player Y, mean absolute channel error, maximum channel change and number of pixels above eight levels of error.

## Production drives

The [frame data](evidence/postprocessing/drives.json) include bundle hashes. Four 6.5-second drives ran in control, updated, updated, control order. Each build contributed 121 frames in the matched combat window. FPS is 1000 divided by mean frame interval in milliseconds.

| Matched combat | Previous | Combined |
| --- | ---: | ---: |
| First drive FPS | 35.04 | 33.75 |
| Second drive FPS | 34.18 | 35.34 |
| Pooled FPS | 34.61 | 34.54 |
| Median GPU | 22.06 ms | 21.31 ms |
| Median CPU | 17.50 ms | 17.60 ms |
| 95th percentile interval | 35.4 ms | 37.2 ms |
| Worst interval | 45.4 ms | 57.5 ms |

The update reduced median GPU time on this host. Live FPS was effectively unchanged, and the slower frames worsened in this sample. Battle activity and host load varied. The isolated reduction in GPU work has stronger support than any change in overall performance.

## Fixed views and validation

The seeded demo ran normal, close and lava captures in sequence on separate pages for the previous and updated paths. The control used the previous heat shader and native AO composition. The [comparison sheet](evidence/postprocessing/review.png) shows previous, updated and 8× amplified differences from left to right. The [full-resolution metrics](evidence/postprocessing/views.json) passed the repository comparison guard for all three. These were separate replays, so differences can include simulation variation. The largest changes were localised around small effects. Mean absolute channel errors were 0.0075, 0.0074 and 0.0019 out of 255. Peak channel changes were 140, 94 and 46, with 20, 25 and 4 pixels above 32 respectively.

[Focused tests](evidence/postprocessing/focused.txt) cover the two combined passes, failure recovery, resizing, diagnostic modes, history and MSAA. The [repository checks](evidence/postprocessing/checks.json) include the full test suite.
