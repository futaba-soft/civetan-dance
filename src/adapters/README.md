# module runtime — implementation notes

A module runtime handles only **how to load** a spec and the code that the spec reads.
Two ship with civetan; `--module-adapter <path>` also accepts an external one.

This document stays in the repository and is not included in the package.

| | What it does |
|---|---|
| [`native.mjs`](native.mjs) | Node reads modules directly. The ESM loader hook transforms `.civet` |
| [`vite.mjs`](vite.mjs) | Puts modules on the application's Vite module graph |
| External | anything with the three methods; a port of ni wrote one in 13 lines |

## The contract lives elsewhere

**The contract itself is in [`docs/module-runtime.md`](../../docs/module-runtime.md).**
That is where external adapter authors are sent, and it is **not repeated here** because two
copies would drift apart.

The rest of this document records the implementation: why it works this way and how it was verified.

**The fact that `native.mjs` needs only `resolveNative` and `importNative` shows that those two
host capabilities are enough.** If they were not, the bundled adapter would have to reach into
internals to compensate. A capability is something the host provides, not something the adapter
must use, so `vite.mjs` uses neither. Vite owns what Vite resolves. Asking Node would make the
adapter answer for a graph it did not build.

The `host` currently resolves only `.civet`, because that is all the loader resolves.

**The runtime itself makes `close` idempotent.** This does not depend on whether the underlying
object happens to allow repeated calls. Vite promises to "stop the server," not to stop it
idempotently. [`once.mjs`](once.mjs) provides that guarantee, and
[`spec/runtime.spec.civet`](../../spec/runtime.spec.civet) checks it in isolation with a fake
closer. A real server cannot distinguish a guarantee from accidental tolerance. If creation fails
partway through, anything already acquired is still closed.

## What the runtime owns

| The runtime owns | The core owns |
|---|---|
| Specifier resolution | Civet dialect policy and compile semantics (`../civet.mjs`) |
| Application transforms (aliases, JSX, env) | Framework identity checks |
| The module graph and its cache | Setup lifecycle, registration, execution, and reporting |
| Import execution and close | How failures are reported |

The runtime never touches `parseOptions`. The side with the URL determines the dialect;
`../civet.mjs` decides what that dialect means.

### The Vite adapter uses the target application's Vite

The adapter imports **the application's Vite**, not civetan's dependency
(`from_project` in `package-entry.mjs`). It therefore **cannot choose the version**. There are two
paths, selected by whether the environment API exists.

| | Vite 5 | Vite 6 and later |
|---|---|---|
| Resolve | `server.pluginContainer.resolveId(id, from, { ssr: true })` | `server.environments.ssr.pluginContainer.resolveId(id, from)` |
| Load | `server.ssrLoadModule` | `runner.import` from `createServerModuleRunner(ssr)` |
| JSX | `transformWithEsbuild` | `transformWithOxc` |

**`{ ssr: true }` and `environments.ssr` mean the same thing.** Specs run on the application's
**server side**, so both resolution and loading must use that graph.

Plain `server.pluginContainer.resolveId(id, from)` answers for the **client side**. For a package
that publishes different browser and Node files, it returns the browser version fixed in
`.vite/deps`, while `importModule` actually reads the Node version: **the two halves of one query
point at different graphs**. This was measured with both Vite 5.4.21 and 8.2.2.
`spec/runtime.spec.civet` installs a package that publishes browser and Node versions and checks
**both the resolved file name and the loaded value**.

**Both paths are tested.** This is why civetan's devDependencies contain both `vite` (version 8)
and `vite5` (`npm:vite@^5`). `spec/runtime.spec.civet` creates three runtimes—native, Vite 8, and
Vite 5—and runs the same checks against each one. With only one Vite installed, the path absent from the
development machine would remain untested.

`ssrLoadModule` and the module runner have **separate registries**, so they must not be mixed. The
same module would be evaluated once on each side. Each version therefore uses only one of them.

