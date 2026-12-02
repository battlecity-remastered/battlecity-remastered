# Tower balance against the shipped Pixi game

The released Three.js game hit a stationary tank at 380 game pixels from 58.9% of approach angles. Both shipped Pixi versions hit from 1.0%. The adjusted local build also hits from 1.0%, with equal outcomes on mirrored approaches. Across the fourteen distances tested from 300 through 390 pixels, the mean absolute difference from Pixi fell from 30.1 to 1.2 percentage points.

![Tower hit rates against a stationary tank by distance, comparing the two Pixi releases, released Three.js, and the adjusted build](evidence/pixi-tower-accuracy.png)

## Comparison

The replay runs the original targeting, firing, and collision code at each revision. In the shipped Pixi versions, one client reports tower shots to its server. In both TypeScript versions the server fires them. Each trial uses one tower, one hostile tank, clear terrain, and a fixed simulation clock. Distances are centre to centre. The table uses 2,880 bearings per distance, one every 0.125°. These are controlled hit rates for an open approach.

| Distance in game pixels | Pixi v0.0.78 and v0.0.79 | Last TypeScript/Pixi snapshot | Released Three.js v1.1.11 | Adjusted |
| ---: | ---: | ---: | ---: | ---: |
| 120 | 100.0% | 100.0% | 100.0% | 100.0% |
| 220 | 86.6% | 100.0% | 100.0% | 96.4% |
| 300 | 71.0% | 81.1% | 81.1% | 73.3% |
| 340 | 65.3% | 72.2% | 72.2% | 65.0% |
| 370 | 42.3% | 65.6% | 65.6% | 41.1% |
| 375 | 17.8% | 65.6% | 63.3% | 14.9% |
| 380 | 1.0% | 63.3% | 58.9% | 1.0% |
| 385 | 0.0% | 63.3% | 50.0% | 0.0% |

The two shipped Pixi versions agreed on every measurement. The TypeScript/Pixi development snapshot already showed the longer reach and wider tank hit area. The Three.js renderer introduced a separate discrepancy between the barrel and the projectile. [Pixi v0.0.78](https://github.com/battlecity-remastered/battlecity-remastered/tree/d1e9d29085ee3c3567a1a45f21e69ef0ace8a6f9) · [Pixi v0.0.79](https://github.com/battlecity-remastered/battlecity-remastered/tree/b104bfc1b41453b819bad2ace76754a4cfe6049c) · [Last TypeScript/Pixi snapshot](https://github.com/battlecity-remastered/battlecity-remastered/tree/28aecaf72cf825821bb2b7b03b05ac3c8328041c) · [Released Three.js revision](https://github.com/battlecity-remastered/battlecity-remastered/tree/31032b92bf4890c6f884f4ee38015de1ad42db3e)

## Firing and dodging

- **Tank contact.** The shipped Pixi game overlapped a 4 × 4 projectile with a 32 × 32 tank hull. The rewritten game treated the tank as a circle of radius 24. On a one-pixel grid that changed 1,225 hit positions to 1,793. Tower rounds now test the original dimensions around the centres of both objects, giving 1,225 hit positions without the old two-pixel offset.
- **Reach.** Pixi launched the round 23 pixels forward, with an additional four-pixel offset to the left of the tower's centre. Its server checked tank contact at the end of each update. With the replay's 16 ms update and an 800 px/s rocket, the last damage check before the 340-pixel range limit was at 332.8 pixels. Towers now launch 23 pixels forward from the centre and sweep 333 pixels from the muzzle. They still acquire targets out to 400 pixels. All three tower types deal eight damage in the shipped Pixi and adjusted builds.
- **Cadence.** Each Pixi client checked for a target after 200 ms and checked a 250 ms weapon cooldown at that point. One 60 Hz client produced intervals of 433–434 ms in the replay. Released Three.js fired 15 shots in six seconds. The adjusted server and both Pixi releases fired 14. The server carries a 433 ms deadline across its 100 ms ticks, producing 400 or 500 ms between individual shots. An idle tower can fire when it acquires a target.
- **Moving targets.** At 240 pixels a tank crossed the original firing line at 80 px/s. For 360 starting bearings, the two crossing directions gave **87 and 239 hits** in Pixi, **176 and 176** in the release, and **164 and 164** after adjustment. At 220 px/s, both crossings evaded every shot in every build tested. Legacy Pixi aimed 8.4° past a stationary target due south. The server aims at the nearest of 32 headings. Exact halfway angles go to the even heading. This gave identical hit outcomes under reflection and quarter-turn rotation across all 63,360 stationary cases in the fine sweep.
- **Visible aim.** After an abrupt 90° change the Three.js muzzle still pointed 85.4° away from the round on the first frame at 60 Hz. After a reversal the error was 175.4°. The live model now faces the direction in the firing event on that frame and resumes servo tracking on the next. Both measured errors are 0°. A regression test also delivers a shot, impact, and newer tracking update between two frames.

## Limits and player-fired shots

The adjusted towers are still more accurate at some middle distances. The largest difference among the 22 densely sampled distances was **9.8 percentage points at 220 pixels**. The count at the very edge of range is especially sensitive to the sample bearings. For example, the shipped Pixi build hit 21 of 360 whole-degree approaches at 380 pixels, but only 29 of 2,880 across the finer sweep. The report uses the finer measurement for its headline comparison. The replay measures a single reporting client in Pixi and excludes network latency, cover, and multiple-tower encounters.

The player's own shot has a separate difference. The shipped Pixi server started a laser **32 pixels ahead of the tank centre** in all 32 headings. Both TypeScript builds sent the sprite muzzle position to the server. The resulting origin projects **13.45–24.65 pixels** along the aim direction, depending on heading. The shipped Pixi client also created its local projectile and muzzle flash before sending the shot. The live Three.js flash is driven by the server's firing event. These observations identify two contributors to how a player's shot feels. [Pixi input](https://github.com/battlecity-remastered/battlecity-remastered/blob/v0.0.79/client/src/input/input-keyboard.js#L201-L249) · [Pixi server muzzle](https://github.com/battlecity-remastered/battlecity-remastered/blob/v0.0.79/server/src/BulletFactory.js#L177-L192) · [Three.js firing input](../../apps/client-ts/src/app/three-game-actions.ts) · [Three.js firing effects](../../apps/client-ts/src/render/three/network-combat.ts)

## Reproduction

Run from the repository root with workspace dependencies installed. The comparison extracts the historical sources into a temporary directory and loads each revision's own simulation package. Legacy Pixi uses 60 Hz client updates and 16 ms server updates. The TypeScript versions use their configured bullet ticks. The barrel check loads the corresponding Three.js turret model and applies the normal network events at 60 Hz. [Replay](../../scripts/parity/compare-pixi-combat.mjs) · [Recorded results](evidence/pixi-tower-comparison.json)

```sh
node --import tsx scripts/parity/compare-pixi-combat.mjs
node --test --experimental-test-isolation=none --import tsx apps/server-ts/test/defense-turret-service.test.ts packages/sim-core/test/combat.test.ts apps/client-ts/test/three-defense-culling.test.ts
npm run rewrite:check:strict
npm run lint
npm run build
```

All 20 focused tests and all 614 repository tests passed. The strict run also passed type checking, event coverage, complexity, duplication, dependency-cycle, import, maintainability and unused-code checks. The repository lint, replay-script lint, whitespace check and production client build passed. [Focused test output](evidence/pixi-tower-focused-tests.tap)
