# Writing specs

This guide covers the APIs used after the first example in the README.

## How a spec is structured

| API | Meaning |
|---|---|
| `describe` / `context` | Group behaviour and state the conditions |
| `param` | An input with a default that inner contexts can override |
| `given` | A fresh per-case prerequisite |
| `subject` | The action or result under test |
| `it should ...` | A generated case named after its matcher |

```civet
import { describe, context, param, given, subject,
         should, eq, include_properties } from "civetan-dance"
import { Cop, Driver, Street } from "./drive.ts"

describe "driving", ->
  drunk := param<boolean>()
  cop := param<Cop | undefined> undefined

  driver := given -> new Driver { drunk: drunk() }
  street := given -> new Street cop()
  it := subject -> driver().driveOn(street()).currentOutcome()

  context "when the driver is sober", ->
    drunk.is false
    it should eq { type: "safe" }

  context "when the driver is drunk", ->
    drunk.is true

    context "with a police officer present", ->
      cop.is -> new Cop

      it "reports the arrest", (outcome) ->
        outcome should include_properties { type: "arrested", arrestedBy: cop() }
```

A `param` without a default must be assigned before a case runs. Each case gets
fresh `given` values. A value with a disposal method is disposed at the end of
the case.

## DSL reference

| Syntax | Meaning |
|---|---|
| `param<T>()`, `param value`, `param -> ...` | Define an overridable input |
| `<param>.is ...` | Assign a parameter in the current context |
| `given -> ...` | Define a fresh per-case prerequisite |
| `before fn`, `after fn` | Run hooks around each case; `after` unwinds from inner to outer |
| `before_all fn`, `after_all fn` | Run hooks once per suite |
| `around (run) -> ...` | Wrap a case and call `run()` exactly once |
| `it "name", (result) -> ...` | Run the subject, then a custom case body |
| `x should m`, `x should_not m` | Make an infix assertion |
| `x should soft m` | Record a failure and continue the case |
| `spy()`, `spy fn` | Create a function that records calls |
| `spy_on obj, key: value` | Replace and record a method for one case |
| `stub obj, key: value` | Replace a property for one case without recording it |
| `and_call_original` | Record a method while invoking its original implementation |
| `intercept_module "...", (original) -> ...` | Replace module functions; declare at spec top level |
| `stop_clock()`, `await advance_ms n` | Stop time for a describe tree and advance it manually |
| `describe.only`, `describe.skip` | Select or skip a suite; also available on `it`. `.only` narrows the file it is written in, not the run |
| `it "name"` | Declare a todo without a body |

## Matchers

| Category | Matchers |
|---|---|
| Identity | `be x` (`Object.is`) |
| Structure | `eq x`, `eq_strict x`, `include_properties { ... }` |
| Type and truthiness | `be_a Ctor`, `be_truthy`, `be_falsy` |
| Comparison | `be_greater_than n`, `be_at_least n`, `be_less_than n`, `be_at_most n`, `be_within(d).of x` |
| Strings | `match /re/`, `match "substring"` |
| Collections | `include ...xs`, `contain_exactly ...xs`, `have_length n`, `have_size n`, `all <matcher>` |
| Objects | `have_property "a.b", v?` |
| Predicates | `satisfy (> 3)`, `satisfy "description", pred` |
| Spies | `have_been_called`, `have_been_called_times n`, `have_been_called_with ...`, `have_been_last_called_with ...` |
| Snapshots | `match_snapshot`, `match_inline_snapshot """..."""` (update with `-u`). A case with no record writes one and passes, unless `CI` is set in the environment |
| Exceptions | `throw_error`, `throw_error Ctor`, `throw_error Ctor, "message"`, `throw_error Ctor, /re/`, `throw_error Ctor, (e) -> ...` |
| Changes | `change (-> x)`, `change (-> x), by: n`, `change (-> x), from: a, to: b` |
| Promises | `reject`, `reject_with "message"`, `reject_with /re/` |
| Asymmetric | `any Ctor`, `containing x`, `matching /re/` |

