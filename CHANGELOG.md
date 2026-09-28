# Changelog

What changed, and what that means for code already written against it. Dates are the day
the version was published.

The rules for what counts as a break are in
[docs/releasing.md](https://github.com/synpuls/civetan-dance/blob/main/docs/releasing.md).

## 0.2.0 — Unreleased

- Fix `--init --globals` disabling automatic `@types` loading when `types` was unspecified.
  Initialization now loads globals through a declaration file in that case, preserving
  existing compilation inputs; explicit and inherited `types` lists are still extended.
  Configuration and references are interpreted by the project's TypeScript, including
  package `tsconfig` fields and `${configDir}`. Invalid settings, unsupported `noResolve`
  with automatic types, and new declarations that would shadow `.js`/`.jsx` are rejected
  before writing. Without TypeScript, runtime globals are configured successfully and
  type files are untouched; install TypeScript and rerun `--init --globals` to configure
  types. A resolved TypeScript installation that fails to load remains an error.
  The `types: ["civetan-dance/globals"]` written by 0.1.0 is still an explicit list:
  delete the `types` key and rerun to restore automatic loading (`[]` does not restore it).
- A spec file that registers no cases of its own is now reported as having none under
  `-j 2` or more even when a `--setup` module registers cases. Workers used to count the
  setup's cases toward the file and run it as if it had some; they now count only what the
  file registered, as `-j 1` already did.
- **Breaking:** a case keeps the snapshots it recorded only when it passes, with its `after`
  cleanup and every assertion it started. In 0.1.0 a snapshot was kept as soon as the matcher
  ran. Now a case that fails creates no new snapshot or snapshot file, even where new ones may
  be recorded. Under `-u`, it rewrites neither an existing record nor its
  `match_inline_snapshot` literal. What it referred to is kept as it was.
  With `--retries`, each attempt records on its own. A retry compares against the records as
  the run found them, not against what a failed attempt recorded. In 0.1.0, a first attempt that
  recorded a new snapshot and then failed made the retry compare against that value. Only the
  attempt that passes saves anything. When a retry passes, a key only the failed attempts used
  no longer counts as used: a run that reaches every case reports it as unused, and `-u`
  removes it.
  A `before_all` or `after_all` saves its snapshots only when every callback of that kind in its
  suite succeeds. Work a case leaves running after it ends can no longer record a snapshot into
  the next case. What it records is neither compared nor saved, `match_inline_snapshot`
  included: the matcher answers that it was not recorded, and the run names each such record in
  a warning before it ends, without changing any case's verdict or the exit code. The record or
  baseline it would have used is kept from being removed by a whole `-u` run. A callback belongs
  to the case whose work started it, and that of a shared resource to whoever created the
  resource. The callback of a resource a `before_all` created, such as the handler of a server
  it started, records for the case of that suite (or a suite inside it) in the same file that
  is running when it fires, as in 0.1.0: it is compared under that case's key, and a mismatch
  fails that case, `soft` or not. A resource a case created, such as a socket or a server the
  first case opened lazily for the cases after it, stays that case's, so a record its callback
  takes for a later case is refused, even inside the later case's listener.

## 0.1.0 — 2026-09-03

First release. Nothing to migrate from.

What it fixes in place from here on:

- **The public surface**: the values and types reachable from `civetan-dance`. Removing one
  is a break. `civetan-dance/globals` puts the same values on `globalThis`.
- **The JSON reporter**, described in
  [docs/json-reporter.md](docs/json-reporter.md). Its `schema` number says when the shape
  of an event changed.
- **The module runtime contract**, `apiVersion = 1`, described in
  [docs/module-runtime.md](docs/module-runtime.md).
- **The snapshot format**, whose first line names it: `civetan-dance snapshot v1`. A record
  this version cannot read — a stamp it does not know, or damage below one it does — stops the
  case rather than being overwritten. Replacing such a file takes a run that reaches every case
  in it: `-u` with no `-g`, `-f`, or `.only`. That run is the one place a record is rewritten
  without being read first.
- **The CLI**: the options `civetan --help` prints, and the three exit codes (0 passed,
  1 a test or hook failed, 2 the run did not hold together).
- **What a run does without being asked**, because changing it later turns a passing run
  into a failing one:
  - A case with no recorded snapshot writes one and passes. With `CI` set in the
    environment it fails instead; `--new-snapshots` says which, and `-u` always records.
  - `.only` narrows the file it is written in. A worker holds one file and can never see
    another's, so a focus that crossed files would mean one thing in parallel and another
    under `-j 1`.
  - A run that reaches every case removes records no case asked for, and with `-u` the
    whole snapshot file when no case in that spec takes one any more.
  - A snapshot file or a spec that changed while the run was reading it is left alone, and
    the run says so rather than writing over what changed it.

Not fixed, and expected to move: the wording of anything meant for a person to read, where
under `node_modules/.cache` a run keeps what `-f` replays, and the shape of the
documentation reporter's output.
