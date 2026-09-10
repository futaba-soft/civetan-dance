#!/usr/bin/env node
// Produces everything the package ships. Nothing under src/ is published: what a consumer
// reads and what a consumer runs are the same generated JavaScript.
//
//   runtime  dist/**/*.js           the whole runtime. Civet sources compiled, .mjs copied
//                                   with their import targets rewritten, and the vendored
//                                   comparator with its types stripped.
//   types    dist/**/*.d.ts         declarations, beside the JavaScript they describe, so a
//                                   consumer's typecheck reads them instead of compiling Civet.
//                                   dist/globals.d.ts is generated here too, from the names
//                                   the built runtime actually exports.
//   check    neither                rebuilds runtime and declarations into a temporary
//                                   directory and compares every byte, so stale dist content
//                                   cannot pass for a fresh build.
//
// `node scripts/build.mjs runtime` does only the runtime (this is what the tests need).
// With no argument it does the runtime and the types.
//
// No source map is generated for any of it. The CLI turns Node's source map support on, so a
// framework map would move our own stack frames onto src/*.civet paths — where the runner's
// "is this our frame or the spec's" test no longer recognises them, and caller() would answer
// with civetan's own declaration. Civet also writes the build machine's absolute path into a
// map's `sources`, which has no business being in a published file.
import {
  lstatSync, readFileSync, writeFileSync, rmSync, mkdirSync, mkdtempSync, readdirSync,
} from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { fileURLToPath, pathToFileURL } from "node:url"
import { dirname, join, relative } from "node:path"
import { tmpdir } from "node:os"
import { browser_global_names } from "../bin/browser-global-surface.mjs"

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const DIST = join(ROOT, "dist")
const BUILD_STATE = join(ROOT, ".build")

// Discovered, not listed: a new module must not be able to fall out of the build.
const named = (dir, ending) =>
  readdirSync(join(ROOT, dir))
    .filter((f) => f.endsWith(ending))
    .map((f) => f.slice(0, -ending.length))
    .sort()
const CIVET = named("src", ".civet")
const PLAIN = named("src", ".mjs")
const ADAPTERS = named("src/adapters", ".mjs")

const step = (s) => console.log(`  \x1b[2m${s}\x1b[0m`)

// Run the dependency's own entry point rather than npx, which would be free to fetch a
// version different from the one this build was resolved against.
const own = (path) => fileURLToPath(new URL(`../node_modules/${path}`, import.meta.url))
const CIVET_CLI = own("@danielx/civet/dist/civet")
const TSC_CLI = own("typescript/bin/tsc")
const CIVET_PACKAGE = dirname(own("@danielx/civet/package.json"))
const TYPESCRIPT_PACKAGE = dirname(own("typescript/package.json"))
const run = (cli, args) =>
  execFileSync(process.execPath, [cli, ...args], { cwd: ROOT, stdio: ["ignore", "inherit", "inherit"] })

/** The vendored .ts, with types blanked out. "strip" keeps every line and column in place. */
const vendored = (to) => {
  writeFileSync(to, stripTypeScriptTypes(readFileSync(join(ROOT, "src/vendor/equals.ts"), "utf8"), { mode: "strip" }))
}

/**
 * The .mjs modules are already JavaScript, so they are copied rather than compiled. Only
 * their import targets move: inside dist every sibling is a .js, which is also how the
 * compiled Civet refers to them.
 */
