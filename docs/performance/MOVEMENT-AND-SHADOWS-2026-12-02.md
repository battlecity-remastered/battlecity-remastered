# Movement input bursts and shadow rendering

## Server movement

Each sequenced movement packet now shares its building and defense rectangles. Consecutive frames in the same tile reuse the whole collision world. On crossing a tile boundary, the server reuses the overlapping terrain columns and queries the map for newly exposed cells. A diagonal step across an interior 29×29 window exposes 57 cells. The next packet reads the current world, including newly placed obstacles.

The benchmark uses six seeded AI cities with 217 buildings, the shipped terrain, Node 22.23.1 and the authoritative input handler. It compares the full resulting player state against `c997b76c` at 48 starting offsets per workload. Each version receives 1,000 warm-up packets, followed by eight alternating batches of 500 packets. The table reports the median batch time divided by 500. [Benchmark driver](experiments/movement-collision-benchmark.mjs)

| Frames in packet              | Baseline / updated ms, trial 1 | Baseline / updated ms, trial 2 |
| ----------------------------- | -----------------------------: | -----------------------------: |
| 1                             |                  0.122 / 0.123 |                  0.120 / 0.123 |
| 4                             |                  0.535 / 0.187 |                  0.516 / 0.177 |
| 14, captured production input |                  1.925 / 0.693 |                  1.954 / 0.757 |

Four-frame processing time fell 65–66%, and the captured burst took 61–64% less time. The single-frame workload measured up to 0.0034 ms slower. All player states matched, including movement acknowledgements and clipped time. An initial version rebuilt the full terrain window on each tile crossing and gave inconsistent results on the captured burst. Reusing the overlap produced the gains above.

To repeat the comparison, pass the path to an isolated baseline checkout with its workspace dependencies installed.

```sh
node --import tsx docs/performance/experiments/movement-collision-benchmark.mjs /path/to/baseline-checkout
```

## Renderer experiments

Both experiments ran on Intel UHD Graphics CML GT2 with Chrome 148 at 1280×720 using the moving demo replay. Both were reverted.

- **Static depth batches.** The first probe found no eligible groups among the original building parts. The second grouped compatible static meshes produced by the colour batches and substituted them during the shadow and AO geometry passes. Draws fell from 749.54 to 732.11 per frame, with about 286 additional triangles. Close, normal and wide captures passed the image guards. Alternating FPS pairs were 13.75→13.83 and 15.35→18.76 under variable host load. The smaller draw count was repeatable. The FPS results gave insufficient evidence for adding pass substitution and dynamic batch maintenance to gameplay. [Fixed-scene evaluation patch](experiments/2026-12-02-depth-batches.patch)
- **Shadow colour attachment.** Hardware queries confirmed 8 colour bits for R8 and 32 for RGBA8, both with 24 depth bits. The smaller format would save 12 MiB of nominal attachment storage at 2048². Four of five view comparisons were pixel-identical. Two pixels in the lava capture differed by at most 5/255 in a channel. With the formats alternating in the same tab in four-frame groups, median shadow GPU time increased from 1.89 to 2.50 ms. Reversing the order gave 1.71 to 2.27 ms. Each run had 180 GPU timer samples per format. The existing RGBA8 target was faster in both orders. [Attachment and GPU timer evaluation patch](experiments/2026-12-02-shadow-format.patch)

Both patches apply independently to the renderer used at the start of this round. The benchmark entry accepts `depth-both` for the batching probe and `shadow-alternate` or `shadow-alternate-flip` with GPU pass `shadow` for the attachment comparison. Local raw runs, comparisons and check logs are in `.cache/depth-batching/`.

## Verification

```sh
node --test --experimental-test-isolation=none --import tsx \
    apps/server-ts/test/{sequenced-movement,game-runtime}.test.ts \
    packages/sim-core/test/{collision-world,motion}.test.ts
# tests 100
# pass 100
# fail 0

npm run rewrite:check:strict
# tests 596
# pass 596
# fail 0
```

The strict command passed typechecking, event inventory, complexity, duplication, dependency cycles, import extensions, maintainability and unused-code checks. The production build, repository lint, benchmark-driver lint, movement simulation and `git diff --check` passed. The build reported its existing large-chunk warning. The targeted Prettier check flagged existing formatting in the three edited TypeScript files on both versions.
