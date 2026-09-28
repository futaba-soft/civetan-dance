#!/usr/bin/env node
import { createRequire, register, registerHooks } from "node:module"
import { MessageChannel } from "node:worker_threads"
import { readdir, stat, readFile, writeFile, realpath, rm, access } from "node:fs/promises"
import { watch, openSync, writeSync, closeSync, statSync, readlinkSync, realpathSync, existsSync,
  readFileSync, constants } from "node:fs"
import { availableParallelism } from "node:os"
import { pathToFileURL, fileURLToPath } from "node:url"
import { spawn, fork } from "node:child_process"
import { resolve as resolvePath, join, relative, dirname, basename } from "node:path"
import { StringDecoder } from "node:string_decoder"
import { applyEdits, modify, parse } from "jsonc-parser"
import { browser_global_values } from "./browser-global-surface.mjs"

// What is under test is .ts, handed to Node as it is. A Node that cannot read .ts cannot run
// anything, so this has to be the first thing that happens — before the build output is even
// resolved. A static import of dist/ would be resolved before any of this file ran, so an
// unbuilt checkout on an old Node reported a missing module instead of the reason it is missing.
if (!process.features?.typescript) {
  process.stderr.write(
    `this version of Node cannot read .ts files, which is how civetan loads the code you are testing\n`
    + `  running node ${process.versions.node}; civetan needs ^22.18.0 || >=24.0.0 <27.0.0\n`
    + `  (a node option can also turn it off: --no-experimental-strip-types / --no-strip-types)\n`)
  process.exit(2)
}

const { install_module_warning } = await import("../dist/warnings.js")
const { memo_path, memo_evidence, is_memo_evidence, next_memo, save_memo } = await import("../dist/memo.js")
const { RESOLVE: RESERVED_RESOLVE, ORIGINAL: RESERVED_ORIGINAL } = await import("../dist/reserved.js")

// Stack traces must point to the original .civet source.
process.setSourceMapsEnabled(true)

// Off-thread hooks receive the interception plan through this channel.
const { port1: plan_port, port2: hooks_port } = new MessageChannel()
plan_port.unref()
/** Use fast in-thread hooks unless a code-based Civet config requires asynchronous loading. */
let deliver_plan
const register_loader = async (where = []) => {
  const { find_config_sync } = await import("../dist/civet.js")
  const dirs = where.map((t) => {
    const at = resolvePath(t)
    try { return statSync(at).isDirectory() ? at : dirname(at) } catch { return dirname(at) }
  })
  // A lower code-based config is rejected later by the in-thread hook with a specific error.
  const has_code_config = [process.cwd(), ...dirs].some((d) => {
    const at = find_config_sync(d)
    return !!at && !at.endsWith(".json")
  })
  if (has_code_config) {
    register(new URL("../dist/loader.js", import.meta.url),
      { parentURL: import.meta.url, data: { port: hooks_port }, transferList: [hooks_port] })
    deliver_plan = (message) => plan_port.postMessage(message)
    return
  }
  const loader = await import("../dist/loader.js")
  registerHooks(loader.hooks)
  // Same thread, same module: handed over rather than posted, and nothing to wait for.
  deliver_plan = (message) => message.kind === "list"
    ? loader.set_interceptions(message.urls)
    : loader.set_interception_names(message.names)
}

const IS_SPEC = /\.spec\.civet$/
// Decided once, before any spec loads. spec/support.civet sets CIVETAN_MEMO_DIR for the runs it
// starts, and a `-j 1` run loads that spec in this very process: read lazily, the parent's own
// memo would follow it into a temporary directory. Empty counts as unset. Left in the
// environment, so the workers and runs this one starts keep their memos there too.
const MEMO = memo_path(process.cwd(),
  process.env.CIVETAN_MEMO_DIR ? resolvePath(process.env.CIVETAN_MEMO_DIR) : undefined)
/** Read only when the memo is, so a run that never touches it never opens package.json. */
let own_version
const civetan_version = () => (own_version ??=
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version)
const SELF = process.argv[1]
install_module_warning()

// Complete partial non-blocking writes without splitting multibyte output.
const IDLE = new Int32Array(new SharedArrayBuffer(4))
const write_all = (fd, text) => {
  const bytes = Buffer.from(text)
  for (let at = 0; at < bytes.length;) {
    let wrote
    try {
      wrote = writeSync(fd, bytes, at, bytes.length - at)
    } catch (e) {
      if (e?.code === "EINTR") continue
      // Back off when the reader is behind instead of spinning.
      if (e?.code === "EAGAIN") { Atomics.wait(IDLE, 0, 0, 1); continue }
      throw e
    }
    if (wrote === 0) throw new Error(`write to fd ${fd} made no progress`)
    at += wrote
  }
}

/**
 * Stops writing after a downstream reader such as `head` closes the pipe.
 */
const to_terminal = (fd) => {
  let gone = false
  const put = (s) => {
    if (gone) return
    try { write_all(fd, s) } catch (e) { if (e?.code === "EPIPE") gone = true; else throw e }
  }
  return { line: (s) => put(s + "\n"), write: put }
}
const err = to_terminal(2)

// 2 means the run never got going: bad usage, an unreadable spec, a worker that died.
const bad = (message) => { err.line(message); process.exit(2) }

// Node reports what it could not do; these say what a TypeScript author most likely did.
// The original error is always kept above the hint.
const HINTS = [
  [/does not provide an export named '(.+?)'/,
    (m) => `'${m[1]}' may be a type. Node strips types but cannot distinguish a type import from a\n`
      + `  value one. Move it to a separate type-only statement: import type { ${m[1]} } from …\n`
      + `  tsc --noEmit with "verbatimModuleSyntax": true lists every one of them`],
  [/ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/,
    () => `Node only strips types, so syntax that must be converted to JavaScript needs a build step:\n`
      + `  enum, a namespace holding values, parameter properties, import = / export =.\n`
      + `  tsc --noEmit with "erasableSyntaxOnly": true lists every one of them.\n`
      + `  A project that already loads TypeScript another way can lend it: start civetan under\n`
      + `  that loader — NODE_OPTIONS="--import tsx", for one — or use a module adapter`],
  // JSX emitted from a .civet spec reaches Node before an external TypeScript loader.
  [/ERR_INVALID_TYPESCRIPT_SYNTAX/,
    () => `JSX needs a build step, which Node does not provide. A .civet file containing JSX must use\n`
      + `  a module adapter that compiles it — --module-adapter vite, or one of your own.\n`
      + `  Preloading a TypeScript loader does not reach this one: civetan compiles .civet itself,\n`
      + `  and this is that compiling, before anything registered after it is asked`],
  [/ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING/,
    () => `Node refuses to strip types under node_modules. A dependency that ships .ts files cannot be\n`
      + `  loaded this way; it must publish JavaScript`],
  [/Unknown file extension "\.tsx"/,
    () => `Node's type stripping cannot load .tsx files. JSX needs a build step: a module adapter,\n`
      + `  or the loader the project already uses (NODE_OPTIONS="--import tsx", for one)`],
  // Node uses separate errors for missing relative modules and missing bare specifiers.
  [/Cannot find module '/,
    () => `civetan already tried ./x.civet, ./x.ts, ./x/index.civet, ./x/index.ts and\n`
      + `  ./x.js → ./x.ts. None of them exist. tsconfig paths and bundler aliases are not\n`
      + `  resolved, and neither is ./x → ./x.js`],
  [/Cannot find package '/,
    () => `Node read this as a bare specifier: the name of a package.\n`
      + `  If it is one, check that it is installed and that the subpath is listed in its "exports".\n`
      + `  If it is a tsconfig or bundler alias, native mode does not resolve those. A module\n`
      + `  adapter does, and so does the loader the project already uses`],
]

