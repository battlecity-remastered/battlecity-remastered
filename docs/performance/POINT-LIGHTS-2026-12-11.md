# Point lighting in Blida, 11 December 2026

The [building visibility build](BUILDING-VISIBILITY-2026-12-11.md) already skips expensive shading outside a light's range. The 16-slot reserve avoids compiling new shaders as lights enter the view. Every fragment still performs range checks for unused slots. In one [recorded drive](evidence/point-light/illum-tail1.json), 8 to 13 slots were unused.

## Change

The [reserve pool](../../apps/client-ts/src/render/three/light-variant-warmup.ts) keeps its group last and marks black placeholders with decay −1. Reserve this value exclusively for padding. The [shader patch](../../apps/client-ts/src/render/three/reserved-light-groups.ts) checks four decay values together. It skips the group only when all four match. Any other group runs Three's original unrolled loop with the existing distance cutoff and shadow indices. Reordering can reduce the savings but cannot turn a mixed group into an empty one. Other light counts retain the previous loop, including capacity growth beyond 16. The patch adds no textures, buffers or shader permutations.

## Experiments

Chrome used ANGLE on Intel UHD Graphics CML GT2 at 1280 × 720. The local route starts at (4176, 15936) with 281 buildings and holds forward for 6.5 seconds. Each trial recorded its own drive, then replayed the same states across shader variants in rotating order. The first eight replay frames were excluded. The world pass used WebGL disjoint timer queries with fresh shadows and AO history disabled for paired draws. Timings may include submission stalls. Each comparison matched draw calls, triangles and eligible draw counts. The probe substituted shaders on opaque MeshStandardMaterial draws excluding MeshPhysicalMaterial. The production patch applies to all consumers of Three's lighting chunk.

Values below are medians of control minus variant in milliseconds, from first fire through 3.1 seconds. Positive values are faster. Each linked file contains per-frame timings and capture errors.

| Experiment | Combat frames | Paired GPU saving |
| --- | ---: | --- |
| [Group RGB sums](evidence/point-light/illum-recheck1.json) | 15 | Four −0.01, eight −0.35. Heavy load left only sustained combat samples. |
| [Dynamic loop](evidence/point-light/illum-loop1.json) | 103 | −4.05, or −3.36 with a zero-colour check. Removing point lighting entirely saved 1.84 but changed the close-up by up to 201/255. |
| [Check just the first slot after packing](evidence/point-light/illum-tail1.json) | 110 | Groups of four +0.64, pairs +0.59. Rejected because this relies on light ordering. |
| [Check every slot](evidence/point-light/illum-guard2.json) | 112 | +0.27 in original order, +0.44 with the reserve last. Both captures matched exactly. |

An initial diagnostic with a malformed guard was stopped before measurement and excluded. All comparisons above used the original control materials and cloned variants. The confirmation run cloned both sides to eliminate that difference.

## Confirmation

The [paired comparison](evidence/point-light/illum-confirm1.json) alternated which variant ran first. The control restored the pool's original position and decay, and the candidate used the production shader generator with the pool last. Approach, first volley, sustained combat and a 1.75× factory close-up were pixel-identical. The 95 combat pairs saved a median 0.49 ms.

| Replay window | Pairs | Control median world pass | Median paired saving |
| --- | ---: | ---: | ---: |
| Approach | 23 | 9.04 ms | 0.40 ms |
| First 500 ms of fire | 15 | 14.73 ms | 0.79 ms |
| 500–3100 ms | 80 | 12.23 ms | 0.48 ms |

## Live gameplay

Production builds ran one draw per frame with normal AO history. The first four drives ran in control, candidate, candidate, control order. In the matched combat window (13,150 ≤ Y < 14,200), pooled FPS fell from 25.88 to 23.00 despite a median GPU reduction from 27.62 to 27.23 ms. The first candidate drive included a [611.7 ms gap](evidence/point-light/gap.json). Chrome recorded 573.8 ms before rendering began in the long animation frame, with zero blocking duration. The adjacent callbacks took 36.4 and 43.5 ms. The cause remains unknown. A further candidate and control pair tested for recurrence.

The extra pair did not reproduce the stall. The control still ran faster. [All six drives](evidence/point-light/drives.json) retain the outlier and show no browser errors, failed responses or measured shader events.

| Matched combat | Control | Candidate |
| --- | ---: | ---: |
| Frames | 146 | 141 |
| FPS | 27.66 | 24.55 |
| Median CPU | 26.50 ms | 27.40 ms |
| Median GPU | 25.95 ms | 27.30 ms |
| 95th percentile frame gap | 49.3 ms | 57.4 ms |

The isolated shader saving reproduced. The live runs leave a possible regression, with different loads and combat events across drives. The change remains local. Repeat on a quiet machine before release.

## Verification

All [six focused tests](evidence/point-light/focused.txt) and [14 repository checks](evidence/point-light/checks.json) passed, including 166 renderer tests and 641 tests overall. Both new TypeScript files passed Prettier.

```sh
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/three-{reserved-light-groups,point-light-cutoff,light-warmup}.test.ts
PERF_CHECK_OUTPUT=.cache/illum/checks node scripts/performance/checks.mjs
```