`transformWithEsbuild` is deprecated in Vite 8 and throws unless esbuild is installed separately.
The adapter selects whichever transform is present. The transform must belong to the target, or
only the specs would be built differently. But it uses only the transform provided by the target's
Vite; it does not inherit the target's `oxc` / `esbuild` settings (JSX runtime, importSource, or
include/exclude). JSX left by `.civet` always uses the automatic runtime. Vite's own plugins handle
existing `.tsx`, so those files follow the target's settings.

The adapter does not call `buildStart`. **Vite 5 calls it before `createServer()` returns**, and
Vite 6 and later start each environment's container when it is needed. Calling it again for safety
would make a plugin that acquires a resource acquire two of them.

Vite 6 added both parts of the per-environment graph **at the same time**: `environments` and
`createServerModuleRunner`. A Vite with only one is not a supported version, so the adapter
**rejects it immediately**. Falling back to the old path would silently use the compatibility container.

### Native mode strips the types

Civet **emits TypeScript**. JS mode rejects `using`: Node already supports it natively, so there is
nothing to translate, but there is no output path. A bundler also needs the types left in place.

The **native loader therefore strips types last**, using Node's built-in `stripTypeScriptTypes`.
The Vite adapter does not strip them because Vite's transform receives them together with JSX.

```
mode: "strip"       Preserves positions by replacing types with spaces. The Civet map remains valid
                    → Try this first. Most files stop here
mode: "transform"   Only for syntax with **no JavaScript spelling**, such as enum, namespace, and
                    parameter properties. It rewrites text, so compose one more map. Only files
                    that use this syntax pay the cost
```

**Native mode cannot load JSX**; it gets `ERR_INVALID_TYPESCRIPT_SYNTAX`. This is the same boundary
as with `js: true`. `.tsx` / JSX belongs to the adapter.

Increment `CACHE_SCHEMA` **when this stage is added or removed, or when its mode selection
changes**. The cache key does not contain compile options, so changes to how output is produced
must be distinguished by the schema.

### The runtime cannot cover threads or child processes started by the target

The runtime works **only in the thread that reads the spec**. If the target code starts
`worker_threads` or child processes, they run under plain Node and this runtime does not reach them.

```
register() from tsx/esm/api     Affects only the loader of the calling thread
Changing process.execArgv       Does not affect Workers (measured with piscina).
                                child_process.fork() defaults to process.execArgv, however, so it
                                can affect a child process—the behavior differs between threads
                                and child processes
node --import <loader>          Passed at startup, so Workers and fork inherit it—but a Worker
                                made with `execArgv: []` drops it, because that field is what
                                it reads
NODE_OPTIONS="--import …"       Inherited the same way, and `execArgv: []` does **not** drop it.
                                Only replacing the environment does
```

The last two were measured on Node 24.19 with a Worker made `execArgv: []`: the flag was gone,
the environment variable was not. **They are not interchangeable**, so a document that offers one
must not describe the other.

A port of piscina established the rest. If the target reads a `.ts` worker, `--module-adapter`
cannot reach it; starting under `NODE_OPTIONS="--import tsx"` can. That also covers what native
mode alone cannot load, so an adapter is often not needed at all—but it does not replace one. It
builds no module graph, and a target that needs Vite still needs the Vite adapter, with the
preload underneath it if the target's own workers read TypeScript.

This is **outside the responsibility of `resolveModule` / `importModule` / `close`**. An adapter
capability could declare a preload to attach when the spec thread starts, but it cannot be
generalized to a module-graph runtime, and a target can disable an `execArgv` one outright. **Do
not add it until another study finds a case that `NODE_OPTIONS` cannot handle.**

## Identity

