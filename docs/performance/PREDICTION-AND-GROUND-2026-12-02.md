# Movement reconciliation and ground shading

The biggest gain in this round came from how tanks check terrain. When a delayed snapshot arrives, the client replays every input the server has yet to acknowledge. It used to scan up to 841 terrain cells and rebuild building rectangles for each input. The client and server now look up only the tiles the tank could touch, typically one to four per collision test with the shipped tile size. They reuse building and defense rectangles for the duration of one replay or input packet.

Both sides use the existing circle–rectangle test, inclusive of exact edge and corner contact. The search keeps the previous map limits and 14-tile window for each movement step, including stuck recovery. The next packet or snapshot reads the current obstacles. The game uses the same rendering settings and sends the same movement messages.

## Live combat with delayed movement acknowledgements

The live replay ran in Chrome 148 on Intel UHD Graphics CML GT2 at 1280×720 and DPR 1, with 4× scene MSAA, 2048² PCF shadows, ambient occlusion and bloom. Six remote tanks and live projectile effects shared the scene with the moving player. The fixture advances input at 60 Hz of **simulation time** and delivers a saved authoritative pose at 20 Hz, one simulation second late. This exercises 60 outstanding inputs on each acknowledgement.

Both implementations ran in the same tab on the same scene. Each trial alternated the reconciliation function in 12-frame blocks, in an A/B/B/A sequence. The second trial reversed the order. Each version contributed 360 measured frames and 120 acknowledgements per trial after a common 120-frame warm-up. Each animation-frame interval is attributed to the work on the preceding frame.

| Measurement                                        | Trial 1, before → after | Trial 2, before → after |
| -------------------------------------------------- | ----------------------: | ----------------------: |
| Median time replaying an acknowledgement           |           30.0 → 0.5 ms |           20.7 → 0.5 ms |
| Median frame interval following an acknowledgement |          98.4 → 70.2 ms |          64.2 → 52.6 ms |
| 95th percentile across all frame intervals         |        161.2 → 155.6 ms |          98.5 → 83.6 ms |
| FPS across all measured intervals                  |           11.44 → 11.74 |           16.91 → 17.96 |

The median interval after an acknowledgement fell 29% and 18%. Overall throughput rose 2.6% and 6.2% in this delayed-input workload. Host load substantially affected absolute frame times. Four additional runs that loaded each version in its own page agreed on the cheaper reconciliation but gave opposite results for overall FPS across the two pairs. Normal-latency gameplay would replay fewer inputs.

All 360 measured player positions, draw counts, triangle counts and projectile counts matched frame for frame in those four separate runs. The old and new 1280×720 live-combat captures matched in every channel of every pixel. Both PNGs have SHA-256 `f28915edbe34cac14f733efceed33291d67fd1665e9e14c36f6718dd997e15a2`.

## Client and server CPU

The Node benchmarks use the shipped terrain and compare complete resulting player state at 48 starting offsets. The client fixture has 47 buildings and times eight alternating batches of 48 reconciliations after two warm-up batches. The server fixture has six cities and 217 buildings and times eight alternating batches of 500 packets after 1,000 warm-ups per version. The figures below use the median batch time divided by the number of operations. The server comparison includes the previous round's terrain-column reuse in the baseline. [Client benchmark](experiments/client-reconciliation-benchmark.mjs) · [Server benchmark](experiments/movement-collision-benchmark.mjs)

| Work per reconciliation or packet    | Trial 1, before → after (ms) | Trial 2, before → after (ms) |
| ------------------------------------ | ---------------------------: | ---------------------------: |
| Client, 6 frames at 60 Hz (100 ms)   |                0.708 → 0.036 |                0.939 → 0.033 |
| Client, 60 frames at 120 Hz (500 ms) |                7.038 → 0.174 |                7.033 → 0.162 |
| Client, 144 frames at 144 Hz (1 s)   |               15.293 → 0.217 |               22.873 → 0.326 |
| Server, 1 input frame                |                0.193 → 0.030 |                0.123 → 0.021 |
| Server, 4 input frames               |                0.305 → 0.080 |                0.181 → 0.051 |
| Server, captured 14-frame packet     |                1.126 → 0.415 |                0.914 → 0.330 |