const RETARGET = /(\bfrom\s*"|\bimport\s*\(\s*"|new URL\(")(\.[^"]*?)\.(?:mjs|civet)(")/g
const copied = (from, to) => {
  writeFileSync(to, readFileSync(from, "utf8").replace(RETARGET, "$1$2.js$3"))
}

/**
 * Whether what is in dist already stands for the complete build input. Asked before every
 * test run, so the answer has to be cheap, but timestamps are not evidence: a future-dated
 * stale dist used to suppress both rebuilding and the tests that read it. The cache therefore
 * binds sorted input bytes to the expected output paths and bytes.
 *
 * Asked of the two halves separately. `runtime` empties dist, so a stale runtime takes the
 * declarations with it and both are rebuilt; a current one leaves them, and the far more
 * expensive half is skipped.
 */
const js = (f) => !f.endsWith(".d.ts")
const dts = (f) => f.endsWith(".d.ts")
/** Everything each half is supposed to leave behind, so a gap cannot read as "nothing to do". */
const EXPECTED = {
  js: () => [...CIVET, ...PLAIN].map((m) => `${m}.js`)
    .concat(ADAPTERS.map((m) => `adapters/${m}.js`), "vendor/equals.js"),
  dts: () => CIVET.map((m) => `${m}.d.ts`)
    .concat("vendor/equals.d.ts", "globals.d.ts", "browser-globals.d.ts"),
}
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const framed = (hash, bytes) => {
  const value = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  const length = Buffer.alloc(8)
  length.writeBigUInt64BE(BigInt(value.length))
  hash.update(length)
  hash.update(value)
}
export const content_build_state = ({ root, inputs, out, outputs, salt }) => {
  const input = createHash("sha256")
  framed(input, salt)
  for (const file of [...new Set(inputs)].sort()) {
    const stat = lstatSync(file)
    if (!stat.isFile()) throw new Error(`build input is not a regular file: ${relative(root, file)}`)
    framed(input, relative(root, file))
    framed(input, "regular-file")
    framed(input, String(stat.mode & 0o7777))
    framed(input, readFileSync(file))
  }
  return {
    version: 2,
    inputs: input.digest("hex"),
    outputs: outputs.map((file) => ({
      path: relative(out, file),
      kind: lstatSync(file).isFile() ? "regular-file" : "non-regular",
      mode: lstatSync(file).mode & 0o7777,
      hash: sha256(readFileSync(file)),
    })).sort((a, b) => a.path.localeCompare(b.path)),
  }
}
export const build_input_files = () => [...new Set([
  ...walk(join(ROOT, "src")),
  join(ROOT, "civetconfig.json"),
  fileURLToPath(import.meta.url),
  join(ROOT, "package.json"),
  join(ROOT, "package-lock.json"),
  join(ROOT, "bin/browser-global-surface.mjs"),
  ...walk(CIVET_PACKAGE),
  ...walk(TYPESCRIPT_PACKAGE),
])].sort()
const state_file = (want) => join(BUILD_STATE, want === dts ? "types.json" : "runtime.json")
const build_state = (out, want, extra, built) => content_build_state({
  root: ROOT, inputs: [...build_input_files(), ...extra], out, outputs: built,
  salt: `node\0${process.version}`,
})
const current = (out, want, extra = []) => {
  let built
  try { built = walk(out).filter(want) } catch { return false }
  // Every file, not merely one of them: a dist missing a single module would otherwise
  // look finished, and the half that would have rebuilt it never runs.
  const there = new Set(built.map((f) => relative(out, f)))
  const wanted = EXPECTED[want === dts ? "dts" : "js"]()
  if (there.size !== wanted.length || wanted.some((f) => !there.has(f))) return false
  try {
    const recorded = JSON.parse(readFileSync(state_file(want), "utf8"))
    return JSON.stringify(recorded) === JSON.stringify(build_state(out, want, extra, built))
  } catch { return false }
}
const remember = (out, want, extra = []) => {
  if (out !== DIST) return
  const built = walk(out).filter(want)
  mkdirSync(BUILD_STATE, { recursive: true })
  writeFileSync(state_file(want), JSON.stringify(build_state(out, want, extra, built), null, 2) + "\n")
}

/** Everything that runs, in one directory tree that stands on its own. */
const runtime = (out = DIST) => {
  if (out === DIST && current(out, js)) return
  rmSync(out, { recursive: true, force: true })
  mkdirSync(join(out, "adapters"), { recursive: true })
  mkdirSync(join(out, "vendor"), { recursive: true })

  // One invocation for every Civet module: the compiler is slow to start and fast to repeat.
  // `-o <dir>/.js` sets the output directory and the extension in one argument.
  run(CIVET_CLI, [
    "--js",
    "--civet", "rewriteCivetImports=.js",
    "--civet", "rewriteTsImports=true",
    "-c", ...CIVET.map((m) => join(ROOT, `src/${m}.civet`)),
    "-o", join(out, ".js"),
  ])
  for (const m of PLAIN) copied(join(ROOT, `src/${m}.mjs`), join(out, `${m}.js`))
  for (const m of ADAPTERS) copied(join(ROOT, `src/adapters/${m}.mjs`), join(out, `adapters/${m}.js`))
  vendored(join(out, "vendor/equals.js"))

  // Asked of the output rather than trusted of the arguments: a map that reached a published
  // file would be found here, whichever flag or config let it through. The comment is matched
  // in the form a map actually takes — the loader carries the same words in a regexp literal,
  // where the slashes are escaped, because it strips this comment off the specs it compiles.
  for (const file of walk(out)) {
    const code = readFileSync(file, "utf8")
    if (code.includes("//# sourceMappingURL=")) throw new Error(`${relative(ROOT, file)}: a source map got in`)
    if (code.includes(ROOT)) throw new Error(`${relative(ROOT, file)}: the build machine's path got in`)
  }
  if (out === DIST) {
    remember(out, js)
    step(`dist/**/*.js (${CIVET.length + PLAIN.length + ADAPTERS.length + 1} modules)`)
  }
}

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])