// Civet 0.11.16's signature for a `#` comment parsed without coffeeComment.
const DIALECT_ERROR = /Cannot read properties of undefined \(reading ['"]length['"]\)/
// "at name (path:line:col)" and "at path:line:col", with or without a file URL
const FRAME = /^\s*at (?:.*?\()?((?:file:\/\/)?\/.*?\.civet):\d+:\d+\)?\s*$/
const blamed = (message) => {
  // Use the first existing .civet file in the stack.
  for (const line of message.split("\n")) {
    const found = FRAME.exec(line)?.[1]
    if (!found) continue
    const at = found.startsWith("file://") ? fileURLToPath(found) : found
    if (existsSync(at)) return at
  }
  return ""
}
const dialect_hint = async (message) => {
  if (!DIALECT_ERROR.test(message)) return ""
  const at = blamed(message)
  if (!at) return ""
  try {
    // "#" and a space: the other thing "#" can begin is a private field, which has none
    if (!/^[ \t]*#[ \t]/m.test(await readFile(at, "utf8"))) return ""
    // Nothing here runs on import, so asking costs no more than the answer.
    const { options_for } = await import("../dist/civet.js")
    const { parseOptions, config } = await options_for(at, "project")
    if ("coffeeComment" in parseOptions) return ""
    const here = (f) => relative(process.cwd(), f)
    return `a line in ${here(at)} starts with "# ", and ${
      config ? here(config) : "no civetconfig.json"} does\n`
      + `  not set coffeeComment, so Civet compiled that line as an expression rather than a\n`
      + `  comment. Add "parseOptions": { "coffeeComment": true } to the config for this file`
  } catch { return "" }
}

// Put the actionable hint before stack frames and omit loader internals.
const OURS = new URL("../dist/", import.meta.url).href
const said = (message) => {
  const lines = String(message).split("\n")
  const first = lines.findIndex((l) => /^\s+at /.test(l))
  if (first < 0) return { head: message, frames: [] }
  return {
    head: lines.slice(0, first).join("\n"),
    frames: lines.slice(first).filter((l) => !l.includes(OURS)),
  }
}

const explain = async (message) => {
  const found = HINTS.map(([pattern, hint]) => {
    const m = pattern.exec(message)
    return m ? hint(m) : undefined
  }).find(Boolean) ?? await dialect_hint(message)
  if (!found) return message
  const { head, frames } = said(message)
  return [head, `\n  ${found}`, ...(frames.length ? ["", ...frames] : [])].join("\n")
}

const NO_CASES = "this file registered no test cases.\n"
  + "  the runtime's own 'civetan-dance' matched the runner's, so this is most likely a\n"
  + "  describe with nothing under it, or cases living in a module another spec already\n"
  + "  imported. A spec can still reach a second copy through an alias, a deep import or\n"
  + "  a duplicate install, and those are invisible until here"

// A bundled adapter name or a path to an application-defined adapter.
const API_VERSION = 1

// Reject incompatible adapters before passing them this API's arguments.
const conforms = (made, who) => {
  const said = made.apiVersion
  if (said === API_VERSION) return
  if (said === undefined) {
    bad(`${who} does not say which module adapter API it was written for.\n`
      + `  Add: export const apiVersion = ${API_VERSION}`)
  }
  bad(`${who} was written for module adapter API ${said}, but this civetan supports ${API_VERSION}`)
}

// Validate the runtime before a missing method can look like a spec failure.
const keeps_contract = (runtime, who) => {
  if (!runtime || typeof runtime !== "object") {
    bad(`${who} returned ${runtime === undefined ? "nothing" : String(runtime)}`
      + " instead of a module runtime")
  }
  for (const name of ["resolveModule", "importModule", "close"]) {
    if (typeof runtime[name] !== "function") {
      // A URL rather than a path in this package: the contract is not one of the files
      // that ship, and a consumer cannot open what they did not install.
      bad(`the module runtime from ${who} has no ${name}(). See`
        + " https://github.com/synpuls/civetan-dance/blob/main/docs/module-runtime.md")
    }
  }
  return runtime
}

const create_module_plugin = async () => {
  const { host } = await import("../dist/adapters/host.js")
  const context = { apiVersion: API_VERSION, project, host }
  if (!module_adapter) {
    const made = await import("../dist/adapters/native.js")
    return made.create_native_adapter(context)
  }
  if (module_adapter === "vite") {
    const made = await import("../dist/adapters/vite.js")
    return made.create_vite_adapter(context)
  }
  const at = pathToFileURL(resolvePath(module_adapter)).href
  let made
  try {
    made = await import(at)
  } catch (e) {
    bad(`cannot load the module adapter ${module_adapter}: ${e.message}`)
  }
  conforms(made, module_adapter)
  // API version 1 defines the default export as the adapter factory.
  const make = made.default
  if (typeof make !== "function") {
    bad(`${module_adapter} must have a default export that is a function accepting`
      + " { apiVersion, project, host }")
  }
  return keeps_contract(await make(context), module_adapter)
}

// Detect duplicate civetan instances before cases register into the wrong copy.
const WHO = "civetan-dance"
// Symbol.for provides a shared key without adding a public export.
const MODULE_IDENTITY = Symbol.for("civetan-dance.module-identity")
const same_civetan = async (plugin, from) => {
  const ours = (await import("../dist/index.js")).describe[MODULE_IDENTITY]
  // A path or private alias may be unresolvable by package name; zero-case detection covers it.
  if (await plugin.resolveModule(WHO, from) === null) return
  let theirs
  try {
    theirs = (await plugin.importModule(WHO, from))?.describe?.[MODULE_IDENTITY]
  } catch (e) {
    throw new Error(`the module runtime could not load '${WHO}': ${e.message}`)
  }
  if (theirs === ours) return
  throw new Error(
    `the module runtime loaded a different copy of '${WHO}' from the one held by the runner.\n`
    + "  Cases registered through that copy would be invisible to this run.\n"
    + "  Keep 'civetan-dance' out of whatever the adapter transforms, remove duplicate\n"
    + "  installs of it, and point any alias at the one the runner was started from."
    + (module_adapter === "vite" ? "\n  For Vite that is ssr.external." : ""))
}

const close_resources = async (disposers, plugin, primary) => {
  const errors = []
  for (const dispose of [...disposers].reverse()) {
    try { await dispose() } catch (error) { errors.push(error) }
  }
  try { await plugin?.close() } catch (error) { errors.push(error) }
  if (primary && errors.length) {
    throw new AggregateError([primary, ...errors], "module setup and cleanup failed")
  }
  if (primary) throw primary
  if (errors.length === 1) throw errors[0]
  if (errors.length) throw new AggregateError(errors, "module cleanup failed")
}

/** Resolves every interception before setup can import its target. */
const scan_interceptions = async (files) => {
  const { intercepted } = await import("../dist/source.js")
  const { plan_interceptions } = await import("../dist/intercept.js")
  const entries = []
  const failures = []
  const targeted = new Set()
  for (const file of files) {
    let asked
    try {
      asked = intercepted(await readFile(file, "utf8"))
    } catch (e) {
      failures.push({ path: relative(process.cwd(), file), message: String(e?.message ?? e) })
      continue
    }
    for (const { specifier, line } of asked) {
      // An interception must never silently fall through to the real module.
      try {
        // Resolve natively before the module runtime exists; export names come later.
        const asked_at = `${pathToFileURL(file).href}?${RESERVED_RESOLVE}=`
          + encodeURIComponent(specifier)
        const { at } = await import(asked_at)
        if (at === null) throw new Error(`cannot find module '${specifier}'`)
        // Wrappers require a file URL for the separately-addressable original.
        if (!at.startsWith("file:")) {
          throw new Error(`'${specifier}' resolves to ${at.split(":")[0]}:, not a file.`
            + " Only a module that resolves to a file can be built differently: what stands"
            + " in has to be put in front of the original, and a builtin or a data: URL has"
            + " no original to name")
        }
        entries.push({ spec: file, specifier, url: at })
        targeted.add(at)
      } catch (e) {
        failures.push({ path: relative(process.cwd(), file), message:
          `intercept_module "${specifier}" (line ${line}) could not be prepared: `
          + `${e?.message ?? e}\n` })
      }
    }
  }
  plan_interceptions(entries)
  deliver_plan({ kind: "list", urls: [...targeted] })
  return { targeted: [...targeted], failures: failures.map((f) => f.path), messages: failures }
}

/** Imports interception targets once the selected runtime can read them. */
const name_interceptions = async (targeted) => {
  const names = []
  for (const url of targeted) {
    names.push({ url, names: Object.keys(await import(`${url}?${RESERVED_ORIGINAL}`)) })
  }
  deliver_plan({ kind: "names", names })
}

const create_runtime = async (from, targeted = []) => {
  let plugin
  let closed = false
  const disposers = []
  try {
    plugin = await create_module_plugin()
    await same_civetan(plugin, from)
    // Before setup, which is the first thing that imports anything of the project's — and a
    // module already imported is one no spec can intercept.
    await name_interceptions(targeted)
    for (const setup of setups) {
      const loaded = await plugin.importModule(setup)
      if (loaded.default === undefined) continue
      if (typeof loaded.default !== "function") {
        throw new Error(`setup module ${setup} must export a function as its default`)
      }
      const dispose = await loaded.default()
      if (dispose !== undefined && typeof dispose !== "function") {
        throw new Error(`setup function in ${setup} must return a disposer function or undefined`)
      }
      if (dispose) disposers.push(dispose)
    }
    return {
      importModule: (specifier, from) => plugin.importModule(specifier, from),
      close: async () => {
        if (closed) return
        closed = true
        await close_resources(disposers, plugin)
      },
    }
  } catch (error) {
    await close_resources(disposers, plugin, error)
  }
}


/** As much of the text as fits in `room` bytes, never splitting a character */
const cut_to = (text, room) => {
  const b = Buffer.from(text)
  if (b.length <= room) return text
  return new StringDecoder("utf8").write(b.subarray(0, room))
}

const argv = process.argv.slice(2)

/**
 * What the CLI takes. docs/cli.md carries the same block, and a spec keeps the two identical
 * — the text lives here because the CLI has to be able to print it with nothing installed
 * beside it, and one of the two has to be the original.
 */
const USAGE = `civetan [paths...] [-g <regex>] [-f] [-w] [-t <milliseconds>] [--retries <count>] [-j <count>]

  -g, --grep <regex>          Run cases whose full names match the pattern
  -f, --failed               Run only unresolved failures: cases that failed and have not
                              passed since (remembered under node_modules/.cache;
                              combines with -g)
  -w, --watch                Rerun when files change
  -u, --update               Update snapshots
      --new-snapshots <mode> Whether a case with no recorded snapshot may record one and
                              pass: allow or fail (default: fail when CI is set in the
                              environment, allow otherwise; -u always records)
  -t, --timeout <ms>         Timeout per case (default: 5000; 0 disables it)
      --retries <count>      Retry a failed case this many times (default: 0;
                              timed-out cases are never retried)
  -j, --jobs <count>         Concurrency (default: CPU or spec count, whichever is smaller;
                              1 when using a module adapter). A worker per file costs
                              about 75ms to start, so -j 1 — which runs everything in
                              this process — wins when the files are many and small
  -r, --reporter <name>      Output format: documentation, dot, or json
  -d, --detail <level>       Output detail: all or failures
  -o, --output <file>        Write output to a file; use - for stdout
      --color <mode>         Color mode: auto, always, or never
      --slow <ms>            Show durations above this threshold (default: 100)
      --file-timeout <ms>    Give up on a file this long after its last result
                               (default: 60000; 0 disables it)
      --module-adapter vite  Load specs through the application Vite graph, or give the
                              path to a module runtime of your own
      --project <path>       Application root for the adapter (default: current directory)
      --setup <path>         Load a setup module before specs (repeatable)
      --web-server <json>    Start one parent-owned web server and wait for its URL
      --browser <name>       Run browser specs in chromium, firefox, or webkit. Needs the
                              playwright package and its browsers
      --browser-project <n>  Run only this registered browser project
      --headed               Show the browser rather than running it headless
      --init                 Add the required Civet settings without replacing existing ones
      --globals              With --init, enable globals and add their TypeScript types
      --browser-globals      With --init, add the browser globals and their types
  -h, --help                 Print this and stop
  -v, --version              Print the versions that decide how specs compile, and stop
      --                     Treat all remaining arguments as paths`

// Answered before anything else is read: these two must work in a directory with no
// config, no specs, and nothing to load. `--` still means what it means, so a path called
// --help is a path.
{
  const before = argv.indexOf("--")
  const asked = argv.slice(0, before < 0 ? argv.length : before)
  if (asked.includes("--help") || asked.includes("-h")) {
    console.log(USAGE)
    process.exit(0)
  }
  if (asked.includes("--version") || asked.includes("-v")) {
    // Civet's version is here because it decides how a spec compiles: two civetans on the
    // same spec with different Civet versions are two different programs.
    const own = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    const { CIVET_VERSION } = await import("../dist/civet.js")
    console.log(`${own.name} ${own.version} (civet ${CIVET_VERSION}, node ${process.version})`)
    process.exit(0)
  }
}

const targets = []
/** How every spec file is named in events, in the memo, and to a worker */
const label = (f) => relative(process.cwd(), f)
/** A list of cases, each naming its spec file, describe path, and optional runner project. */
function every_case(v) {
  return Array.isArray(v) && v.every((c) =>
    c && typeof c === "object" && typeof c.file === "string"
    && Array.isArray(c.path) && c.path.every((n) => typeof n === "string")
    && (c.project === undefined || typeof c.project === "string"))
}
let grep, only, timeout, retries = 0, jobs, reporter, output, color = "auto", detail = "all"
let jobs_given = false
let file_timeout = 60_000, slow = 100, file_timeout_given = false
let failed_only = false, watching = false, update = false
// Frozen at 0.1.0 on purpose: turning a passing run into a failing one later would be a
// change of behaviour, not an addition. Jest and Vitest draw the same line here.
let new_snapshots = process.env.CI ? "fail" : "allow"
let module_adapter, project = process.cwd(), project_given = false
let browser_name, browser_project, headed = false, browser_given = false
let web_server
const setups = []
let init = false, init_globals = false, init_browser_globals = false
const REPORTERS = ["documentation", "dot", "json"]
for (let i = 0; i < argv.length; i++) {
  const raw = argv[i]
  if (raw === "--") { targets.push(...argv.slice(i + 1)); break }
  // --name=value is accepted wherever --name value is
  // -o=x as well as --output=x. Anything longer before the = is a path, not an option.
  const eq = raw.startsWith("-") && (raw.startsWith("--") || raw[2] === "=")
    ? raw.indexOf("=") : -1
  const a = eq > 0 ? raw.slice(0, eq) : raw
  const attached = eq > 0 ? raw.slice(eq + 1) : undefined

  const value = () => {
    if (attached !== undefined) return attached
    const v = argv[i + 1]
    // An option where a value belongs is nearly always a forgotten argument
    if (v === undefined || (v.length > 1 && v.startsWith("-"))) {
      bad(`${a} needs a value${v === undefined ? "" : ` (got ${v})`}`)
    }
    return argv[++i]
  }
  /** Reject attached values on flag options. */
  const alone = () => {
    if (attached !== undefined) bad(`${a} takes no value (got ${a}=${attached})`)
    return true
  }
  const one_of = (allowed) => {
    const v = value()
    if (!allowed.includes(v)) bad(`${a} must be one of: ${allowed.join(" | ")} (got ${v})`)
    return v
  }
  const count = (least) => {
    const given = value()          // reading it twice would advance past the next argument
    const v = Number(given)
    // "" would otherwise read as 0, and 1.5 lanes means nothing
    if (given.trim() === "" || !Number.isSafeInteger(v) || v < least) {
      bad(`${a} must be a whole number >= ${least} (got ${given})`)
    }
    return v
  }

  if (a === "-g" || a === "--grep") {
    const v = value()
    try { grep = new RegExp(v) } catch (e) { bad(`${a} is not a valid regular expression: ${v}`) }
  }
  else if (a === "-f" || a === "--failed") failed_only = alone()
  // Internal, parent to worker: the cases -f asked for, narrowed to this worker's file.
  // A list the parent wrote, so a malformed one is a bug here rather than a stale memo.
  else if (a === "--only") {
    try { only = JSON.parse(value()) } catch { bad(`${a} is not JSON`) }
    if (!every_case(only)) bad(`${a} is not a list of { file, path }`)
  }
  else if (a === "-w" || a === "--watch") watching = alone()
  else if (a === "-t" || a === "--timeout") timeout = count(0)
  else if (a === "--retries") retries = count(0)
  else if (a === "-j" || a === "--jobs") { jobs = count(1); jobs_given = true }
  else if (a === "-u" || a === "--update") update = alone()
  else if (a === "--new-snapshots") {
    new_snapshots = value()
    if (new_snapshots !== "allow" && new_snapshots !== "fail") {
      bad(`${a} takes allow or fail: ${new_snapshots}`)
    }
  }
  else if (a === "-r" || a === "--reporter") reporter = one_of(REPORTERS)
  else if (a === "-d" || a === "--detail") detail = one_of(["all", "failures"])
  else if (a === "-o" || a === "--output") {
    output = value()
    if (output === "") bad(`${a} needs a path (use - for stdout)`)
  }
  else if (a === "--file-timeout") { file_timeout = count(0); file_timeout_given = true }
  else if (a === "--slow") slow = count(0)
  // "vite", or a path to a module of the application's own
  else if (a === "--module-adapter") module_adapter = value()
  else if (a === "--project") { project = resolvePath(value()); project_given = true }
  else if (a === "--setup") setups.push(resolvePath(value()))
  else if (a === "--web-server") {
    const raw_server = value()
    try { web_server = JSON.parse(raw_server) } catch { bad(`${a} must be a JSON object`) }
    if (!web_server || typeof web_server !== "object" || Array.isArray(web_server)
        || typeof web_server.command !== "string" || !web_server.command.trim()
        || typeof web_server.url !== "string" || !web_server.url.trim()) {
      bad(`${a} needs non-empty string command and url fields`)
    }
    const keys = new Set(["command", "url", "timeout", "reuse_existing"])
    if (!Object.keys(web_server).every((key) => keys.has(key))) {
      bad(`${a} accepts only command, url, timeout and reuse_existing`)
    }
    if (web_server.timeout !== undefined
        && (!Number.isSafeInteger(web_server.timeout) || web_server.timeout < 0)) {
      bad(`${a} timeout must be a whole number >= 0`)
    }
    if (web_server.reuse_existing !== undefined
        && typeof web_server.reuse_existing !== "boolean") {
      bad(`${a} reuse_existing must be true or false`)
    }
  }
  else if (a === "--browser") { browser_name = one_of(["chromium", "firefox", "webkit"]); browser_given = true }
  else if (a === "--browser-project") { browser_project = value(); browser_given = true }
  else if (a === "--headed") { headed = alone(); browser_given = true }
  else if (a === "--color") color = one_of(["auto", "always", "never"])
  else if (a === "--init") init = alone()
  else if (a === "--globals") init_globals = alone()
  else if (a === "--browser-globals") init_browser_globals = alone()
  else if (raw.startsWith("-")) bad(`unknown option: ${raw}`)
  else targets.push(raw)
}
if (init_globals && !init) bad("--globals can only be used with --init")
if (init_browser_globals && !init) bad("--browser-globals can only be used with --init")
// A browser case is not slow by mistake. The file timeout covers loading, every case in the
// file, and every browser it starts, so the 60s that suits a unit suite kills a working
// browser file instead of catching a stuck one.
if (project_given && !module_adapter) bad("--project needs --module-adapter")
// Adapter mode defaults to one shared graph; README.md records the benchmark behind it.
const startup_notes = []
if (module_adapter && module_adapter !== "vite") project_given = true
if (module_adapter && !jobs_given) {
  jobs = 1
  startup_notes.push("the module adapter runs serially by default: each worker would build"
    + " its own module graph, and the memory adds up. --file-timeout and per-file process"
    + " isolation are disabled — pass -j 2 or more to enable them")
} else if (file_timeout_given && jobs === 1) {
  // File timeout requires an isolated process to kill.
  startup_notes.push("--file-timeout needs a worker per file, so it does nothing at -j 1")
}

/** Stream completed files to terminals; keep redirected output deterministic. */
const streaming = reporter !== "json" && !output && !!process.stdout.isTTY

// A worker's stdout is a pipe, never the parent's terminal, so only the parent can tell
// whether escapes are worth emitting. Machine output and files never get them.
const colored = reporter === "json" || output ? false
  : color === "always" ? true
  : color === "never" ? false
  : process.env.NO_COLOR ? false
  : process.env.FORCE_COLOR ? true
  : !!process.stdout.isTTY

/** Install package exports on globalThis when any selected spec enables civetan.globals. */
/**
 * The backend a browser spec runs in, registered before any spec loads.
 *
 * A spec says what it expects; which browser answers is the run's to decide, the same way the
 * module adapter is. Nothing here imports playwright — the driver does that when it first has
 * to start one — so a project with no browser flags pays nothing for this.
 */
const use_browser = async () => {
  if (!browser_name && !headed) return
  const { register_browser_driver, create_playwright_driver } =
    await import("civetan-dance/browser")
  const { set_browser_overrides } = await import("../dist/browser-registry.js")
  // A setup module may register a named matrix, and that matrix is the setup's. Which browser
  // answers, and whether it is on screen, stay the run's — so these travel with the selection
  // rather than as a default nothing selects.
  const override = {}
  if (browser_name) override.browser = browser_name
  if (headed) override.headless = false
  set_browser_overrides(override)
  register_browser_driver(create_playwright_driver(),
    { browser: browser_name ?? "chromium", headless: !headed })
}

const spread_globals = async (dirs) => {
  const { settings_for } = await import("../dist/civet.js")
  // globalThis is process-wide, so enable globals when any selected config requests them.
  const asked = await Promise.all([...new Set(dirs)].map((d) => settings_for(d)))
  if (asked.some((s) => s.globals)) Object.assign(globalThis, await import("civetan-dance"))
  // Asked for separately: `text`, `click` and `select` are words a project may already use,
  // so core globals never bring them along.
  if (asked.some((s) => s.browserGlobals)) {
    Object.assign(globalThis, browser_global_values(await import("civetan-dance/browser")))
  }
}

/**
 * The failures earlier runs left unresolved, as file/path/project case IDs. Only what this civetan
 * wrote for this working directory counts: one node_modules can outlive the run that wrote under
 * it — a restored CI cache brings one back.
 *
 * `undefined` when it is there and could not be read (EACCES, EIO, EMFILE): it may hold every
 * failure still unresolved, so it is not an empty memo to be written over. Only one that is not
 * there, or that holds nothing this run can use, is empty.
 */
const read_memo = () => readFile(MEMO, "utf8").then(
  (text) => {
    let held
    try { held = JSON.parse(text) } catch { return [] }
    return held?.version === civetan_version() && held?.cwd === process.cwd()
      && every_case(held.cases) ? held.cases : []
  },
  (e) => e?.code === "ENOENT" ? [] : undefined)
/**
 * The memo as the run began, for -f to replay, read once before workers start. What the run
 * writes back is worked out from the memo as it is when the run ends (`read_memo` again).
 */
const remembered = failed_only && MEMO && process.env.CIVETAN_WORKER !== "1" ? await read_memo() ?? [] : []
/**
 * What -f replays: the remembered failures in the specs this run collected, once it has
 * collected them. With none there, -f runs everything, as it does with nothing remembered.
 */
let replay
/**
 * What each run observed for the memo (`memo_evidence`), one per worker that reported whole.
 * A file with none, because its worker died or never ran it, keeps what the memo held for it.
 */
const evidence = []

/** Detect an IPC-connected worker, then stop the marker from reaching child processes. */
const AM_WORKER = process.env.CIVETAN_WORKER === "1" && process.connected === true
const COLLECT_WORKER = AM_WORKER && process.env.CIVETAN_COLLECT === "1"
delete process.env.CIVETAN_WORKER
delete process.env.CIVETAN_COLLECT

// ── worker: run one file and stream its events back ──────────────────
if (AM_WORKER) {
  await register_loader(targets.map((t) => dirname(resolvePath(t))))
  const { run, collect_file } = await import("../dist/index.js")
  const file = targets[0]
  let runtime
  const { SCHEMA, blank } = await import("../dist/reporter.js")
  const collection_totals = blank()
  const collection_began = performance.now()
  // Serialize IPC and await it before exit without retaining one promise per event.
  let sent = Promise.resolve()
  const send = (event) => {
    if (COLLECT_WORKER && event.type === "file-error") collection_totals.file_errors++
    if (COLLECT_WORKER && event.type === "runtime-error") collection_totals.runtime_errors++
    if (!process.send) return
    sent = sent.then(() =>
      new Promise((done) => process.send({ event }, undefined, undefined, done)))
  }
  const leave = async () => {
    await sent
    process.exit(0)
  }
  if (COLLECT_WORKER) send({ type: "run-start", schema: SCHEMA })
  try {
    // A spec whose interception could not be prepared is not read at all: reading it would
    // run the code it meant to hold back.
    const scanned = await scan_interceptions([file])
    for (const m of scanned.messages) send({ type: "file-error", ...m })
    const blocked = scanned.failures.length > 0
    await spread_globals([dirname(file)])
    await use_browser()
    try {
      runtime = await create_runtime(file, scanned.targeted)
    } catch (e) {
      // The cause and what it cost are different things, and each has its own event.
      send({ type: "runtime-error", phase: "setup",
        message: await explain(String(e?.stack ?? e)) })
      send({ type: "file-error", path: relative(process.cwd(), file),
        message: "the module runtime never came up, so this file was not loaded" })
    }
    if (runtime && !blocked) {
      // Rolled back and rethrown when the import or the end of the file fails.
      const collected = await collect_file(file, () => runtime.importModule(file))
      if (!collected) {
        send({ type: "file-error", path: relative(process.cwd(), file), message: NO_CASES })
      } else if (COLLECT_WORKER) {
        try {
          const { browser_project_names } = await import("../dist/browser-registry.js")
          const projects = browser_project_names(undefined, file).filter((name) => name !== undefined)
          sent = sent.then(() => new Promise((done) =>
            process.send({ browser_projects: projects }, undefined, undefined, done)))
        } catch (error) {
          send({ type: "runtime-error", phase: "setup",
            message: await explain(String(error?.message ?? error)) })
        }
      } else {
        const browser_project_collection = browser_project === undefined ? undefined : (projects) =>
          new Promise((resolve) => {
            const receive = (message) => {
              if (!message || !Array.isArray(message.browser_project_collection)
                  || !message.browser_project_collection.every((name) => typeof name === "string")) return
              process.off("message", receive)
              resolve(message.browser_project_collection)
            }
            process.on("message", receive)
            sent = sent.then(() => new Promise((done) =>
              process.send({ browser_projects: projects }, undefined, undefined, done)))
          })
        await run({ grep, only, timeout, retries, browser_project,
          browser_project_collection, update_snapshots: update,
          failed_only, new_snapshots,
          reporter: { on: send }, finalize: () => runtime.close() })
        runtime = undefined
        // Beside the events rather than among them: the parent may drop events it cannot hold,
        // and what the memo resolves must not depend on which ones it kept.
        const { run_model } = await import("../dist/index.js")
        const observed = run_model()
        if (observed && process.send) {
          const memo = memo_evidence(observed)
          sent = sent.then(() => new Promise((done) =>
            process.send({ memo }, undefined, undefined, done)))
        }
      }
    }
  } catch (e) {
    send({ type: "file-error", path: relative(process.cwd(), file), message: await explain(String(e?.stack ?? e)) })
  } finally {
    // Only the paths that never reached run() come through here; the successful one closes
    // through finalize. leave() ends the process, so a failure here has to become an event
    // before it, or it goes nowhere.
    if (runtime) {
      try {
        await runtime.close()
      } catch (e) {
        send({ type: "runtime-error", phase: "close",
          message: await explain(String(e?.stack ?? e)) })
      }
    }
    if (COLLECT_WORKER) send({ type: "run-end", schema: SCHEMA, totals: collection_totals,
      failures: [], timed_out: false, duration: performance.now() - collection_began })
    await leave()
  }
}

// Project config used by Civet, editors, and civet --typecheck as well as this runner.
const CONFIG = "civetconfig.json"
const starter = (globals = false, browser_globals = false) => JSON.stringify({
  parseOptions: { coffeeComment: true, operators: ["should", "should_not"] },
  ...(globals || browser_globals
    ? { civetan: { ...(globals ? { globals: true } : {}),
                   ...(browser_globals ? { browserGlobals: true } : {}) } }
    : {}),
}, null, 2) + "\n"
const STARTER = starter()
const GLOBAL_TYPES = "civetan-dance/globals"
// The browser words are a separate entry point, so they are a separate declaration file too.
const BROWSER_GLOBAL_TYPES = "civetan-dance/browser/globals"
const TSCONFIG = "tsconfig.json"
const GLOBAL_DECLARATION = "civetan-globals.d.ts"
// Asked before the loader is registered. Civet's own config loader lives in node_modules,
// and reading it once the loader is on means waiting for an interception plan nobody sent.
const config_state = async () => {
  const { config_state: ask } = await import("../dist/civet.js")
  // Settings this cannot read are the reader's to fix, not a crash to report.
  try { return await ask(process.cwd()) }
  catch (e) { return bad(e?.message ?? String(e)) }
}

/** `civetan --init`. Writes the starter config, or says what is missing from the one there. */
const parsed_jsonc = (file, text) => {
  const errors = []
  const value = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || !value || typeof value !== "object" || Array.isArray(value)) {
    bad(`cannot update ${file}: it is not a valid JSON object`)
  }
  return value
}
const changed_jsonc = (text, path, value) => applyEdits(text, modify(text, path, value, {
  formattingOptions: {
    insertSpaces: true,
    tabSize: 2,
    eol: text.includes("\r\n") ? "\r\n" : "\n",
  },
}))
const read_text = async (file) => {
  try { return await readFile(file, "utf8") }
  catch (e) { if (e?.code === "ENOENT") return undefined; bad(`cannot read ${file}: ${e.message}`) }
}
const nearest = async (name) => {
  let dir = process.cwd()
  while (true) {
    const candidate = join(dir, name)
    try { if ((await stat(candidate)).isFile()) return candidate } catch (e) {
      if (e?.code !== "ENOENT" && e?.code !== "ENOTDIR") {
        bad(`cannot read ${candidate}: ${e.message}`)
      }
    }
    const parent = dirname(dir)
    if (parent === dir) return join(process.cwd(), name)
    dir = parent
  }
}

// Every name in one update. Two updates would each be computed from the file as it is now,
// and the second would be written over the first, leaving whichever was asked for last.
const global_types_update = async (wanted = [GLOBAL_TYPES]) => {
  const file = await nearest(TSCONFIG)
  const require = createRequire(file)
  let typescript
  try { typescript = require.resolve("typescript") }
  catch (e) {
    if (e?.code !== "MODULE_NOT_FOUND") bad(`cannot resolve TypeScript from ${file}: ${e.message}`)
    const flags = (wanted.includes(GLOBAL_TYPES) ? " --globals" : "")
      + (wanted.includes(BROWSER_GLOBAL_TYPES) ? " --browser-globals" : "")
    return { updates: [], notice: `TypeScript was not found from ${file}; types were not configured.\n`
      + `  Install TypeScript and rerun --init${flags}.` }
  }
  let ts
  try { ts = require(typescript) }
  catch (e) { bad(`cannot load TypeScript from ${typescript}: ${e.message}`) }
  const held = await read_text(file)
  const text = held ?? "{}\n"
  parsed_jsonc(file, text)
  const diagnostic_text = (diagnostic) => `TS${diagnostic.code}: `
    + ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")
  const reject_diagnostic = (diagnostic) => bad(`cannot update ${file}: ${diagnostic_text(diagnostic)}`)
  const parse_settings = (content) => {
    const host = {
      ...ts.sys,
      readFile: (name) => resolvePath(name) === file ? content : ts.sys.readFile(name),
      onUnRecoverableConfigFileDiagnostic: reject_diagnostic,
    }
    return ts.getParsedCommandLineOfConfigFile(file, {}, host)
  }
  const settings = parse_settings(text)
  for (const diagnostic of settings.errors) {
    // Initialization can precede source files; other configuration errors still block it.
    if (diagnostic.code !== 18003 && diagnostic.code !== 18002) reject_diagnostic(diagnostic)
  }
  const existing_diagnostics = new Set(settings.errors.map(diagnostic_text))
  let updated = text
  const updates = []
  const types = settings.options.types
  if (types === undefined) {
    if (settings.options.noResolve === true) {
      bad(`cannot update ${file}: noResolve prevents loading globals through a declaration`)
    }
    // A types list opts out of automatic @types discovery. Load our globals through
    // a declaration instead when the project has not opted into an explicit list.
    const declaration = join(dirname(file), GLOBAL_DECLARATION)
    const was = await read_text(declaration)
    if (was === undefined) {
      for (const extension of [".js", ".jsx"]) {
        const source = declaration.replace(/\.d\.ts$/, extension)
        if (existsSync(source)) bad(`cannot create ${declaration}: it could hide ${source} from compilation`)
      }
    }
    const content = was ?? ""
    // TypeScript only recognizes references before statements. Preserve any existing
    // declarations, but do not mistake a reference below them for an active directive.
    const existing = ts.preProcessFile(content).typeReferenceDirectives.map((ref) => ref.fileName)
    const references = wanted.filter((name) => !existing.includes(name))
      .map((name) => `/// <reference types="${name}" />`)
    const eol = content.includes("\r\n") ? "\r\n" : "\n"
    const declaration_text = references.length ? references.join(eol) + eol + content : content
    // Explicit files are not filtered by exclude. Preserve an inherited include in
    // place so its paths keep their original base directory. Adding files suppresses
    // only the implicit **/* default, which must therefore be made explicit first.
    if (!settings.fileNames.some((name) => resolvePath(name) === declaration)) {
      if (settings.raw.files == null && settings.raw.include == null) {
        updated = changed_jsonc(updated, ["include"], ["**/*"])
      }
      const files = settings.raw.files ?? []
      updated = changed_jsonc(updated, ["files"], [...files, GLOBAL_DECLARATION])
    }
    if (declaration_text !== was) updates.push({ file: declaration, was, text: declaration_text,
      verb: was === undefined ? "wrote" : "updated" })
  } else {
    const missing = wanted.filter((name) => !types.includes(name))
    if (missing.length) {
      updated = changed_jsonc(text, ["compilerOptions", "types"], [...types, ...missing])
    }
  }
  // Reparse before writing and reject only diagnostics introduced by this update.
  // An explicit types list can leave an existing empty-input diagnostic unchanged.
  for (const diagnostic of parse_settings(updated).errors) {
    if (!existing_diagnostics.has(diagnostic_text(diagnostic))) reject_diagnostic(diagnostic)
  }
  if (updated !== held) updates.unshift({ file, was: held, text: updated,
    verb: held === undefined ? "wrote" : "updated" })
  return { updates }
}

const config_globals_update = async ({ at, nested }, keys = ["globals"]) => {
  if (!at?.endsWith(".json")) {
    bad(`cannot update ${relative(process.cwd(), at)} automatically; add`
      + ` "civetan": { ${keys.map(key => `"${key}": true`).join(", ")} } to its Civet settings`)
  }
  const text = await read_text(at)
  const config = parsed_jsonc(at, text)
  const parent = nested ? config.civetConfig : config
  if (!parent || typeof parent !== "object" || Array.isArray(parent)) {
    bad(`cannot update ${relative(process.cwd(), at)}: its Civet settings are not an object`)
  }
  if (parent.civetan !== undefined
      && (!parent.civetan || typeof parent.civetan !== "object" || Array.isArray(parent.civetan))) {
    bad(`cannot update ${relative(process.cwd(), at)}: civetan is not an object`)
  }
  let updated = text
  for (const key of keys) {
    if (parent.civetan?.[key] === true) continue
    const path = nested ? ["civetConfig", "civetan", key] : ["civetan", key]
    updated = changed_jsonc(updated, path, true)
  }
  if (updated === text) return undefined
  return { file: at, was: text, text: updated, verb: "updated" }
}

/** Whether this could write the file — asked of the directory when the file is not there yet. */
const writable = async (file) => {
  try {
    await access(file, constants.W_OK)
    return undefined
  } catch (e) {
    if (e?.code !== "ENOENT") return e.message
  }
  try {
    await access(dirname(file), constants.W_OK)
    return undefined
  } catch (e) { return e.message }
}

/**
 * Write every update, or none of them.
 *
 * Once type setup is available, `--globals` plans the runtime and type files together.
 * Ask first whether each planned file can be written, and put back what was written if one still
 * fails. Neither makes this atomic — nothing here can be — but together they leave the
 * partial write to a disk that fills up between two calls.
 */
const apply_updates = async (...updates) => {
  const doing = updates.filter(Boolean)
  for (const update of doing) {
    const why = await writable(update.file)
    if (why) bad(`cannot write ${relative(process.cwd(), update.file)}: ${why}`)
  }
  const written = []
  for (const update of doing) {
    try { await writeFile(update.file, update.text) }
    catch (e) {
      // This one included: a write that failed partway leaves the file neither as it was
      // nor as it should be.
      for (const back of [update, ...written].reverse()) {
        // The failure below is the one worth reporting, so a failed undo stays quiet.
        try {
          if (back.was === undefined) await rm(back.file, { force: true })
          else await writeFile(back.file, back.was)
        } catch {}
      }
      bad(`cannot write ${relative(process.cwd(), update.file)}: ${e.message}`)
    }
    written.push(update)
  }
  // Said only once nothing can still be undone.
  for (const update of written) console.log(`${update.verb} ${relative(process.cwd(), update.file)}`)
}

const write_config = async (globals = false, browser_globals = false) => {
  const { at, declared, writable, nested } = await config_state()
  if (declared) {
    if (globals || browser_globals) {
      // Validate every file before changing any of them.
      const updates = []
      const wanted = []
      const keys = []
      if (globals) {
        keys.push("globals")
        wanted.push(GLOBAL_TYPES)
      }
      if (browser_globals) {
        keys.push("browserGlobals")
        wanted.push(BROWSER_GLOBAL_TYPES)
      }
      updates.push(await config_globals_update({ at, nested }, keys))
      const types = await global_types_update(wanted)
      updates.push(...types.updates)
      await apply_updates(...updates)
      if (types.notice) console.log(types.notice)
      else if (!updates.some(Boolean)) console.log("globals are already configured")
    } else console.log(`${relative(process.cwd(), at)} already declares the operators`)
    process.exit(0)
  }
  // Writing beside a package.json that already carries Civet settings would take them
  // out of use without touching them: Civet reads the nearer file, and this would be it.
  if (writable && !nested) {
    // Through apply_updates like every other write, so a starter config is not left behind
    // when the tsconfig beside it turns out to be unwritable.
    const wanted = []
    if (globals) wanted.push(GLOBAL_TYPES)
    if (browser_globals) wanted.push(BROWSER_GLOBAL_TYPES)
    const types = wanted.length ? await global_types_update(wanted) : { updates: [] }
    await apply_updates(
      { file: CONFIG, was: undefined, text: starter(globals, browser_globals), verb: "wrote" },
      ...types.updates)
    if (types.notice) console.log(types.notice)
    if (!globals && !browser_globals) {
      console.log("  rerun with --init --globals to write specs without imports")
    }
    process.exit(0)
  }
  const where = nested ? '"civetConfig"."parseOptions"' : '"parseOptions"'
  err.line(`${relative(process.cwd(), at)} does not declare civetan's operators.`)
  err.line(`  Add to its ${where}:\n`)
  err.line('    "operators": ["should", "should_not"]')
  process.exit(2)
}

/** Offer interactive config creation only at a terminal. */
const ASKED = "CIVETAN_CONFIG_ASKED"
const offer_config = async () => {
  if (!process.stdin.isTTY || process.env[ASKED] || process.env.CI) return
  const { declared, writable } = await config_state()
  // Do not shadow an existing Civet config.
  if (declared || !writable) return
  console.log(`no ${CONFIG} here. civetan needs one to read \`x should eq y\` as infix:\n`)
  console.log(STARTER.split("\n").map((l) => "  " + l).join("\n"))
  const said = await new Promise((done) => {
    process.stdout.write(`write ${CONFIG}? [y/N] `)
    process.stdin.setEncoding("utf8")
    process.stdin.once("data", (d) => { process.stdin.pause(); done(String(d).trim().toLowerCase()) })
    process.stdin.resume()
  })
  if (said !== "y" && said !== "yes") return console.log("")
  await writeFile(CONFIG, STARTER)
  console.log(`\n  wrote ${CONFIG}\n`)
}

if (init) await write_config(init_globals, init_browser_globals)

if (targets.length === 0) {
  err.line("give me a path to your specs (for example: civetan spec)")
  process.exit(2)
}

await offer_config()

// Before anything imports a .civet file, including the reporter itself.
await register_loader(targets.map((t) => dirname(resolvePath(t))))

// Held before anything can replace them, so the reporter is never captured by itself.
const raw_out = process.stdout.write.bind(process.stdout)
const raw_err = process.stderr.write.bind(process.stderr)

// Ignore closed readers while preserving all other stream errors.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (e) => { if (e?.code !== "EPIPE") throw e })
}

// Open after path validation; synchronous writes bypass spec-output capture.
let sink = to_terminal(1)
const same_file = (a, b) => {
  // By identity, not by name: a symlink or a hard link is the same file under another one.
  try {
    const x = statSync(a), y = statSync(b)
    return x.dev === y.dev && x.ino === y.ino
  } catch { return false }
}

/** Resolve symlinks even when the final target does not exist yet. */
const canonical = (p) => {
  let at = resolvePath(p)
  for (let hops = 0; hops < 32; hops++) {
    let link
    try { link = readlinkSync(at) } catch { break }
    at = resolvePath(dirname(at), link)
  }
  try { return resolvePath(realpathSync(dirname(at)), basename(at)) } catch { return at }
}
const open_sink = (files) => {
  if (!output || output === "-") return         // "-" is stdout, said out loud
  const at = resolvePath(output)
  const already = statSync(at, { throwIfNoEntry: false })
  // A regular file, a character device (/dev/stdout, /dev/null), or somewhere new.
  // A pipe or a socket would block or vanish, and a directory is a mistake.
  if (already && !already.isFile() && !already.isCharacterDevice()) {
    bad(`-o must name a file (use - for stdout): ${output}`)
  }
  const means = canonical(output)
  const clash = files.find((f) => canonical(f) === means || same_file(f, at))
  if (clash) bad(`-o would overwrite the spec ${relative(process.cwd(), clash)}`)
  // The memo may not exist yet, and it is written after the run is over
  if (MEMO && (canonical(MEMO) === means || same_file(MEMO, at))) {
    bad(`-o would be overwritten by ${MEMO}`)
  }
  let fd
  try { fd = openSync(at, "w") } catch (e) { bad(`cannot write to ${output}: ${e.message}`) }
  process.on("exit", () => { try { closeSync(fd) } catch {} })
  // Treat write failures as run failures for named output files.
  const put = (s) => {
    try { write_all(fd, s) } catch (e) { bad(`cannot write to ${output}: ${e.message}`) }
  }
  sink = { line: (s) => put(s + "\n"), write: put }
}

/** Capture same-process spec output separately from reporter output. */
/** Bytes, not characters: what the README says and what a stream actually carries */
const CAPTURE_LIMIT = 1 << 20
/** How long a worker's pipes may stay open after the worker itself has gone */
const PIPE_GRACE = 500

/** Forward signals to isolated worker process groups and descendants. */
const alive = new Set()
const end_group = (child, signal) => {
  try { process.kill(-child.pid, signal) } catch { try { child.kill(signal) } catch {} }
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    // Asked first, so a child that is itself a civetan can take its own workers down.
    // SIGKILL would leave that child no chance to, and its workers are in other groups.
    for (const c of alive) end_group(c, "SIGTERM")
    setTimeout(() => {
      for (const c of alive) end_group(c, "SIGKILL")
      process.exit(130)
    }, PIPE_GRACE).unref?.()
  })
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** A response with any HTTP status means the application is accepting requests. */
const web_server_responds = async (url, timeout = 250) => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout) })
    await response.body?.cancel().catch(() => {})
    return true
  } catch { return false }
}

