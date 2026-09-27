# Execution modes

civetan-dance can load application code through Node.js or through the
application's Vite module graph.

## Capability comparison

| Capability | Native mode | Vite adapter mode |
|---|---|---|
| `.civet` specs | Compiled by Civet, then loaded by Node.js | Compiled by Civet, then loaded through Vite |
| TypeScript under test | Node.js type stripping | Application's Vite, transformer, and plugins |
| `.tsx` | Not supported | Supported |
| JSX in specs | Not supported | React automatic runtime |
| Aliases and `paths` | Not resolved | Application's Vite config and plugins |
| `import.meta.env` | Native Node.js behaviour | Application's Vite mode and config |
| `type` on type-only imports | Required | Not required for modules transformed by Vite |
| Erasable TypeScript syntax | Required | Not required for modules transformed by Vite |
| Additional requirement | None | Vite 5 or newer in the application |
| Default concurrency | CPU count or spec count, whichever is smaller | 1 |

## Native mode

Native mode is the default:

```sh
npx civetan spec
```

Node.js loads the code under test, so TypeScript must be erasable and type-only
imports must use `import type`. Native mode does not provide `.tsx`, tsconfig
paths, bundler aliases, CSS or asset imports, or Vite plugins.

Compiled specs are cached in `node_modules/.cache/civetan`, keyed by source,
Civet version, and compiler settings. Cache this directory in CI to avoid
recompiling unchanged specs.

## Vite adapter mode

Use the application's Vite graph when tests need its transformations or plugins:

```sh
npx civetan --module-adapter vite --project <root> spec
```

Dependencies listed under `ssr.external`, including civetan-dance itself, bypass
Vite and remain subject to native-mode Node.js restrictions.

## Using an existing Node loader

Start civetan-dance under a loader the project already uses to extend native
mode without creating a Vite graph:

```sh
NODE_OPTIONS="--import tsx" npx civetan spec
```

tsx 4.23.13 was tested with `enum`, `.tsx` application files, and tsconfig
`paths`. Support depends on the loader's version and configuration.

An external loader still does not provide `import.meta.env`, CSS and asset
imports, or Vite plugins. It also cannot transform JSX emitted from a `.civet`
spec because civetan-dance compiles that source first.

The loader starts in every worker. Suites with many short files may be faster
under `-j 1`.

## Browser mode

In both serial runs and workers, browser registrations belong to the spec being imported.
A spec with local registrations uses that collection; a spec without them inherits the
setup/CLI collection. Serial execution imports all files before running cases, but a later
file's registration does not replace an earlier file's browser configuration.
With `--browser-project`, workers first collect all target files' project sets before starting
cases, so an unknown project is rejected consistently. The imported workers remain alive
through this discovery phase; at most `-j` workers execute cases concurrently.

Browser specs need the optional `playwright` peer dependency and its browsers:

```sh
npm i -D playwright
npx playwright install chromium
npx civetan spec --browser chromium
```

A browser is reused within each run for the same driver and configuration. Every browser
attempt gets a fresh context and page, so
nothing one attempt does is visible to the next. See [Browser testing](browser-testing.md).
