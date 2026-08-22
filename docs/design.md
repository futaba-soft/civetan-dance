# Design notes

This file records the measurements that informed the defaults and were moved out of the README.

## Vite adapter concurrency

The test used a React application with 12 files and 24 cases on a machine where
`availableParallelism()` returned 10 and 39 GB of RAM was available.
Peak usage covers the entire process tree and was sampled every 100 ms. The results are the median
of five runs with a warm cache (after one unmeasured warm-up before each `-j`).

| | peak RSS | peak PSS | concurrent processes | duration |
|---|---|---|---|---|
| `-j 1` | 804 MB | 768 MB | 2 | **10.05 s** |
| `-j 2` | 1,642 MB | 1,494 MB | 5 | 17.46 s |
| `-j 4` | 2,862 MB | 2,579 MB | 9 | 11.50 s |
| `-j 8` | 4,369 MB | 3,882 MB | 17 | 9.00 s |

`-j 2` was 74% slower than serial execution and used twice the memory. `-j 8` was 10% faster
and used 5.4 times the memory. With N module graphs, each graph loads some of the 12 files, so the
run requires `ceil(12/N)` rounds of graph construction. `-j 2` requires six rounds, `-j 4`
requires three, `-j 8` requires two, and `-j 1` builds only one graph for the entire run.

## Native mode portability study

With [es-toolkit](https://github.com/toss/es-toolkit) 1.51.0, 110 of 830 source modules
failed under Node.js type stripping because their type-only imports lacked `type`. Almost all
were under `compat/`. Zod / Hono / Remeda / date-fns had none.

## civetan against vitest

`bench/bench.mjs`, on 10 cpus, Node 24.19. `harness` registers callbacks, calls them, and
compares with the same equality implementation civetan uses — it is what a runner cannot
avoid doing. Both runners transform their specs: `.civet` for one, `.ts` for the other.

| | node | harness | civetan -j1 | vitest 1 worker |
|---|---:|---:|---:|---:|
| startup | 26ms | 26ms | **169ms** | 392ms |
| 1000 cases | 29ms | 33ms | **267ms** | 509ms |
| 5000 assertions | 34ms | 43ms | **253ms** | 599ms |
| 200 nested comparisons | 32ms | 34ms | **225ms** | 448ms |
| 100 files | 47ms | 51ms | **300ms** | 10,862ms |

Per unit, taken from the slopes: a file 1,293µs against 105,242µs, a case 95µs against
102µs, an assertion 15.9µs against 32.2µs, a nested comparison 12µs against 9µs.

With the compile cache cleared before every run, it inverts wherever there is much to
compile:

| | civetan -j1 warm | cold | vitest warm | cold |
|---|---:|---:|---:|---:|
| startup | 169ms | 231ms | 392ms | 390ms |
| 1000 cases | 267ms | 1,854ms | 509ms | 506ms |
| 5000 assertions | 253ms | 4,444ms | 599ms | 604ms |
| 100 files | 300ms | 766ms | 10,862ms | 10,792ms |

Compiling Civet costs about 0.84ms a line; esbuild transforms the same content in about a
fiftieth of that. Nothing here is going to close that, so the answer is not to pay it
twice: compiled specs are kept in `node_modules/.cache/civetan`, and a CI run that keeps
that directory never compiles the same spec again.

## What one assertion used to cost

`should` resolved where it was written on every call — `new Error().stack`, and with source
maps on, Node consults a map for every frame. A CPU profile put 55% of a run in
`serializeJSStackFrame`. The location is only read when an assertion fails, and nearly all
of them pass. Holding the Error and reading it on failure took an assertion from 129µs to
15.9µs, and 5000 of them from 808ms to 253ms.

## What a worker costs to start

75ms, measured without a profiler attached: bare node 21.0ms, node plus registering the
ESM loader 96.7ms. `module.registerHooks` — same thread, no IPC — adds nothing measurable.
That is why `-j 1`, which registers once instead of once per file, is 8.8x faster on 100
small files, while the repository's own suite, whose files each do real work, is 4.2x
faster on the default.

## The paths that are not the happy one

| | civetan -j1 | vitest 1 worker | per unit, civetan | vitest |
|---|---:|---:|---:|---:|
| 500 awaiting cases | 241ms | 476ms | 148µs | 166µs |
| 200 failing cases | 241ms | 666ms | 372µs | 1,372µs |

A failure costs about four times what a passing case does — it resolves where it was
written and renders a difference — and that is still a quarter of what the same failure
costs elsewhere.

## What was left, and what came of it

Two guesses were wrong and worth recording. The per-case timeout was thought to dominate
the cost of a case; turning it off with `-t 0` moves 1000 cases from 267ms to 260ms, so it
is 7µs of the roughly 100µs. And the per-case figure is not all runtime: a file with a
thousand cases is a longer file, and part of what the slope measures is compiling it.

What a profile did show, at `-j 1` and not only in workers, was 31% of the run in
`waitForWorker` and `makeSyncRequest` — the round trip to Node's ESM loader thread, once
per module. `module.registerHooks` runs the same hooks in-thread and costs nothing
measurable to install. That is now what civetan uses when it can: 29–45% off every shape,
and its own suite from 9,230ms to 7,266ms. Taking it needed a synchronous config finder
and `Civet.compile` in sync mode, and a run whose Civet config is code rather than JSON
still gets the old registration.

## Compiling, and why nothing more is being done about it

What is left after that is the cold path, which is Civet compiling the specs. Measured on
real spec files, compiling is 96–98% of it: type stripping costs 0.4–4.9ms and composing
the map 0.5ms, against 185–246ms for a 300-line file. Source maps are 2–8% of the compile,
so giving up locations would buy nothing. Cost is linear in lines — about 10ms a call plus
450µs a line — so splitting a large spec does not reduce it.

Civet ships a worker pool, off unless `threads` is passed, and only for asynchronous
compiles. Handing it the 24 files of this repository's own `spec/` takes 2,796ms down to
1,044ms. Compiling ahead of the run through that pool is therefore cheap to build — but it
was measured and not built, because of where the cost actually falls:

- With a warm cache there is no compiling to speed up, which is every run but the first.
- At the default `-j`, compiling is already spread across the worker processes.
- This repository's own suite is 7,025ms warm against 7,902ms cold: 877ms of exposure in
  total, of which such a change could take part.

That leaves `-j 1`, the first run of a watch, and a CI with no cache — and the CI is
already answered by keeping `node_modules/.cache/civetan` between runs. So the remaining
prize does not pay for a second kind of concurrency, a second place where a failure has to
be swallowed, and a prewarm that has to know to stay out of the way of a module adapter.

Civet itself is not the answer either. A profile of it compiling three real specs is flat:
about 40% in the parser combinator machinery — matching a sequence, entering and leaving a
rule, the memo table — 9% walking the AST, 7% collecting garbage, and a long tail of rules.
There is no place to fix. The one question worth putting upstream is the 19% in `enter` and
`exit`, which look like they exist to report on rules rather than to apply them.
