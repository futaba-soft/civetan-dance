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
- leaves an existing record as it was under `-u`, and keeps the records it reached from being
  tidied away as unused. A record the case never reached, because it failed before getting
  there, is not kept: a whole `-u` run can still remove it. A later version keeps those too;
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
