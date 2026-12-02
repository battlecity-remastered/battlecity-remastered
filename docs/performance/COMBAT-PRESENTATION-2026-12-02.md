# Tank, tower and cannon presentation

The comparison uses commit `da551d4d` as the baseline. Both clients ran at 1280 × 720 on the same Intel UHD Graphics GPU with native resolution, shadows, effects and postprocessing enabled.

## Moving combat replay

The Balkh replay used seed 1729, six moving enemy tanks, four nearby defenses and 64 distant defenses. It cycled through laser, rocket and cannon fire. Each trial used a fresh page, 90 warm-up frames and 240 measured frames. Trial order was baseline, updated, updated, baseline. All four trials matched on player position, active projectile count, draw calls and triangle count on every measured frame. Each finished with 28 shots and 17 impacts.

| Pooled across two trials per client | Baseline | Updated |
| --- | ---: | ---: |
| Median main-thread time | 23.70 ms | 20.90 ms |
| 95th percentile main-thread time | 37.00 ms | 34.20 ms |
| Median browser frame interval | 38.95 ms | 38.00 ms |
| 95th percentile frame interval | 61.40 ms | 60.70 ms |

The median frame intervals for the individual trials were 39.2, 41.1, 37.0 and 38.5 ms in run order. The fixed combat capture matched in all 921,600 pixels. Both PNG files had SHA-256 `a2c19382f9796dc04a97bdb5fcac3749ece7b482de305cd72e027b651bfdfa19`.

## Scaling and firing costs

The tower measurement used the shipped articulated turret, four visible towers, a changing heading and a full scene matrix update per frame. Each client ran twice with 60 warm-up and 240 measured frames per trial. The visible towers had identical world matrices at the end of each run.

| Distant towers | Baseline median tower and matrix update | Updated median |
| ---: | ---: | ---: |
| 0 | 0.024 ms | 0.024 ms |
| 32 | 0.129 ms | 0.026 ms |
| 96 | 0.372 ms | 0.031 ms |
| 192 | 1.311 ms | 0.051 ms |

A separate 360-frame replay used the shipped tank, 36 network shots and 36 impacts. Every visible particle's slot, position, colour, size, opacity and kind matched on every frame, including after the 512-slot pool wrapped.

| Work during the firing replay | Baseline | Updated |
| --- | ---: | ---: |
| Particle attribute bytes marked for upload | 6,635,520 | 1,794,972 |
| Particle attribute bytes marked during 90 empty frames | 1,658,880 | 0 |
| Terrain height queries by cannon effects | 52,221 | 13,277 |
| Tank world-matrix calls made by cannon effects | 5,760 | 0 |

## Blida city approach

Four drives of the final production build and baseline used the same local server setup, starting position and input duration. The server had 281 buildings. The table measures frame intervals following an observed tower shot inside the city approach, at player Y below 15,000.

| Run in order | Tower shots | Impacts | Median frame interval | 95th percentile |
| --- | ---: | ---: | ---: | ---: |
| Baseline 1 | 28 | 15 | 37.2 ms | 57.6 ms |
| Updated 1 | 30 | 17 | 35.2 ms | 127.4 ms |
| Updated 2 | 29 | 15 | 37.7 ms | 67.4 ms |
| Baseline 2 | 29 | 19 | 38.7 ms | 66.4 ms |

The slowest updated run included eight combat frames over 100 ms, clustered around entry into the dense part of the city. The other updated run had none. Earlier exploratory drives also varied substantially. These drives establish that noticeable stalls can still occur during live combat.

## Verification

The following focused command passed all 28 tests, including shadow-only tower visibility, offscreen recoil and destruction, sleeper reveal, shipped model bounds, particle expiry and wrap, network muzzle positions and demo weapon cooldown.

```sh
node --test --experimental-test-isolation=none --import tsx \
  apps/client-ts/test/three-cannon-presentation.test.ts \
  apps/client-ts/test/three-defense-culling.test.ts \
  apps/client-ts/test/three-cannon.test.ts \
  apps/client-ts/test/three-defense-turrets.test.ts \
  apps/client-ts/test/three-defense-deployment.test.ts \
  apps/client-ts/test/three-live-world.test.ts
```

`npm run rewrite:check:strict` passed all 610 tests, type and unused-code checks, strict event inventory, complexity, duplication, import, dependency cycle and maintainability checks. The production build, configured ESLint check, movement simulation, whitespace check and Prettier check on the new TypeScript files all passed.
