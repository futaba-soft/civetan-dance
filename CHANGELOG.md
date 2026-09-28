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
  removes it. A narrowed run leaves it as it is.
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
- **Breaking:** a `-u` run that reaches every case removes a snapshot record only once it has
  seen that nothing owns it: its case or suite hook is gone from a spec the run loaded
  completely, or it passed without asking for that record (a key past the last `match_snapshot`
  it now takes, or one only an `if` it no longer enters used). In 0.1.0 such a run removed every
  record no case asked for. Now these are kept, under `-u` too:
  - the records of a case that was skipped (`it.skip`, `describe.skip`) or left as todo;
  - the records of a case that failed, including one that failed before reaching its
    snapshot, and of one its `before_all` blocked;
  - the records of two cases or hooks that share a path. Neither of them writes one either, new
    or under `-u`: the record they share stays as it was, and the run names them in a warning.

  The same rule decides what a run without `-u` reports as no longer used. A run narrowed with
  `-g`, `-f` or `.only` still removes nothing and reports nothing as unused, as in 0.1.0: under
  `-u` it updates the records it reaches and leaves the rest. As in 0.1.0, `.only` selects
  cases only in the file it is written in. What it narrows here is which run removes records:
  under `-j 1` all files share one run, so a `.only` anywhere keeps it from removing records in
  any file; with `-j 2` or more only its own file's worker is narrowed, and the other files are
  tidied. `-u` now says how many records it
  removed, as it already said how many files. A snapshot file whose last record is removed is
  deleted, rather than left holding only its first line, which the next run would refuse to
  read. A snapshot file no case opened is
  removed or rewritten only when it still holds what it held when the run started; one that
  changed meanwhile is left alone and named, as a file a case opened already was.
- **Breaking:** a snapshot file this version cannot read (an unknown first line, or damage below
  it) is replaced by `-u` only when that run reaches every case and every case and suite hook
  in the spec passes. The replacement holds what those cases and hooks recorded. In 0.1.0 a
  `-u` run that reached every case replaced it whatever became of the cases. Now, when a case
  in the spec is skipped or todo, or two declarations share a path, the case that reaches the
  file fails and says why, and the file is left as it was. When a case or hook fails during the run, the file is also kept byte for
  byte, and a warning names it as not recorded again. A file no case reached, which the run may
  not replace, is kept and named in the same warning. When every case and hook passed but the
  replacement cannot be written, because the file changed during the run or the write failed,
  the file is left as it is, and the run reports a new `snapshot-error` event, counts it in the
  new `totals.snapshot_errors`, and exits with code 2, which still means the run did not hold
  together. In 0.1.0 a file that changed was named in a warning and the run exited with code 0,
  and a write that failed ended the run without `run-end`. The promise of
  0.1.0 still holds: only a `-u` run that reaches every case replaces such a file.
- **Breaking:** a snapshot file or a `match_inline_snapshot` source that the run was to write,
  update or remove and could not no longer ends the run without `run-end`. The run reports a
  `snapshot-error` naming it with why, counts it in `totals.snapshot_errors`, and exits with
  code 2, although the cases that recorded it keep their verdict; the rest are still written.
  This covers a new snapshot recorded without `-u`, too. A file left alone because it changed
  while the run was reading it is still only named in a warning, and does not change the exit
  code. A `match_inline_snapshot` source is now written to a temporary file beside it and then
  put in place, as a snapshot file already was, so a write that fails part way leaves the spec
  as it was. Because that puts a new file in the spec's place, a spec that is a symbolic link,
  has another hard link, or is read-only is not written back: it is named in a
  `snapshot-error` in the same way.
- **Breaking:** `match_inline_snapshot` under `-u` rewrites only the literal written directly as
  its argument, at the call the stack names by line and column: a `"""` block without
  interpolation, or a string on one line. In 0.1.0 it rewrote the first `"""` block within three
  lines of the call's line, which could be another block entirely, and reported success when it
  found none. Now an argument it cannot rewrite (a name, a concatenation, an interpolation), or a
  call it cannot find where the stack says, is left as it was and reported as a `snapshot-error`,
  with exit code 2, instead of a silent success. When cases ask for different values at one
  literal, none is written, and the run reports a `snapshot-error` naming both, with exit code
  2, instead of keeping the last one. The same value asked for twice is written once. The cases
  keep their verdicts. What is written is escaped so it reads back as the recorded value, with
  a carriage return, U+2028 and U+2029 always written as escapes, and the rest of the spec, its
  line endings included, is kept byte for byte. A spec with an unescaped U+2028, U+2029 or
  carriage return not followed by a line feed anywhere in it, which a stack counts as a line
  break and the spec's lines do not, has none of its inline snapshots rewritten: each is
  reported as a `snapshot-error`. Escaping the character lets them be rewritten.
- **Breaking:** `-f` (`--failed`) runs the failures that are still unresolved, not the ones the
  last run reported. In 0.1.0 every run replaced the memo with its own failures, so a run of
  one spec file, or one narrowed by `-g`, forgot every failure elsewhere, and a run without `-f`
  never read it. Now every run adds its failures to it, and a case leaves it only when a run
  sees it pass with everything it recorded saved, or finds it gone: a spec which loaded
  completely no longer declares it under a project the run ran for its kind of case (unit or
  browser), or declares it only as unit cases while it is remembered under a browser project,
  or the spec file is no longer there in a directory the run searched for specs. A case that was
  skipped, todo, blocked or filtered, of a spec whose import failed or whose worker ended early,
  of a spec file removed from somewhere the run did not search, or that passed while what it
  recorded could not be saved, stays remembered. The same path under another browser project is
  its own entry. One under a browser project the spec no longer runs it under (a project renamed
  or no longer registered, or no project, from before projects were registered) stays until the
  memo is deleted, and `-f` runs nothing new for it, as for a renamed case. When none of the remembered failures is in a spec the run collected, `-f` runs
  everything, as 0.1.0 did once the removed spec had dropped out of the memo. The memo is
  worked out again from what it holds when the run ends, so failures another run added in the
  meantime are mostly kept (nothing locks it), a memo that is there but cannot be read is left
  as it is, and it is written to a temporary file and put in place, so a write that fails leaves
  the previous memo readable.
- Something at a snapshot file's place that cannot be read at all, such as a directory, still
  fails the cases of that spec that take a snapshot, with the reason; a warning now names it as
  well, and nothing is written over it or removed from it. A snapshot file in a `__snapshots__`
  directory this process may not enter is treated the same way. 0.1.0 took it for no file: the
  case recorded a new snapshot and passed without comparing against the one there.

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
