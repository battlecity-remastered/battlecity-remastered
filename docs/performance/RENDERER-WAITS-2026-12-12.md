# Renderer scheduling in Blida, 12 December 2026

The [shader parameter runs](PROGRAM-SELECTION-2026-12-12.md) showed unusually long waits inside animation callbacks. This investigation uses the same updated production bundle, SHA-256 `9ea0ae267b0d552b1d58a3fcb31e2a5e56e1a61ce3940c6b74851cfb4251ba06`. No game code or host scheduling settings changed.

## What the counters show

**CPU scheduling delay accounts for about 91% of the observed off-thread time in stalled callbacks.** Across 322 callbacks in five drives, 51 spent at least 5 ms off the renderer thread. Of their 897.5 ms off-thread time, samples fully inside those callbacks recorded 816.3 ms waiting for CPU scheduling. The remaining 81.2 ms includes sampling gaps and possible browser or GPU waits. No major or minor GC event started inside those 51 callbacks.

| Run | GPU probes | CPU pressure | Frames | Stalls | Off-thread ms | Sampled queue ms | Longest wait ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| B | on | — | 73 | 0 | 0 | 0 | 1.2 |
| C | on | 25.7% | 55 | 18 | 308.5 | 276.7 | 43.4 |
| D | off | 6.7% | 75 | 2 | 22.6 | 5.9 | 16.9 |
| E | off | 40.0% | 60 | 19 | 333.7 | 320.4 | 66.3 |
| G | on | 12.1% | 59 | 12 | 232.7 | 213.3 | 56.3 |

In combat alone the estimate is 592.7 of 644.8 ms (91.9%) across 37 stalls. Across the full segment, raising the threshold to 20 ms gives 511.7 of 533.0 ms (96.0%) across 13 callbacks. With GPU probes disabled the 5 ms estimate is 91.6%, compared with 90.5% when enabled. This is evidence of CPU contention under both conditions. The GPU and the renderer's own CPU work can still limit throughput.

The clearest example is E, frame 136. The callback took 104.0 ms, including 37.7 ms of execution and 66.3 ms off the thread. Linux recorded 65.6 ms queued between the first and last internal samples. In D the sampler missed large stretches of both stalls. Its 5.9 ms estimate leaves most of those waits unresolved.

For future comparisons, record CPU pressure and run queue delays alongside FPS. Repeat the same route on a quiet host before drawing conclusions about small differences in renderer performance. Keep high-contention results visible as a separate group. The earlier 100 ms waits had no scheduler samples, so their cause remains unverified.

## Method and limits

- Use the [same route and settings](ALLOCATIONS-2026-12-12.md) on Intel UHD (CML GT2) with Chrome at 1280 × 720. The client starts at (4176, 15936) with 281 buildings. Analyse 13150 ≤ Y < 14700 and use Y < 14200 for combat. The server simulation runs live. The host has 12 logical CPUs.
- Place Chrome user timing marks around the animation callback. Subtract thread CPU time from elapsed time. This measures time off the renderer thread within a callback. Gaps between animation callbacks and display latency are outside this analysis. Trace clock granularity can produce small negative differences, clamped to zero.
- Independently sample the test browser's renderer main threads on Linux. Match the trace thread ID and monotonic timestamps to the same thread's `/proc/<tid>/schedstat` second field. This measures time ready to execute while waiting for CPU scheduling. Record process state alongside it. Sleep 1.5 ms between scans. Discard reads lasting 0.5 ms or more. The sampler can also be delayed under load.
- For each callback, take the counter difference between the first and last samples fully inside it. This conservative estimate misses waits at the boundaries. Also calculate an outer estimate using samples bracketing the callback, which may include unrelated waits. Cap both at the observed off-thread duration. The estimates depend on clock alignment and kernel accounting. They are not exact bounds.
- The tables count a stall when time off the renderer thread reaches 5 ms. Time totals refer only to those callbacks. CPU pressure is the change in the host's `/proc/pressure/cpu` some counter divided by elapsed time during the trace. It measures how often at least one runnable task waited. Run B predates that measurement. Run A was excluded because it failed to locate the renderer thread.
- GPU probes add timer queries and Chrome GPU tracing. All runs retain the frame marks, scheduling sampler and V8 trace. The probes and live load vary, so the runs cannot isolate the cost of instrumentation. A renderer waiting in a browser operation may also be descheduled. Flush and GC durations overlap elapsed time and must not be added to the scheduling counters.

## Evidence

Each run records milliseconds for elapsed time (wall), thread execution (cpu), off-thread time (off), scheduling estimates (lower and upper), command buffer flushes (flush), garbage collection (gc) and GPU timer results (gpu). A zero flush with GPU probes off means unmeasured. The ready and sleep columns count running or runnable samples and other states respectively. The bounds pairs give sample time relative to callback start and accumulated run queue time relative to the preceding sample outside the callback, both in microseconds. The outer pair brackets the callback. The inner pair, when present, measures the conservative estimate.

[Run B](evidence/renderer-waits/B.json), [run C](evidence/renderer-waits/C.json), [run D](evidence/renderer-waits/D.json) and [run E](evidence/renderer-waits/E.json) preserve the sample boundaries and frame counters. Run F timed out waiting for world initialisation before measurement and is excluded.

[Run G](evidence/renderer-waits/G.json) is the successful retry with GPU probes enabled.