/** Start and own one foreground command in the parent process group. */
const start_web_server = async (settings) => {
  if (!settings) return undefined
  const answering = await web_server_responds(settings.url)
  if (answering && settings.reuse_existing) return { reused: true, stop: async () => {} }
  // Something is already there and this run said not to reuse one. Starting a second command
  // on the same URL would leave the specs talking to whichever answered first — which is the
  // one this run does not own and will not stop.
  if (answering) {
    throw new Error(`${settings.url} is already answering and reuse_existing is false;`
      + " stop it, or allow reuse")
  }
  const child = spawn(settings.command, {
    cwd: process.cwd(), shell: true, detached: true, stdio: ["ignore", "ignore", "pipe"],
  })
  alive.add(child)
  child.on("exit", () => alive.delete(child))
  let stderr = ""
  child.stderr?.setEncoding("utf8")
  child.stderr?.on("data", (chunk) => { if (stderr.length < 16_384) stderr += chunk })
  let spawn_error
  child.once("error", (error) => { spawn_error = error })
  let stopped = false
  const stop = async () => {
    if (stopped) return
    stopped = true
    if (child.exitCode !== null || child.signalCode !== null) return
    end_group(child, "SIGTERM")
    const closed = new Promise((resolve) => child.once("close", resolve))
    const graceful = await Promise.race([closed.then(() => true), delay(2_000).then(() => false)])
    if (!graceful) {
      end_group(child, "SIGKILL")
      await Promise.race([closed, delay(500)])
    }
  }
  const timeout = settings.timeout ?? 60_000
  const began = Date.now()
  try {
    while (true) {
      // How the command is doing comes before whether the URL answers. Asked the other way
      // round, a command that died on the first tick was reported as a ready server.
      if (spawn_error) throw spawn_error
      if (child.exitCode !== null || child.signalCode !== null) {
        const detail = stderr.trim() ? `: ${stderr.trim()}` : ""
        throw new Error(`command exited before ${settings.url} responded${detail}`)
      }
      if (await web_server_responds(settings.url)) return { reused: false, stop }
      if (Date.now() - began >= timeout) {
        throw new Error(`${settings.url} did not respond within ${timeout}ms`)
      }
      await delay(50)
    }
  } catch (error) {
    await stop()
    throw new Error(`web server failed to start: ${error?.message ?? error}`, { cause: error })
  }
}
/** Bound events buffered for ordered reporting. */
const amount = (name, fallback) => {
  const given = Number(process.env[name])
  return Number.isSafeInteger(given) && given > 0 ? given : fallback
}
const EVENT_LIMIT = amount("CIVETAN_EVENT_LIMIT", 50_000)
const EVENT_BYTES = amount("CIVETAN_EVENT_BYTES", 32 << 20)
const capture = () => {
  const captured = []
  // Per stream, and counted in the bytes that went in, so the limit means the same thing
  // here as it does for a worker's pipe
  const held = { stdout: 0, stderr: 0 }
  const said_so = { stdout: false, stderr: false }
  // One decoder per stream: a multi-byte character can straddle two chunks
  const decoders = { stdout: new StringDecoder("utf8"), stderr: new StringDecoder("utf8") }
  const grab = (stream) => function (chunk, encoding, callback) {
    // The runner empties the array after every case, and the limit is about what is
    // being held, not about how much a whole run may print.
    if (captured.length === 0) {
      held.stdout = held.stderr = 0
      said_so.stdout = said_so.stderr = false
    }
    const bytes = typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length
    const text = typeof chunk === "string" ? chunk : decoders[stream].write(chunk)
    // A spec that prints without stopping must not take the runner's memory with it
    const room = CAPTURE_LIMIT - held[stream]
    if (bytes > room) {
      if (room > 0 && text) captured.push({ stream, text: cut_to(text, room) })
      held[stream] = CAPTURE_LIMIT
      if (!said_so[stream]) {
        said_so[stream] = true
        captured.push({ stream, text:
          `[civetan] ${stream} past ${CAPTURE_LIMIT} bytes is being dropped\n` })
      }
    } else {
      held[stream] += bytes
      if (text) captured.push({ stream, text })
    }
    const done = typeof encoding === "function" ? encoding : callback
    // A real Writable calls back on a later tick; callers may rely on that ordering
    if (typeof done === "function") queueMicrotask(done)
    return true
  }
  process.stdout.write = grab("stdout")
  process.stderr.write = grab("stderr")
  return {
    captured,
    release: () => { process.stdout.write = raw_out; process.stderr.write = raw_err },
  }
}

