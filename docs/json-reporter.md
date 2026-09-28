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
| `snapshot-error` | The run was to save something it recorded and could not: a snapshot file to write, replace or remove, an inline snapshot to write back (including one `-u` cannot rewrite, or one that cases asked to hold different values), or a screenshot baseline. The cases behind it passed. It has the `path` and a `message` saying why |
| `note` | A warning or similar note. Always before `run-end` |
| `output` | Output logged by the spec. `stream` is `stdout` / `stderr` |
| `file-error` | The file yielded no results (load failure, abnormal worker exit, or timeout). It includes its own `path`, so no `file` event precedes it |

```json
{"type":"run-start","schema":9}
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
{"type":"run-end","schema":9,"timed_out":false,"duration":158.5,
 "totals":{"passed":0,"failed":1,"skipped":0,"todo":0,"filtered":8,"excluded":0,
           "blocked":0,"file_errors":0,"hook_errors":0,"runtime_errors":0,"snapshot_errors":0},
 "failures":[{"file":"spec/.demo/diff.spec.civet","path":["structural diff","should eq …"]}]}
```

Use `file`, `path`, and the optional `project` together to identify a case. `full` joins the
path with spaces for display and `-g`, so different structures can produce the same value.
`run-end.failures` and the state saved by `-f` use `{ file, path, project? }` references.
When no project is selected, `project` is absent and the identity string and saved memo have
exactly the same shape as schema 8.

A browser case adds `browser` at the case level on both success and failure. The value is a
complete, independently validated browser-schema-2 envelope; `failure.browser` is no longer
written. Retry entries carry the envelope for their own attempt as `attempts[].browser`.

```ts
interface BrowserReportEnvelopeV2 {
  readonly browser_schema: 2
  readonly result: BrowserCaseResultV2
}

interface BrowserReportStepV2 {
  readonly id: string
  readonly kind: "action" | "observation" | "expectation"
  readonly phase: "prepare" | "run" | "settle"
  readonly status: "passed" | "failed" | "skipped"
  readonly label: BrowserBoundedTextV1
  readonly description: BrowserBoundedTextV1
  readonly intent: BrowserMeasurementV1
  readonly verdict_basis:
    | { readonly kind: "canonical"; readonly matches: boolean }
    | { readonly kind: "backend-assertion"; readonly matches: boolean;
        readonly backend: string; readonly contract_version: number;
        readonly assertion: BrowserCriterionV1["kind"] }
    | { readonly kind: "execution"; readonly outcome: "passed" | "failed" | "skipped" }
  readonly actual?: string | number | boolean | null
  readonly actual_evidence?: { readonly kind: "operand" | "redacted" | "diagnostic" | "unavailable" }
  readonly observed?: {
    readonly matched_count: number
    readonly samples: readonly BrowserEventEvidenceV1[]
    readonly samples_truncated: boolean
  }
  readonly comparison?: BrowserComparisonV1
  readonly diagnostic?: BrowserBoundedTextV1
}

interface BrowserBoundedTextV1 {
  readonly text: string
  readonly truncated: boolean
  readonly original_utf8_bytes: number
}
```

Step records preserve source order. Their `kind` and `phase`, rather than an ID prefix, distinguish
actions, armed observations, and judged or skipped expectations. `intent` is the closed source of
truth for query, owner/scope, subject/masks, polarity, capture, route, and raw-boundary semantics;
`description` is generated from it, bounded with the same function by producer and validator,
and is not parsed back. Comparison displays and diagnostics use the bounded-text wrapper.
Display text is limited to 4096 UTF-8 bytes at projection time, and
event observations retain the total count plus the first 20 safe samples. Both truncation markers
are mandatory even when false. Event URLs remove only URL userinfo and retain query values and
fragments, without a 2048-character limit.

The same bounded-text wrapper applies to step `label` / `description` / `source.text`, group
`description` / `source.text`, resource scope `label`, target `description`, attachment `name`,
collector `reason` / `message`, and event sample `method` / `level` / `dialog_type`. Empty display
text is valid. Truncation ends at a complete UTF-8 character and records the original byte count.
Terminal step and diagnostic lines also truncate at UTF-8 boundaries (120 bytes including the
ellipsis, excluding indentation and the status symbol).