## Ground GPU cost

GPU timer queries enclosed the ground and lava-underlay draws in the scene colour pass. Each comparison alternated native and experimental materials on successive frames in A/B/B/A order, collecting 180 frames per material after warm-up. The native ground draws took about 5.9 ms. Replacing all procedural broad, strata and stone detail with constants reduced that to 3.0 ms. Removing ground point lights saved about 0.6 ms. A completely flat, unlit output took 0.46 ms. These diagnostic substitutions change the image and quantify how much GPU time each part can account for.

Specialising the flat material's existing roughness and metalness saved only 0.09 and 0.15 ms in opposite trial orders. The same-material control differed by 0.07 ms. Gameplay retains the existing shader. Computing the static terrain detail once and sampling it from both colour and normal shading remains a candidate. Its attainable saving depends on texture traffic and how accurately it reproduces fine detail across zoom levels.

## Reproduction and checks

Use an isolated copy of the updated workspace for the control. Restore `apps/client-ts/src/app/movement-prediction.ts`, `apps/client-ts/src/gameplay/player-movement.ts`, `apps/client-ts/src/gameplay/collision/collision-helpers.ts` and `packages/sim-core/src/collision-world.ts` there from `c997b76c1075680e9580cca805e17cb78440c7a0`. Restore `apps/server-ts/src/runtime/collision-world.ts` and `player-input-runtime.ts` from the same revision, then apply the previous round's server patch in that copy. Each workspace must resolve `@battlecity/sim-core` to its own copy. [Previous server implementation](experiments/2026-12-02-movement-control.patch)

```sh
node --import tsx docs/performance/experiments/client-reconciliation-benchmark.mjs /path/to/control
node --import tsx docs/performance/experiments/movement-collision-benchmark.mjs /path/to/control
PERF_PREDICTION=delayed node scripts/performance/run.mjs delayed-live live 360
```

For the paired run, serve the control client on port 8232 and apply the paired diagnostic patch to the updated benchmark. Run the command below once with each probe, `paired-lag` and `paired-lag-flip`, using a fresh label for each. For the ground comparison apply the ground diagnostic patch independently and choose `ground-identical`, `ground-noise`, `ground-lights`, `ground-unlit`, `ground-physical` or `ground-physical-flip`. The browser setup and environment variables are in the performance runbook. [Paired diagnostic](experiments/2026-12-02-paired-prediction.patch) · [Ground diagnostic](experiments/2026-12-02-ground-cost.patch) · [Runbook](README.md)

```sh
PERF_PREDICTION=delayed node scripts/performance/run.mjs paired-first live 720 '' paired-lag
node scripts/performance/run.mjs ground-first demo 360 '' ground-noise ground
```

The focused suite exercises geometry parity, movement against newly changed terrain and buildings, long input bursts, packet stalls, and the benchmark acknowledgement cadence. The previous implementation fails the bounded terrain-lookup and single structure-scan regression checks.

```sh
node --test --experimental-test-isolation=none --import tsx \
    packages/sim-core/test/{collision-world,motion}.test.ts \
    apps/client-ts/test/{movement-roundtrip,player-movement,three-demo-movement,three-live-movement}.test.ts \
    apps/server-ts/test/{sequenced-movement,bot-pathing-service,game-runtime}.test.ts
# 130 passed

npm run rewrite:check:strict
# 599 passed
```

The strict run included typechecking, event inventory, complexity, duplication, dependency cycles, import extensions, maintainability and unused-code checks. The production build, lint, benchmark script lint and movement simulation passed. Vite reported the existing large-chunk warning. The default Prettier check flagged the same 12 pre-existing source files before and after. Raw timings, screenshots, per-frame records and command logs are under `.cache/material-cost/` in the measured workspace.