Test cases register with a module. If the spec and runner get **different copies of
civetan-dance**, the cases register somewhere nobody reads. Immediately after creating the runtime
and before loading setup, the CLI resolves and imports `civetan-dance` from the spec's location
through `resolveModule` / `importModule`. It then compares
`describe[Symbol.for("civetan-dance.module-identity")]` with `===`. The identity is a symbol
property rather than a named export to avoid adding a public name and because an intercepted
module replaces function exports with proxies. A proxy is not the original function, but property
reads pass through to the original.

- Cannot resolve → the spec reads it by something other than its name. There is nothing to compare, so do nothing
- Resolves to a different copy → stop with `runtime-error`
- Import fails → stop with `runtime-error`

The runtime does not know what "civetan" is. It only resolves the supplied specifier; the core
decides what that specifier means.

## Reserved forms and limitations

- A `.civet` id with `?civetan-resolve=X` is not read as a file; the loader answers it. It is
  **invisible to the adapter**—an implementation detail of `host.resolveNative`, not part of the
  contract. We must be free to change the query name, the fact that it appears on a `.civet` URL,
  and the fact that the loader is already registered
- `vite.mjs` emits its own `?civetan-probe=` through its own plugin. The similar name is the only connection
- Specs whose paths contain a literal `?` are **not supported**
- When adding a runtime, run [`spec/runtime.spec.civet`](../../spec/runtime.spec.civet) against it
  too. The contract is that every runtime answers the same questions the same way

## Read tools from the application

The Vite adapter imports Vite **from the application, not from civetan's dependencies**.
[`package-entry.mjs`](package-entry.mjs) selects that entry, and
[`spec/package-entry.spec.civet`](../../spec/package-entry.spec.civet) defines its expected behaviour.

**A narrow lookup turns "installed" into "installed but unusable."** That failure is harder to
handle than "not installed" because the package is present. The lookup therefore **follows Node's rules**.

```
exports as a string / "." as a string / conditions without subpaths / nested conditions / arrays
Read conditions in **the order the package wrote them**, not in our preferred order—
  { default: "./x.mjs", node: "./y.mjs" } selects x.mjs, as Node does
null means "do not pass here." Stop within a condition; continue within an array
A target must start with "./" and name a file without ".." or "node_modules"
When exports exists, **it is the only answer**. Do not fall back to module or main if it yields none
Without exports, use module only when it points to an existing file, then use directory rules—
  old fields can name a **location**, not just a file (`main: "./lib"` selects `lib/index.js`)
```

The conditions are `node`, `import`, and `node-addons`—the conditions Node uses by default;
`--no-addons` disables the last—plus `default`, which always matches. The result is passed to
`import()`, so the lookup ignores bundler-only conditions such as `module`. They would select **a
build that Node would not read**.

**There is one difference from Node.** Node rejects an invalid target by throwing; this lookup
treats it as though that condition named nothing and continues. It returns one file to import, so
**it takes another valid path if one exists**. Like Node, it rejects targets outside the package.

**Finding the manifest is not a question for the manifest.**
`require.resolve("<name>/package.json")` passes through `exports`, so it fails for a package that
does not export its own manifest. It also resolves under `require` conditions, so an import-only
package cannot be traced from its entry either. In that case, walk `node_modules` and find it as a directory.

**Failures are split in two.** `'<name>' is not installed in <project>` is for the application to
fix. `'<name>' has no importable entry (<manifest>)` is a package problem and includes the
manifest that was read.

## Vite 5 only

`vite.mjs` uses `server.pluginContainer.resolveId`. It is the only Vite 5 public API that resolves
through **all application plugins without loading or evaluating**. `ssrLoadModule` also evaluates,
so it cannot distinguish "no such name" from "cannot read." `config.createResolver` uses Vite's
built-in resolution, not the plugin chain.

This is **an implementation detail of the Vite 5 adapter, not part of this contract**. Vite is
moving `server.pluginContainer` toward deprecation as it transitions to the Environment API. The
Vite 6 and later adapter replaces it with the Environment API instead of carrying it forward.
