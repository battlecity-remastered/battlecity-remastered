# Server combat and bot routing follow-up

Bot routing now queries the map's terrain set on demand. When a centered tank fits inside one tile, the search checks only that tile for obstacles. The search keeps recovered endpoints within its bounds and includes neighboring obstacles when smaller tiles require more clearance. Projectile sweeps narrow the list of candidate structures to the shot's reach and check each distinct terrain tile under the collision box once per sample.

Bombs leave the active hazard map before applying damage. If a blast kills another bomb owner, the resulting detonation cannot re-enter the first blast or fire bombs that have already been cleared. A mine destroyed during its own damage resolution stays removed.

## Server benchmark

The driver loads the shipped map and uses the production AI city generator with seed 1729. One city has 37 buildings, and six cities have 217. Each process runs 30 warm-up batches and 60 measured batches per workload on Node 22.23.1 and an Intel Core i7-10710U. The baseline is `c997b76c`. Both versions ran the same driver in alternating order. [Benchmark driver](../../scripts/performance/run-server.mjs)

| Workload              | Baseline p50 / p95 ms, trial 1 | Updated p50 / p95 ms, trial 1 | Baseline p50 / p95 ms, trial 2 | Updated p50 / p95 ms, trial 2 |
| --------------------- | -----------------------------: | ----------------------------: | -----------------------------: | ----------------------------: |
| One city, 3 routes    |                  5.869 / 6.782 |                 0.603 / 0.865 |                  5.925 / 6.318 |                 0.584 / 0.727 |
| One city, 4 shots     |                  0.050 / 0.103 |                 0.060 / 0.097 |                  0.051 / 0.076 |                 0.059 / 0.077 |
| Six cities, 18 routes |              241.390 / 269.195 |               32.845 / 37.069 |              244.516 / 289.542 |               33.443 / 40.065 |
| Six cities, 24 shots  |                  0.939 / 1.332 |                 0.246 / 0.326 |                  0.959 / 1.398 |                 0.249 / 0.337 |

All versions found 3 of 3 and 16 of 18 routes. The route lists and the projectile events and resulting entity states had matching SHA-256 checksums across all runs. The four-shot workload took about 0.01 ms longer at p50. Timings cover the server functions in isolation, with city generation and fixture reset outside the timed intervals.

Run `node --import tsx scripts/performance/run-server.mjs 60` in each version with the same driver and installed dependencies.

## Verification

The five hazard and routing regressions failed on the baseline. The updated tests also cover a projectile grazing the far edge of a building, a second projectile passing through that footprint after demolition, and all four tiles beneath a projectile crossing a corner.

```sh
node --test --experimental-test-isolation=none --import tsx \
    packages/sim-core/test/combat.test.ts \
    apps/server-ts/test/{hazard-chain,bot-pathing-service,gameplay-regressions,defender-combat,city-bootstrap,game-runtime}.test.ts
# tests 119
# pass 119
# fail 0

npm run rewrite:check:strict
# tests 592
# pass 592
# fail 0
```

The strict command exited zero, including workspace typechecks, event inventory, complexity, duplication, dependency cycles, import extensions, maintainability and unused-code checks. The full suite used loopback networking for the HTTP integration tests.

`npm run lint`, `eslint scripts/performance/run-server.mjs`, `npm run build`, `npm run rewrite:movement:sim` and `git diff --check` passed. The build reported its existing large-chunk warning. Prettier 3.9.6 with four-space indentation and trailing commas disabled passed for the new test and benchmark files. The same Prettier check flagged formatting in all eight edited TypeScript files on both the baseline and the updated version.
