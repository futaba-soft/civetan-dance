# JSON reporter contract

`civetan -r json` writes one event per line. This format is a public contract.

## Output format

A run is a sequence of these events:

| event | meaning |
|---|---|
| `run-start` / `run-end` | The start and end of a run. `run-end` is always last and contains totals |
| `file` | Results for this spec file start here. Emitted in both serial and parallel runs |
| `group` | describe / context |
| `case` | One result. `file` and `path` identify it; `full` is human-readable. It has `duration` and `location`, plus `failure` when it fails |
| `hook-error` | A `before_all` / `after_all` failure. It belongs to a suite rather than a case |
| `runtime-error` | The module runtime failed to start (`setup`) or close (`close`) |
| `note` | A warning or similar note. Always before `run-end` |
| `output` | Output logged by the spec. `stream` is `stdout` / `stderr` |
| `file-error` | The file yielded no results (load failure, abnormal worker exit, or timeout). It includes its own `path`, so no `file` event precedes it |

```json
{"type":"run-start","schema":8}
{"type":"file","path":"spec/.demo/diff.spec.civet"}
{"type":"case","name":"should eq …","full":"structural diff should eq …",
 "file":"spec/.demo/diff.spec.civet","path":["structural diff","should eq …"],"depth":1,
 "status":"failed","duration":0.75,
 "location":{"file":"spec/.demo/diff.spec.civet","line":13},
 "then":"it should eq",
 "failure":{"kind":"assertion","message":"expected … to eq …",
            "expected":"…","actual":"…",
            "diff":[{"op":"equal","text":"{"},{"op":"delete","text":"  name: \"Alicia\","}],
            "extras":[]}}
{"type":"run-end","schema":8,"timed_out":false,"duration":158.5,
 "totals":{"passed":0,"failed":1,"skipped":0,"todo":0,"filtered":8,"excluded":0,
           "blocked":0,"file_errors":0,"hook_errors":0,"runtime_errors":0},
 "failures":[{"file":"spec/.demo/diff.spec.civet","path":["structural diff","should eq …"]}]}
```

Use `file` and `path` together to identify a case. `full` joins the path with
spaces for display and `-g`, so different structures can produce the same value.
`run-end.failures` and the state saved by `-f` use `{ file, path }` references.

A failed browser case may add a `browser` field to `case.failure`. This is additive in schema 8:
consumers that do not render browser diagnostics continue to ignore it like any other unknown field.

```ts
interface BrowserFailurePayload {
  readonly steps: readonly BrowserStepRecord[]
  readonly attachments: readonly BrowserAttachment[]
}

interface BrowserStepRecord {
  readonly id: string
  readonly kind: "action" | "observation" | "expectation" | "raw"
  readonly text: string
  readonly status: "armed" | "passed" | "failed" | "skipped"
  readonly duration?: number
  readonly source: { readonly file: string; readonly line: number;
                     readonly column?: number; readonly text: string }
  readonly target?: string
  readonly detail?: string
}

interface BrowserAttachment {
  readonly kind: "screenshot" | "trace" | "video" | "download" | "log" | "aria-snapshot"
  readonly path: string
  readonly mime?: string
}
```

Step records preserve source order and describe actions, armed observations, and judged or skipped
expectations. Attachment paths are relative to the working directory.

`file` is the spec that ran. `location` is the declaration or failure source
location. A shared helper imported by two specs therefore produces separate
results owned by each spec.

## JSON output guarantees

| guaranteed | |
|---|---|
| One event per line | Events never wrap across lines, and no unreadable lines appear (spec output goes into `output` events) |
| `schema` | An integer on `run-start` and `run-end`. Increment it for incompatible format changes. Consumers must reject unknown versions |
| Order | `run-start` is first and `run-end` is last. `note` is always before `run-end` |
| Existing fields | Their presence, types, and meanings remain stable within a schema version |
| Exit codes | Do not change the meanings of 0 / 1 / 2 described below |

| not guaranteed | |
|---|---|
| No new fields | Consumers must ignore unknown fields; adding one does not increment `schema` |
| No new event types | The same rule applies. Skip unknown `type` values |
| No new `status` values | There are currently seven. Do not discard unknown values; count them as cases that did not run |
| Human-readable strings | The text of `failure.message` / `note.text` / `file-error.message`. Use `kind` or `status` for decisions |
| `duration` | It is a measurement, not a reproducible value |

Each line is written in full, including `output` events larger than a pipe's
single-write capacity. If the reader closes early (`civetan … | head`), civetan
stops writing without changing the run's exit code. A write failure for a file
named with `-o` exits with code 2.

`status` records why a case did not run: `skipped` (`.skip`), `todo`, `filtered`
(`-g`), `excluded` (`only`), or `blocked` (failed `before_all`). Human-readable
totals combine the first four and count `blocked` separately.

Exit code 2 means a `file-error` or `runtime-error` occurred. Code 1 means a test
or lifecycle hook failed. Otherwise the code is 0.

Spec stdout and stderr are captured as `output` events so they cannot corrupt the
JSON stream.

Its position depends on the execution mode.

| | serial (`-j 1`) | parallel |
|---|---|---|
| when emitted | Immediately after the test case that emitted it | Collected together before that file's events |
| `path` | The test case's file; empty during loading | That file |

Two kinds of output are dropped.

- **Beyond the limit:** stdout and stderr are each limited to 1 MiB in serial
  runs, or per file in parallel runs. Excess data is dropped and an
  `[civetan] … is being dropped` notice is retained outside the limit.
- **After a timeout:** remaining cases in that file do not run and snapshots are
  not written because timed-out work may still be active. A warning is emitted
  before `run-end`.