Executable values stay complete: pattern strings and regex sources, criterion expectations,
query filters, action operands, actual operands, project names, IDs, source files, and attachment
paths are never shortened for display. Empty text/value/title expectations and selection values
are accepted. Report-only string length limits and the 64-mask limit are removed. Time operands
accept the same finite, non-negative fractional values as the public API; count expectations
must be non-negative safe integers and are rejected during declaration otherwise. Route
continuation URLs preserve their declared absolute or origin-relative spelling; actual and event
URLs remain absolute. The envelope normalization budgets, sample limit, and group depth limit
still apply. Oversized envelopes do not yet have a reduced representation.

Sequential browser matchers in one case are merged into one envelope. Step, group, collector,
and cleanup IDs receive a matcher prefix; group parents retain the corresponding prefix.
Both step attachment indices and saved collector attachment indices refer to the combined
attachment array. A merge requires the same case attempt and effective backend configuration.

There are no separate count caps on steps, attachments, or collectors. The whole envelope
still has normalization budgets of 100,000 nodes, 8 MiB of charged string/key data, and depth 64
(these are defensive traversal budgets, not a measurement of serialized JSON size).
The 20-event sample limit and maximum expectation group depth of 16 also remain.
If constructing or merging a report fails, the case fails and the runner continues to later
cases and `run-end`. An existing assertion failure remains the primary cause, with the report
construction error in `failure.extras` with `phase: "report"`. The `report` phase has the
lowest priority, after setup, around, body, assertion, and cleanup (`after`); cleanup failures,
including artifact finalizer failures, remain primary or in extras ahead of report errors.
An attempt containing a report construction or merge failure is never retried, even when an
assertion also fails and `--retries` is enabled. The failed envelope is omitted and is neither
retried nor replaced with a partial or reduced envelope.

Playwright error messages are sanitized where native calls and assertions enter the adapter:
userinfo is removed from ordinary embedded URLs delimited by whitespace, double quotes,
angle brackets (`<`, `>`), or backticks before display bounding. Apostrophes within userinfo
are included in the redaction; userinfo containing any of those delimiters is outside this scope.
Step diagnostics, case failure messages that include the backend diagnostic,
and cleanup extras receive that same safe prose. This is not a blanket replacement in user text
or text expectations.

Every schema-2 step has a `verdict_basis`. Its `matches` is the comparison result **after
polarity**, and must agree with the step status. An execution basis instead records an `outcome`
matching the status. The validator rejects a passed result containing any failed step.

| Verdict basis | Allowed actual evidence | Validation |
| --- | --- | --- |
| `canonical` | `operand` | Recompute the criterion from the same complete scalar operand; reject a contradiction. |
| `canonical` | `redacted` | URL userinfo was removed from an operand or expectation; use the saved runtime `matches`. |
| `backend-assertion` | `unavailable` | Accept passed or failed backend assertions without an `actual`. Never read again after success. |
| `backend-assertion` | `diagnostic` | Failed assertion only; do not reinterpret the diagnostic with Civetan's comparator. |
| `execution` | absent or `unavailable`; `diagnostic` on failure | Actions, computed/raw predicates, or failures before a comparison completes; no invented criterion or operand. |

`operand`, `redacted`, and `diagnostic` require `actual`; `unavailable` forbids it. A scalar's
type must match its criterion (count is a non-negative safe integer). `null` cannot stand in for
missing evidence. Backend identity, driver contract version, assertion kind, and delegated state
intent must agree. A passed executable criterion cannot bypass comparison by claiming `execution`.
Success accepted within the deadline is final; later clock checks, rereads, or report evaluation
must not overturn it. A timeout or protocol error before a valid comparison completes uses an
execution failure; any value acquired before that failure is diagnostic.

URL criteria contain the resolved absolute expectation, using the owning visitor/context's base
URL. Literal text is preserved without URL redaction. Canonical text and title comparisons normalize
whitespace; regular expressions and value strings retain their comparison rules. Native Playwright
assertions retain their own semantics, including shadow DOM and submit input text. ARIA snapshots
use a canonical comparison of the single acquired snapshot. Backend conformance is tested against
stable fixtures and positive/negative assertion vectors, rather than a second API's post-verdict read.

Counters, indices, and source positions must be safe integers. Measured durations and timeouts
remain finite non-negative numbers and may be fractional. Schema-1 browser envelopes are rejected;
consumers must switch explicitly. The outer event schema remains 9.

Attachment paths are relative to the working directory. `name`, when present, identifies the
matcher or logical artifact set. `role` describes what the attachment proves:

- `expected` is the version-controlled baseline itself; it is referenced in place and is not
  copied into the artifact directory.
- `actual` is the exact value or image the matcher compared. It is written only when that
  comparison fails, under the configured artifact root.