/**
 * Declarations, emitted beside the JavaScript they describe. Civet has no --declaration of
 * its own, so we compile .civet to .ts first and let tsc emit from that. Both rewrites are
 * forced on: inside the generated .ts the imports must read .js, which is how they are
 * written in dist too.
 */
const types = async (out = DIST) => {
  // package.json too: globals.d.ts is derived from whatever it names as the public entry.
  if (out === DIST && current(out, dts, [join(ROOT, "package.json")])) return
  const work = mkdtempSync(join(tmpdir(), "civetan-types-"))
  try {
    mkdirSync(join(work, "vendor"), { recursive: true })
    for (const m of CIVET) {
      run(CIVET_CLI, [
        "--civet", "rewriteCivetImports=.js",
        "--civet", "rewriteTsImports=true",
        "-c", join(ROOT, `src/${m}.civet`),
        "-o", join(work, `${m}.ts`),
      ])
    }
    writeFileSync(join(work, "vendor/equals.ts"), readFileSync(join(ROOT, "src/vendor/equals.ts")))
    // Listed explicitly rather than by wildcard: tsc skips dot-directories when expanding one.
    writeFileSync(join(work, "tsconfig.json"), JSON.stringify({
      compilerOptions: {
        strict: true, skipLibCheck: true, target: "ES2023", module: "preserve",
        moduleResolution: "bundler",
        declaration: true, emitDeclarationOnly: true, outDir: out,
        // Named outright: the work happens outside the repository, where walking up from the
        // tsconfig would never reach the node_modules that holds them.
        types: ["node"], typeRoots: [join(ROOT, "node_modules/@types")], lib: ["ES2023"],
        // The declarations are emitted outside the repository, so optional peers — playwright,
        // which only the browser backend names — have to be pointed at from here.
        baseUrl: work, paths: { "*": [join(ROOT, "node_modules/*")] },
      },
      files: [...CIVET.map((m) => `./${m}.ts`), "./vendor/equals.ts"],
    }, null, 2))

    run(TSC_CLI, ["-p", join(work, "tsconfig.json")])
    await globals(out)
    if (out === DIST) {
      remember(out, dts, [join(ROOT, "package.json")])
      step("dist/**/*.d.ts")
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/**
 * What `"civetan": { "globals": true }` puts on globalThis, said in TypeScript. Not a list
 * kept by hand: the names are read back out of what was just built, so the declarations and
 * the assignment cannot name different things. Only value exports become globals — a type
 * has nothing to assign — which is why this asks the built JavaScript rather than the .d.ts.
 */
const globals = async (out) => {
  // Whatever the package says its entries are, so that narrowing a public surface narrows
  // this with it rather than leaving a global nobody can import.
  const { exports: e } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
  // One declaration file per entry point. The browser words live behind their own import for
  // a reason — `text`, `click` and `select` are names a project may already have — and a
  // single merged file would hand them to everyone who asked only for the core.
  const written = [
    { entry: e["."].default, file: "globals.d.ts", types: "civetan-dance/globals",
      names: (api) => Object.keys(api).sort() },
    { entry: e["./browser"]?.default, file: "browser-globals.d.ts",
      types: "civetan-dance/browser/globals", names: browser_global_names },
  ]
  for (const { entry, file, types, names: names_from } of written) {
    if (!entry) continue
    const from = entry.replace(/^\.\/dist\//, "")
    const api = await import(pathToFileURL(join(out, from)).href)
    const names = names_from(api)
    writeFileSync(join(out, file),
      `// Generated by scripts/build.mjs. Add "types": ["${types}"] to a tsconfig\n`
      + "// to write specs without importing any of these.\n"
      + `import type * as api from "./${from}"\n\n`
      + "declare global {\n"
      + names.map((n) => `  const ${n}: typeof api.${n}\n`).join("")
      + "}\n\nexport {}\n")
  }
}

export const build_tree_drift = (fresh_root, shipped_root) => {
  const listed = (dir) => walk(dir).map((file) => {
    const stat = lstatSync(file)
    return {
      path: relative(dir, file),
      kind: stat.isFile() ? "regular-file" : stat.isSymbolicLink() ? "symlink" : "non-regular",
      mode: stat.mode & 0o7777,
    }
  }).sort((a, b) => a.path.localeCompare(b.path))
  const [fresh_entries, shipped_entries] = [listed(fresh_root), listed(shipped_root)]
  const fresh = fresh_entries.map(({ path }) => path)
  const shipped = shipped_entries.map(({ path }) => path)
  if (fresh.join("\n") !== shipped.join("\n")) {
    return `dist holds a different set of files from those produced by this source:\n` +
      `  only in dist:   ${shipped.filter((f) => !fresh.includes(f)).join(", ") || "-"}\n` +
      `  only in a build: ${fresh.filter((f) => !shipped.includes(f)).join(", ") || "-"}`
  }
  const metadata = fresh_entries.filter((entry, index) =>
    entry.kind !== shipped_entries[index].kind || entry.mode !== shipped_entries[index].mode)
    .map(({ path }) => path)
  if (metadata.length) return `dist metadata is stale: ${metadata.join(", ")}`
  const non_regular = fresh_entries.filter((entry) => entry.kind !== "regular-file")
    .map(({ path }) => path)
  if (non_regular.length) return `a build produced non-regular files: ${non_regular.join(", ")}`
  const differing = fresh.filter((f) =>
    !readFileSync(join(fresh_root, f)).equals(readFileSync(join(shipped_root, f))))
  return differing.length ? `dist is stale: ${differing.join(", ")}` : undefined
}

/** Whether dist is what this source would produce. A stale dist is a wrong test result. */
export const check = async () => {
  const work = mkdtempSync(join(tmpdir(), "civetan-check-"))
  try {
    runtime(work)
    await types(work)
    const drift = build_tree_drift(work, DIST)
    if (drift) {
      const error = new Error(`[S2-F2-DECL-WIRING] ${drift}`)
      error.code = "DECLARATION_TREE_DRIFT"
      error.assertion_id = "stale-declaration-is-rejected"
      throw error
    }
    step(`dist matches src (${walk(work).length} files)`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (pathToFileURL(process.argv[1]).href === import.meta.url) {
  const only = process.argv[2]
  if (only === "check") await check()
  else {
    runtime()
    if (only !== "runtime") await types()
  }
}