const build_reporter = async () => {
  const { reporters } = await import("../dist/reporter.js")
  return reporters[reporter ?? "documentation"](sink, { color: colored, detail, slow })
}

const report_setup_failure = async (message) => {
  const { SCHEMA, blank } = await import("../dist/reporter.js")
  const report = announcing(await build_reporter(), startup_notes)
  const totals = blank()
  totals.runtime_errors = 1
  const began = performance.now()
  report.on({ type: "run-start", schema: SCHEMA })
  report.on({ type: "runtime-error", phase: "setup", message })
  const duration = performance.now() - began
  report.on({ type: "run-end", schema: SCHEMA, totals, failures: [], timed_out: false, duration })
  return { ...totals, failures: [], timed_out: false, duration }
}

// Report run-configuration notes immediately after run-start.
const announcing = (r, notes) => notes.length === 0 ? r : {
  progress: r.progress ? (e) => r.progress(e) : undefined,
  on: (e) => {
    r.on(e)
    if (e.type !== "run-start") return
    for (const text of notes) r.on({ type: "note", level: "warn", text })
  },
}

// One tree, so `only` reaches across every file.
const run_serially = async (files, server) => {
  const { run, collect_file } = await import("../dist/index.js")
  const { captured, release } = capture()
  const file_errors = []
  const runtime_errors = []
  // Before the runtime: the list has to be settled before anything of the project's is
  // imported, and bringing the runtime up is the first thing that does.
  const scanned = await scan_interceptions(files)
  file_errors.push(...scanned.messages)
  const blocked = new Set(scanned.failures)
  // A config that cannot be read is not a failing test, and the worker path already says
  // so. Serial has to say it too, or `-j 1` answers a broken config with a stack trace.
  try {
    await spread_globals(files.map((f) => dirname(f)))
    await use_browser()
  } catch (e) {
    runtime_errors.push({ phase: "setup", message: await explain(String(e?.message ?? e)) })
  }
  let runtime
  try {
    runtime = await create_runtime(files[0], scanned.targeted)
  } catch (e) {
    // Nothing was loaded, so naming a spec here would blame whichever one came first.
    runtime_errors.push({ phase: "setup", message: await explain(String(e?.stack ?? e)) })
  }
  for (const f of runtime ? files : []) {
    // A spec whose interception could not be prepared is not read at all. Reading it would
    // run the code it meant to hold back.
    if (blocked.has(relative(process.cwd(), f))) continue
    // A file that throws half way through has still registered whatever came before it, and
    // collect_file rolls that back before rethrowing.
    try {
      if (!await collect_file(f, () => runtime.importModule(f))) {
        file_errors.push({ path: relative(process.cwd(), f), message: NO_CASES })
      }
    } catch (e) {
      file_errors.push({ path: relative(process.cwd(), f), message: await explain(String(e?.stack ?? e)) })
    }
  }
  const summary = await run({ grep, only: replay, timeout, retries, browser_project,
    failed_only, new_snapshots,
    update_snapshots: update, slow, captured,
    reporter: announcing(await build_reporter(), startup_notes),
    file_errors, runtime_errors, finalize: async () => {
      const failures = []
      try { await runtime?.close() } catch (error) { failures.push(error) }
      try { await server?.stop() } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, "runtime and web server cleanup failed")
    } })
  // Work that timed out is still running and may still write. Holding the streams keeps
  // it out of the output; giving them back would let it corrupt whatever comes next.
  if (!summary.timed_out) release()
  const { run_model } = await import("../dist/index.js")
  const observed = run_model()
  if (observed) evidence.push(memo_evidence(observed, file_errors.map((e) => e.path)))
  return summary
}