The repository's
[`spec/examples/matchers.spec.civet`](https://github.com/synpuls/civetan-dance/blob/main/spec/examples/matchers.spec.civet)
contains executable examples of every matcher.

### When a snapshot is saved

A case keeps the snapshots it recorded only if it passes. Its body, its `after` cleanup and
every assertion it started have to succeed first. Until then, what the case recorded is held
apart from the files, so a case that fails:

- records no new snapshot, and creates no snapshot file, even when the run may record new ones;
- leaves an existing record as it was under `-u`, and keeps every record it owns from being
  tidied away as unused, the ones it failed before reaching included;
- does not rewrite its `match_inline_snapshot` literal under `-u`.

With `--retries`, each attempt records on its own. A retry compares against the records the run
found, never against what an earlier attempt recorded. When a retry passes, only what that
attempt recorded is saved, and a key only the failed attempts used does not count as used.
When every attempt fails, nothing any of them recorded is saved.

A `before_all` or `after_all` records for its suite. Every callback of that kind in the suite
has to succeed before any of them saves its snapshots; the other kind is settled separately.

Work that a case leaves running after it ends cannot record a snapshot, so a late value never
lands in the next case's records. The matcher does not compare it and does not throw, since
nothing would catch it in a late callback: it answers that the value was not recorded, and the
run names each such record in a warning before it ends. This holds for `match_inline_snapshot`
too. The case's verdict and the run's exit code stay as they were. The record the late value
would have been compared with is kept as it was: a whole `-u` run does not remove it.

What counts as late follows the work, not the clock. A callback belongs to the case whose work
started it, and the callback of a shared resource belongs to whoever created the resource.

- A resource a `before_all` created, such as the handler of a server it started, answers to the
  case of that suite (or of a suite inside it) in the same file that is running when the
  callback fires. The snapshot is that case's: it is compared and recorded under the case's key,
  and a mismatch fails the case, `soft` or not. Fired when no such case is running, or from a
  case of another suite, it is refused.
- A resource a case created belongs to that case. A socket the first case opened, or a server a
  case started lazily and kept for the cases after it, calls back as the first case's work, so a
  snapshot taken there from a later case is refused even when it fires inside that later case's
  listener. Create such a resource in `before_all`, or take the snapshot in the case itself from
  the value the callback handed over.
- An `after_all` runs once its suite's cases are done, so what it created answers to no case.

### When a record is removed

Only a run that reaches every case removes records, or counts them as no longer used. A run
narrowed with `-g`, `-f`, `.only` or `--browser-project` updates the records it reaches under
`-u` and leaves every other record as it is. Which cases run is unchanged from 0.1.0: `.only`
selects cases only in the file it is written in, and the other files run all their cases. What
it changes is which run removes records. Under `-j 1` every file shares one run, so a `.only`
anywhere makes that run a narrowed one, and it removes no record in any file. With `-j 2` or
more each file runs in a worker of its own, so only the worker of the file holding the `.only`
is narrowed: the other files' records are removed and counted as above.

A record goes only once the run has seen that nothing owns it. Its owner is the case or suite
hook the record's key names, under the project it ran with. A run that reaches every case, with
`-u` or not, finds a record unused in two ways only:

- Its owner is gone. The spec loaded completely and no longer declares that case or hook, and
  the run ran the project the record was taken under.
- Its owner passed without asking for it: a key past the last `match_snapshot` the case now
  takes, or one only a branch it no longer enters used.

Everything else is kept, whatever the run reached:

- a case that was skipped or left as todo;
- a case that failed, even one that failed before reaching its snapshot, and one its
  `before_all` blocked;
- a browser project taken out of the registration. A
  record whose case is gone is kept too when the run did not run its project for every kind of
  case (unit or browser) the record could have come from, since a record does not say which;
- two cases or hooks with the same path. Neither can say the record is its own, so neither
  writes it, new or under `-u`, and the run names them in a warning.

Without `-u`, the run counts the unused records in a warning. With `-u`, it removes them and
says how many. A snapshot file whose last record goes is deleted rather than left holding only
its first line. A snapshot file that no case of the run opened is read at the end, and changed
only if it still holds what it held when the run started. Like a file a case opened, one that
changed meanwhile is left alone, and the run names it.

A snapshot file this version cannot read, because its first line is not the format's stamp or
something below it is damaged, fails every case that reaches it, unless the run is a `-u` run
that may replace it. `-u` replaces it only when the run reaches every case, runs every browser
project the spec registers, and every case and suite hook in that spec passes; the new file
holds what they recorded. When a case in the spec is skipped or todo, or two declarations share
a path, the case that reaches the file fails and says why. When a case or hook fails during the
run, the file is left as it was, byte for byte, and a warning names it as not recorded again.
When every case and hook passed but the new file could not be written, because the file changed
while the run was reading it or the write failed, it is left as it is now: the run reports a
`snapshot-error` naming it and exits with code 2, as a run that did not hold together does.
Either way the run does not pass. A file no case reached, which the run may not replace, is
left as it was as well, and the warning names it with what stopped the run; since no case
asked to record it, the run's result does not change.

Something at a snapshot file's place that cannot be read at all, such as a directory, or a file
this process may not read, fails every case of that spec that takes a snapshot, saying why,
under `-u` too. So does a file in a `__snapshots__` directory this process may not enter: the
run cannot tell whether a record is there, so it neither compares against one nor records one
afresh. The run goes on to its end, names it in a warning, and neither writes nor
removes anything there.

### What `-u` writes back into a spec

`match_inline_snapshot` under `-u` rewrites the string it was given, in the spec, once the run
ends. It finds the call where the stack says it was made, by line and column, in the spec read
with the Civet settings it was compiled with, and it replaces only the literal written directly
as the call's one argument:

- a `"""` block without interpolation, which stays a block laid out as it was;
- a string on one line, `"..."` or `'...'`, which is written as a double-quoted string.

What it writes is escaped so it reads back as the recorded value: quotes, backslashes, backticks
and line breaks included. A carriage return, U+2028 and U+2029 are always written as `\r`,
`\u2028` and `\u2029`, never as they are. A block that cannot hold the value that way becomes a
string on one line. The rest of the spec is kept byte for byte, its line endings included.

A stack counts U+2028, U+2029 and a carriage return with no line feed after it as line breaks,
where the spec's own lines, split at line feeds, do not. Civet may move one ahead of calls
written above it, as it does a postfix condition, so wherever it is in the spec, the line a
stack names may not be the call's, and a literal there may hold the same value. A spec that
holds one of them anywhere, as it is and not as an escape, has none of its inline snapshots
rewritten: each call is left as it was and reported as a `snapshot-error`, with exit code 2.
Escape such a character in the spec (`\r`, `\u2028`, `\u2029`). Line endings of `\r\n` are
not affected.

Anything else is not rewritten: a name bound to a string elsewhere, a concatenation, a template
with interpolation, a call the stack's position does not lead back to (its source map did not
carry the position back), or a literal that does not hold what the call was given. The spec is
left as it was, and the run reports a `snapshot-error` naming the call by line and column, with
why, and exits with code 2. civetan never runs the argument to find its value, never edits
where a name was defined, and never guesses at a nearby literal.