- `diff` is the failed comparison's derived difference, also under the artifact root.
- `failure` is general evidence collected after an attempt fails, such as the full-page failure
  screenshot. It is not the matcher's `actual` and must not be interpreted as one.

For `match_screenshot`, a settled mismatch emits `expected`, `actual`, then `diff`. The actual is
the exact capture used by the comparison, not the later full-page `failure` screenshot. Its diff
PNG uses transparent pixels for unchanged positions and opaque magenta for changed positions.
Baseline creation/update, a match, or two unstable consecutive captures emits none of these three.

Trace and ARIA attachments do not pretend to be comparison operands and therefore normally omit
`role`. Civetan-generated artifact path components remove URL userinfo before both readable text
and hashing, but retain query text. Generated trace filenames use the same rule.

User-authored strings are not URL-redacted. In particular, case `name`, `full`, and `path`, project
names retain their complete spelling. Screenshot display names and browser `source.text` use
bounded text without URL replacement. Case identity,
`--grep`, and snapshot keys depend on that boundary. Trace content and query tokens are also not
redacted.

The internal evidence sink enforces role placement before an attachment reaches this envelope:
`expected` references its baseline outside the artifact root, while bytes for `actual`, `diff`, and
`failure` are written below that root. This hardening does not increment schema 9 because the
serialized attachment meaning is unchanged.

Adding `role` and `name` did not increment the event schema: they are optional fields inside the
already additive `failure.browser` payload, which schema-9 consumers are explicitly allowed to ignore.
Role-less schema-9 attachments remain valid, so no existing event changes meaning merely by being
read under this contract.

## Case identity and retries

Browser artifact identities use declaration paths relative to the fixed repository root (the
nearest ancestor with `.git`), falling back to the enclosing project/configuration root when
there is no repository. Display paths remain relative to the working directory. Changing the
working directory inside the same repository does not change a browser case's logical identity.
Ordinary unit cases do not require browser artifact identities and may load specs outside that
root. Browser declarations themselves must stay within their identity root.

Schema 9 adds these fields:

```ts
interface CaseRef {
  readonly file: string
  readonly path: string[]
  readonly project?: string
}

interface AttemptRecord {
  readonly retry: number
  readonly status: Status
  readonly duration: number
  readonly failure?: Failure
}

interface CaseEvent extends CaseRef {
  // existing fields omitted
  readonly attempts?: readonly AttemptRecord[]
  readonly flaky?: boolean
}
```

`retry` is zero for the initial attempt. `attempts` is absent when the case ran once, including
when retries were configured but were not needed. When present, it contains every attempt in
order, including the final attempt. `flaky: true` means an earlier attempt failed and the final
attempt passed; `flaky` is otherwise absent. The case event's `duration` is the sum of its attempt
durations when a retry ran.

Totals and `run-end.failures` describe only final case outcomes. Do not add failed entries from
`attempts` to failure totals. A timed-out case is not retried because its work may still be active.

Snapshot keys and failed-case replay also include `project` when it exists. A consumer that groups,
deduplicates, or links cases must therefore use all three identity components and must not fold two
projects together.

When several browser projects are registered, one browser case produces one case event per project.
Unit cases are not expanded and omit `project`. `--browser-project` narrows the browser rows before
execution; `run-end.failures` retains the selected project on every failed row.

### Migrating a schema-8 consumer

A consumer that rejects unknown schemas must explicitly accept schema 9. It must also:

- allow optional `project` on case events and `run-end.failures`, and include it in identity keys;
- allow optional `attempts` and `flaky` on case events;
- keep using the top-level case `status`, totals, and `run-end.failures` as final outcomes rather
  than counting intermediate attempt failures.

Consumers that do not display retry history may ignore `attempts` and `flaky`, as they do other
unknown fields. A consumer that cannot represent project-aware identity should reject case events
with `project` rather than silently merging them. Runs without a project keep the old event and memo
shapes, but their boundary events still say `schema: 9`, so merely ignoring the version is not a safe
migration.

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

Exit code 2 means a `file-error`, `runtime-error` or `snapshot-error` occurred. Code 1 means
a test or lifecycle hook failed. Otherwise the code is 0.

`snapshot-error` and `totals.snapshot_errors` were added in 0.2.0 without a new `schema`: a new
event type and a new field are what the table above leaves open. A consumer that skips unknown
events still reads every case correctly, but only the exit code tells it the run did not pass.
Code 2 keeps its meaning, that the run did not hold together: the cases behind a
`snapshot-error` passed, and the run could not save what it recorded for them. A file the run
left alone because it changed while the run was reading it is named in a `note` instead.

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
