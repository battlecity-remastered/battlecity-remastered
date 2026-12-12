# Rebuilding the city kit, 11 December 2026

The overhead camera sees roofs, shoulders and the top edges of openings. Put the geometry there. The new command centre carries a raised double chevron, the factories have matching vented side pods, the laboratory has a bank of illuminated cells, and housing has twin glazed galleries. The redesigned shells retain the animated machinery, production displays, dispatch positions and existing gameplay footprints. This is an intentional art change, so compare playability and legibility at several zoom levels.

Compare the same Balkh demo frame at gameplay zoom [before](evidence/building-art/before.png) and [after](evidence/building-art/after.png).

## Export costs

The counts below include moving parts and one copy of each model. The exporter joins parts by material and animated parent. The new kit uses clipped corners and a single optional upper bevel. Smooth cylindrical walls use separate bands at important edges. A bevel on every thin instrument ring used to generate more triangles than the main structure.

| Model | Previous triangles | New triangles | New draw groups |
| --- | ---: | ---: | ---: |
| Command centre | 42,958 | 6,329 | 13 |
| Housing | 24,892 | 3,048 | 8 |
| Research | 12,536 | 5,272 | 12 |
| Factory | 15,738 | 2,970 | 10 |
| Weapon factory | 16,282 | 3,494 | 10 |
| Mine factory | 26,030 | 4,410 | 12 |
| Rocket factory | 20,808 | 8,468 | 11 |
| Orb factory | 22,426 | 6,438 | 15 |
| Total | 181,670 | 40,429 | 91 |

Combined GLB size fell from 9,537,140 to 2,294,524 bytes. Research adds one group, bringing the total from 90 to 91. Actual draws depend on visibility, batching and render passes. See the [Blender instructions](../../scripts/blender/README.md) for rebuilding. To inspect geometry budgets and gameplay contracts after an export, run

```sh
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/three-{building-budget,building-animation,industrial-demo,demo-mayor,city-preparation}.test.ts
```

## Live drives

Both versions used the [Blida renderer changes](BLIDA-2026-12-11.md). Only the eight GLBs differed. Chrome ran at 1280 × 720 on Intel UHD Graphics CML GT2 with hardware WebGL. Each fresh drive started with 281 buildings and four defenders. Combat starts at first tower fire and ends at player Y below 13,150. Frame intervals include browser scheduling. The first volley covers 500 ms.

| Run in order | Combat frames | Median gap (ms) | p95 gap (ms) | Median GPU (ms) | Median draws | Median triangles | First volley median GPU (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous 1 | 43 | 40.30 | 53.9 | 32.13 | 902 | 1,884,096 | 35.76 |
| Rebuilt 1 | 55 | 34.90 | 42.4 | 28.40 | 907 | 806,881 | 30.04 |
| Rebuilt 2 | 53 | 34.60 | 42.9 | 28.22 | 907 | 782,689 | 30.40 |
| Previous 2 | 50 | 36.85 | 58.1 | 31.79 | 914 | 1,908,343 | 35.16 |

The [drive measurements](evidence/building-art/drives.json) include individual combat frame intervals. Phase summaries list median, p95 and maximum in that order.

Pooling combat frames gives 38.60 → 34.75 ms median, 56.3 → 42.6 ms p95 and 24.55 → 28.30 FPS (1,000 divided by mean interval). The sample is short and the drives differ in shot count. Both rebuilt runs took less GPU time than either control. Draw counts stayed around 900. The remaining cost includes repeated passes over geometry and full-screen effects. The geometry savings alone do not get this device to 60 FPS.

## Separate experiments

The following tests used the previous art and alternated variants on the same recorded frames. The timings cover only the named passes. They cannot be added to the live results.

- Precomputing sunlight and environment lighting in direction and roughness tables saved 0.86 ms in the first volley and 0.34 ms in sustained combat. Simplifying shadow casters separately saved 0.90 and 0.65 ms. Together they saved 1.70 and 0.87 ms across 10 volley and 59 sustained pairs. The factory close-up averaged 0.23/255 absolute channel error. The 96 × 96 tables with eight layers and two half-float RGBA outputs used 45 MiB across 40 materials. Combined setup took 1.49 seconds. A smaller table failed the close-up comparison.
- A fixed map of static ambient occlusion saved 5.71 ms in the volley, but close-up error was 0.84/255 against a 0.5 limit. Keeping live occlusion across the central 60% of each axis saved about 1.97 ms and reduced error to 0.47/255. The map only covered the test route. It missed moving contacts outside the centre and would need updates after construction or demolition.

The game keeps live lighting, shadows and ambient occlusion.

A further replay with the new models measured just 0.13 ms first-volley and 0.07 ms sustained savings from simplified shadow geometry. The lighting tables saved 1.78 and 0.64 ms, respectively, but grew to 42 materials (47.25 MiB). Combined preparation cost 1.31 seconds. These results come from a single diagnostic replay with 12 volley and 79 sustained frames. The lighting tables would need a smaller memory footprint and cheaper preparation before adoption.

## Validation

The timing comparison isolated the GLB replacements. A subsequent housing close-up revealed that the support-building path skipped the rotation used by industrial buildings. The [final housing view](evidence/building-art/housing.png) shows how the client rotates the residential template and places the sign across its front eaves. This presentation fix is outside the four timed drives.