// Workers isolate files while the parent preserves deterministic report order.
const run_in_parallel = async (files, lanes, server) => {
  const { SCHEMA, blank, inspect } = await import("../dist/reporter.js")
  const report = announcing(await build_reporter(), startup_notes)
  const totals = blank()
  const failures = []
  let timed_out = false
  const began = performance.now()

  const available_browser_projects = new Set()
  const collected = new Set()
  const discovery_output = files.map(() => null)
  const done = files.map(() => null)
  const shown = files.map(() => false)
  let cursor = 0
  const draw = (i) => {
    const { events, said } = done[i]
    const path = label(files[i])
    // The `file` event is the worker's own, at the head of its events: one place says it
    // for both ways of running. What this file printed comes first, as it always has.
    for (const stream of ["stdout", "stderr"]) {
      if (discovery_output[i]?.[stream]) report.on({ type: "output", path, stream,
        text: discovery_output[i][stream] })
      if (said[stream]) report.on({ type: "output", path, stream, text: said[stream] })
    }
    for (const e of events) report.on(e)
    shown[i] = true
  }
  const flush = () => {
    // Streaming still draws a whole file at a time. Only which file comes next changes:
    // whichever finished, instead of whichever is next in the list.
    if (streaming) {
      for (let i = 0; i < files.length; i++) if (done[i] && !shown[i]) draw(i)
      return
    }
    while (cursor < files.length && done[cursor]) draw(cursor++)
  }

  let next = 0
  const lane = async (discover = false) => {
    while (next < files.length) {
      const index = next++
      // Failed discovery already owns its diagnostic and must not import the file again.
      if (!discover && done[index]) continue
      const file = files[index]
      const said = { stdout: [], stderr: [] }
      const held = { stdout: 0, stderr: 0 }
      const lost = { stdout: 0, stderr: 0 }
      // Read the pipe either way, but keep only the first CAPTURE_LIMIT bytes of it
      const take = (stream) => (d) => {
        const room = CAPTURE_LIMIT - held[stream]
        if (d.length <= room) {
          said[stream].push(d)
          held[stream] += d.length
        } else {
          if (room > 0) { said[stream].push(d.subarray(0, room)); held[stream] = CAPTURE_LIMIT }
          lost[stream] += d.length - Math.max(0, room)
        }
      }
      /** Events are bounded too: a file with a great many cases is still one buffer */
      let over = 0
      const events = []
      // The ones that carry the outcome are never the ones dropped
      const always = new Set([
        "run-start", "run-end", "file-error", "hook-error", "runtime-error", "snapshot-error", "note",
      ])
      let weight = 0
      const remember = (e) => {
        // A failure carries a rendered value and a diff; everything else is small and
        // already limited by count. Only the heavy ones are worth measuring.
        const size = e.failure ? JSON.stringify(e.failure).length : 0
        if (always.has(e.type)
            || (events.length < EVENT_LIMIT && weight + size <= EVENT_BYTES)) {
          weight += size
          events.push(e)
        } else over++
      }
      const child = fork(SELF, [file, ...flags_for_child(file)], {
        stdio: ["ignore", "pipe", "pipe", "ipc"],
        env: { ...process.env, CIVETAN_WORKER: "1", CIVETAN_COLLECT: discover ? "1" : "0" },
        detached: true,
      })
      alive.add(child)
      child.on("exit", () => alive.delete(child))
      // --file-timeout covers a file that has stopped answering — a hang outside any single
      // case, such as an import that never finishes. A file that keeps producing results is
      // working, however long the whole of it takes, so every result starts the clock again.
      let overdue = false
      let limit
      const watch = () => {
        clearTimeout(limit)
        // The whole group: a spec may have started something that outlives the worker
        limit = file_timeout > 0
          ? setTimeout(() => { overdue = true; end_group(child, "SIGKILL") }, file_timeout)
          : undefined
      }
      watch()
      child.stdout.on("data", take("stdout"))
      child.stderr.on("data", take("stderr"))
      let observed
      child.on("message", (m) => {
        // Treat worker messages as untrusted input.
        if (!m || typeof m !== "object") return
        if ("memo" in m) {
          // The last one, since the worker sends its own after everything the spec could have
          // sent; and only about this file, which is all a worker reads.
          if (!discover && is_memo_evidence(m.memo)) {
            const own = label(file)
            observed = { files: m.memo.files.filter((f) => f.file === own),
              resolved: m.memo.resolved.filter((c) => c.file === own) }
          }
          return
        }
        if (Array.isArray(m.browser_projects)
            && m.browser_projects.every((name) => typeof name === "string" && name.trim())) {
          if (browser_project === undefined) return
          if (discover) {
            if (collected.has(index)) return
            for (const name of m.browser_projects) available_browser_projects.add(name)
            collected.add(index)
          } else if (child.connected) {
            child.send({ browser_project_collection: [...available_browser_projects].sort() })
          }
          return
        }
        const e = m.event
        if (!e || typeof e !== "object" || typeof e.type !== "string") return
        // A result, not any well-formed message: the point is that the file is still getting
        // through its work, and only these say that it is.
        if (e.type === "case" || e.type === "file") watch()
        report.progress?.(e)            // as it happens, not as it will be told
        remember(e)
      })
      // Wait for pipe closure after exit, with a grace period for inherited descriptors.
      const code = await new Promise((resolve) => {
        let settled = false
        const finish = (v) => { if (!settled) { settled = true; resolve(v) } }
        const how = (c, signal) => signal ? `was killed by ${signal}` : `exit ${c}`
        child.on("error", (e) => finish(`could not be started: ${e.message}`))
        child.on("close", (c, signal) => finish(how(c, signal)))
        child.on("exit", (c, signal) => {
          setTimeout(() => {
            // Something else is holding the pipe. Say so: what it prints from here is lost
            lost.stdout = -1
            child.stdout?.destroy()
            child.stderr?.destroy()
            finish(how(c, signal))
          }, PIPE_GRACE).unref?.()
        })
      })

      clearTimeout(limit)
      // Validate the worker transcript before appending parent-generated events.
      const seen = inspect(events, SCHEMA, over === 0)
      if (over) {
        events.push({ type: "note", level: "warn",
          text: `${label(file)}: ${over} events past ${EVENT_LIMIT} were dropped` })
      }
      if (overdue) {
        events.push({ type: "file-error", path: label(file),
          message: `did not finish within ${file_timeout}ms (--file-timeout)` })
      }
      // A worker that was killed has already been accounted for. Asking it to have kept
      // the protocol on the way out would report the same thing twice.
      if (seen.protocol_error && !overdue) {
        events.push({ type: "file-error", path: label(file), message: seen.protocol_error })
      }
      const end = seen.end
      // Only from a worker whose transcript came through whole. One that was killed, broke the
      // protocol or never ended has not said what it did not reach, and its file keeps its memo.
      if (observed && end && !overdue && !seen.protocol_error) evidence.push(observed)
      if (end) {
        for (const k of Object.keys(totals)) totals[k] += end.totals[k]
        failures.push(...end.failures)
        timed_out ||= end.timed_out
      } else {
        // No run-end means no totals came with it, but the events still say what happened
        totals.runtime_errors += events.filter((e) => e.type === "runtime-error").length
        if (!overdue && !events.some((e) => e.type === "file-error")) {
          events.push({ type: "file-error", path: label(file),
            message: `the worker ${code}` })
        }
      }
      if (events.some((e) => e.type === "file-error") && !end?.totals.file_errors) totals.file_errors++
      done[index] = {
        events: events.filter((e) => e.type !== "run-start" && e.type !== "run-end"),
        said: {
          stdout: new StringDecoder("utf8").write(Buffer.concat(said.stdout))
            + (lost.stdout < 0
              ? "[civetan] the output pipe stayed open after the worker exited;"
                + " anything printed after that is gone\n"
              : lost.stdout ? `[civetan] ${lost.stdout} more bytes were dropped\n` : ""),
          stderr: new StringDecoder("utf8").write(Buffer.concat(said.stderr))
            + (lost.stderr ? `[civetan] ${lost.stderr} more bytes were dropped\n` : ""),
        },
      }
      if (!discover) flush()
    }
  }
  report.on({ type: "run-start", schema: SCHEMA })
  let project_valid = true
  if (browser_project !== undefined) {
    // Discovery owns no cases: close each runtime and process before reusing its slot.
    await Promise.all(Array.from({ length: lanes }, () => lane(true)))
    project_valid = available_browser_projects.has(browser_project)
    if (!project_valid) {
      const { unknown_browser_project } = await import("../dist/browser-registry.js")
      totals.runtime_errors++
      report.on({ type: "runtime-error", phase: "setup",
        message: unknown_browser_project(browser_project, [...available_browser_projects].sort()) })
    } else {
      for (let index = 0; index < files.length; index++) {
        if (done[index].events.some((e) => e.type === "file-error" || e.type === "runtime-error")) continue
        discovery_output[index] = done[index].said
        done[index] = null
      }
    }
    next = 0
  }
  if (project_valid) await Promise.all(Array.from({ length: lanes }, () => lane()))
  flush()
  try {
    await server?.stop()
  } catch (error) {
    totals.runtime_errors++
    report.on({ type: "runtime-error", phase: "close",
      message: `web server cleanup failed: ${error?.message ?? error}` })
  }
  const duration = performance.now() - began
  report.on({ type: "run-end", schema: SCHEMA, totals, failures, timed_out, duration })
  return { ...totals, failures, timed_out, duration }
}