Two cases can reach one literal, through a helper they both call. Asking for the same value,
they have it written once. Asking for different values, they conflict: neither is written, the
literal keeps what it held, and the run reports a `snapshot-error` naming both owners and exits
with code 2. The cases keep their verdicts. Give each its own call, or update them one at a
time with `-g`.

### When a record cannot be saved

A run that cannot save what it recorded does not pass, even when every case did. A snapshot
file it was to write, update or remove, or an inline literal it was to write back, that cannot
be, because a file is where its directory should be, or its directory may not be written, is
left as it was. The run reports a `snapshot-error` naming it with why, and exits with code 2, as
a run that did not hold together does. The case keeps its verdict, and the rest are still
written. A snapshot file and an inline literal are both written to a temporary file beside them
and then put in place, so one that fails part way leaves the file as it was.

Putting a new file in the spec's place is not the same as changing the spec when its name is a
symbolic link, when it has another hard link, or when it is read-only. An inline literal in such
a spec is not written back, and the run reports a `snapshot-error` saying which.

A file that changed while the run was reading it is different: the run did not fail to write
it, it chose not to, so it would not undo the change. It is left alone and named in a warning,
and the exit code stays as the cases make it.

## Asynchronous prerequisites

`param`, `given`, and `subject` may return promises. Their accessors return the
resolved values:

```civet
user := given -> await create_user()
it := subject -> await api.get `/users/${user().id}`
it should include_properties name: "Alice"
```

Declare an asynchronous prerequisite before any `param`, `given`, or `subject`
that reads it. Declaring it later causes a runtime error.

## Browser specs

A spec that drives a browser uses the same structure with its own vocabulary. See
[Browser testing](browser-testing.md).
