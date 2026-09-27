# civetan-dance

<img width="500" alt="ChatGPT Image 2026年8月31日 02_22_08" src="https://github.com/user-attachments/assets/281a56fe-588d-499e-8653-531a5a1f7562" />


A behaviour-driven test framework for TypeScript. Specs are written in
[Civet](https://civet.dev/) and read from conditions to expected behaviour.

> [!WARNING]
> civetan-dance is currently a prototype. Its syntax is not yet stable and may
> change in backward-incompatible ways.

Requires Node.js `^22.18.0 || >=24.0.0 <27.0.0` on Linux or macOS. Windows is not
supported because the runner relies on process groups and POSIX signals.

Type checking specs requires TypeScript 5.4 or newer, the version that brought
`NoInfer`. Running them does not: Node.js loads the package from either module
system. The package is ESM only, so which projects can read its types depends on
that:

| The project | Reads the types under |
|---|---|
| `"type": "module"` | `bundler`, `node10`, `node16`, `nodenext`, `node20` |
| CommonJS | `nodenext` on TypeScript 5.8, or `node20` on 5.9 |
| CommonJS on `node16` | nothing — `node16` has no way to import an ESM-only package |

`classic` resolves no package that describes itself with `exports`, this one included.

<!-- browser-package-boundary:start -->
Supported Node.js versions are exactly `^22.18.0 || >=24.0.0 <27.0.0`, as declared by
`package.json#engines`. The documented package entry points are `civetan-dance` and
`civetan-dance/browser`; use their documented global type entries only when enabling the
corresponding global API. Other package paths are unsupported implementation details.

With `moduleResolution: node10`, a type-only deep import may resolve even though the package
`exports` map does not expose it. Such deep imports remain unsupported. This is a known
limitation of that resolver mode, not an additional public entry point.
<!-- browser-package-boundary:end -->

## Start here

### 1. Install and initialize

```sh
npm install -D civetan-dance
npx civetan --init
```

`--init` creates the Civet settings required for `should` expressions and `#`
comments. It preserves existing settings when run again. In a workspace with no
`tsconfig.json` of its own, `--init --globals` adds the types to the nearest one
above it, which in a monorepo is the one at the root.

Recorded snapshots live beside the spec that took them, in `__snapshots__`, and belong
in version control. Nothing else a run writes does: the compiled specs and what `-f`
remembers both live under `node_modules/.cache`.

By default, specs import the APIs they use. To make the APIs global instead,
initialize with `--globals` now or rerun it later:

```sh
npx civetan --init --globals
```

With TypeScript installed in the project, this also configures types beside the nearest
`tsconfig.json`. It extends an explicit `compilerOptions.types` list, or uses
`civetan-globals.d.ts` to preserve automatic `@types` loading when no list is specified.
If TypeScript is absent, runtime globals are still enabled and initialization succeeds;
type files are untouched. Install TypeScript and rerun `--init --globals` to add the types.

If 0.1.0 added `types: ["civetan-dance/globals"]`, remove that `types` key and rerun to
restore automatic `@types` loading; changing it to `[]` does not restore it. See the
[CLI reference](docs/cli.md) for inherited settings and configuration checks.

### 2. Write a spec

Create `spec/split.spec.civet`:

```coffee
import { describe, context, param, subject, should, eq } from "civetan-dance"

describe "splitting a comma-separated line", ->
  line := param "a,b,c"
  it := subject -> line().split ","

  context "when the line contains commas", ->
    it should eq ["a", "b", "c"]

  context "when the line contains no commas", ->
    line.is "abc"
    it should eq ["abc"]
```

The `subject` is the action under test. Each `context` supplies its conditions;
the second one overrides `line` while reusing the same action and expectation
style.

### 3. Run it

```console
$ npx civetan spec
spec/split.spec.civet
splitting a comma-separated line
  when the line contains commas
    ✓ should eq ["a", "b", "c"]
  when the line contains no commas
    ✓ should eq ["abc"]

  2 passed, 0 failed
```

## The basic model

| API | Role |
|---|---|
| `describe` / `context` | Organize behaviour and conditions |
| `param` | Define an input that a context can override |
| `given` | Create a fresh prerequisite for each case |
| `subject` | Define the action under test |
| `it should ...` | Turn a matcher into a test case |

See [Writing specs](docs/writing-specs.md) for the full DSL, matchers, hooks,
spies, snapshots, and asynchronous prerequisites.

## Loading application code

Native mode is the default and lets Node.js load erasable TypeScript directly.
If the application needs `.tsx`, Vite aliases, `import.meta.env`, CSS, assets,
or Vite plugins, run its specs through the bundled Vite adapter:

```sh
npx civetan --module-adapter vite --project <root> spec
```

See [Execution modes](docs/execution.md) for the capability comparison and for
using an existing TypeScript loader.

## Everyday commands

```sh
npx civetan spec       # run specs
npx civetan spec -w    # watch files
npx civetan spec -f    # rerun the last failures
npx civetan spec -u    # update snapshots
npx civetan --help     # show every option
```

See the [CLI reference](docs/cli.md) for all options, reporters, timeouts, and
concurrency settings.

## Browser testing

Browser specs are written the same way, with the vocabulary from `civetan-dance/browser` and
Playwright behind it. `npx civetan spec --browser chromium` runs them. See
[Browser testing](docs/browser-testing.md).

## Documentation

- [Writing specs](docs/writing-specs.md)
- [Browser testing](docs/browser-testing.md)
- [Execution modes](docs/execution.md)
- [CLI reference](docs/cli.md)
- [JSON reporter contract](docs/json-reporter.md)
- [Module runtime contract](docs/module-runtime.md)

Examples of every built-in matcher are also available in
[`spec/examples/matchers.spec.civet`](https://github.com/synpuls/civetan-dance/blob/main/spec/examples/matchers.spec.civet).