// Workers never render, so they need nothing about shape or colour.
const flags_for_child = (file) => {
  const out = []
  if (grep) out.push("-g", grep.source)
  // Its own share of the memo, read once by the parent. A worker holds one file, so this
  // is shorter than the pattern -f used to build out of every failed name and put here.
  if (replay) out.push("--only", JSON.stringify(replay.filter((c) => c.file === label(file))))
  if (timeout !== undefined) out.push("-t", String(timeout))
  if (retries !== 0) out.push("--retries", String(retries))
  if (update) out.push("-u")
  // Not for selection — the parent already sent this worker its share as --only — but so
  // the worker knows the run skipped cases and must not treat untouched records as stale.
  if (failed_only) out.push("-f")
  out.push("--new-snapshots", new_snapshots)
  if (module_adapter) out.push("--module-adapter", module_adapter, "--project", project)
  for (const setup of setups) out.push("--setup", setup)
  if (browser_name) out.push("--browser", browser_name)
  if (browser_project) out.push("--browser-project", browser_project)
  if (headed) out.push("--headed")
  return out
}

if (watching) {
  const args = argv.filter((a) => a !== "-w" && a !== "--watch")
  let child, timer, again = false
  const dim = (s) => colored ? `\x1b[2m${s}\x1b[0m` : s
  const start = () => {
    child = spawn(process.execPath, [SELF, ...args],
      { stdio: "inherit", detached: true, env: { ...process.env, [ASKED]: "1" } })
    alive.add(child)
    const mine = child
    child.on("exit", () => {
      alive.delete(mine)
      child = undefined
      if (again) { again = false; start() }
      else console.log("\n  " + dim("waiting for changes… (Ctrl-C to quit)"))
    })
  }
  const kick = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!child) return start()
      again = true
      const stuck = child
      end_group(stuck, "SIGTERM")
      // A spec in a synchronous loop never sees SIGTERM. Insist after a moment.
      setTimeout(() => { if (stuck === child) end_group(stuck, "SIGKILL") }, PIPE_GRACE * 4)
        .unref?.()
    }, 60)
  }
  for (const t of [...targets, "src"]) {
    try { watch(resolvePath(t), { recursive: true }, kick) } catch {}
  }
  start()
} else {
  /** The directories discovery read whole. `bad` ends the run when it cannot read one. */
  const walked = new Set()
  /** What discovery enters or collects by name alone, below a directory it walks. */
  const discoverable = (name) => name !== "node_modules" && !name.startsWith(".")
  const collect = async (target, named) => {
    const path = await realpath(resolvePath(target)).catch(() => resolvePath(target))
    const info = await stat(path).catch(() => null)
    if (!info) {
      // Silence is fine for what we found ourselves, not for what was asked for
      if (named) bad(`cannot read ${target}`)
      return []
    }
    if (info.isFile()) return IS_SPEC.test(path) ? [path] : []
    if (walked.has(path)) return []          // a directory symlink can point back up
    walked.add(path)
    let entries
    try {
      entries = await readdir(path, { withFileTypes: true })
    } catch (e) {
      bad(`cannot read ${relative(process.cwd(), path)}: ${e.message}`)
    }
    const found = await Promise.all(entries
      .filter((e) => discoverable(e.name))
      .map((e) => collect(join(path, e.name), false)))
    return found.flat().sort()
  }

  // The same spec can be named twice, or reached through two directories
  const files = [...new Set((await Promise.all(targets.map((t) => collect(t, true)))).flat())]
  if (files.length === 0) {
    err.line(`no specs found under: ${targets.join(", ")}`)
    process.exit(2)
  }

  /**
   * Whether this run looked for the spec file and it is not there: it is not among what the run
   * collected, the walk read the directory it would be in whole, and nothing between there and
   * it would have stopped the walk from finding it. A spec named on the command line, one in a
   * directory the run did not walk, or one a dot directory hides was never looked for.
   */
  const labels = new Set(files.map(label))
  const vanished = (file) => {
    if (labels.has(file)) return false
    const path = resolvePath(file)
    if (!IS_SPEC.test(path)) return false
    const below = [basename(path)]
    let dir = dirname(path)
    while (!walked.has(dir)) {
      if (dirname(dir) === dir) return false
      below.push(basename(dir))
      dir = dirname(dir)
    }
    if (!below.every(discoverable)) return false
    // It was not collected, so it should not be there. Anything but a clear absence, such as a
    // directory that has since come back as a link to somewhere else, is left as it was.
    try { return statSync(path, { throwIfNoEntry: false }) === undefined } catch { return false }
  }

  if (failed_only) {
    const mine = remembered.filter((c) => labels.has(c.file))
      .map(({ file, path, project }) => project === undefined ? { file, path } : { file, path, project })
    replay = mine.length ? mine : undefined
  }
  // -g still applies — with a memo, both have to want the case.
  if (failed_only && !replay) {
    const why = remembered.length ? "none of the unresolved failures is in the specs collected"
      : "no failures are unresolved"
    console.log("  " + (colored ? "\x1b[2m" : "")
      + why + ". Running everything" + (colored ? "\x1b[0m" : ""))
  }

  open_sink(files)
  const lanes = Math.max(1, Math.min(jobs || availableParallelism(), files.length))
  let server, summary
  try {
    server = await start_web_server(web_server)
  } catch (error) {
    summary = await report_setup_failure(await explain(String(error?.message ?? error)))
  }
  if (!summary) {
    try {
      // A lone file still uses a worker unless -j 1 explicitly disables isolation.
      summary = jobs === 1
        ? await run_serially(files, server)
        : await run_in_parallel(files, lanes, server)
    } finally {
      // The normal paths stop before run-end; this is the exception-path safety net.
      await server?.stop().catch(() => {})
    }
  }

  if (MEMO) {
    // Read again rather than reusing what the run began with: another run in this directory may
    // have written it since, and what this one learned applies to that as well as to its own.
    // One that is there and cannot be read is left as it is, not replaced by what this run knows.
    const held = await read_memo()
    if (held) {
      const gone = new Set(held.map((c) => c.file).filter(vanished))
      await save_memo(MEMO, { version: civetan_version(), cwd: process.cwd(),
        cases: next_memo(held, evidence, summary.failures, gone) })
    }
  }
  // 2 says the run itself did not hold together; 1 says the tests failed.
  const code = summary.file_errors > 0 || summary.runtime_errors > 0 || summary.snapshot_errors > 0 ? 2
    : summary.failed > 0 || summary.hook_errors > 0 ? 1 : 0
  // Drain queued stream writes before exit.
  await new Promise((done) => {
    let left = 2
    const one = () => { if (--left === 0) done() }
    raw_out("", one)
    raw_err("", one)
    setTimeout(done, 2000).unref?.()
  })
  process.exit(code)
}
