// civetan and user code deliberately use separate Civet configs.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { pathToFileURL, fileURLToPath } from "node:url"
import Civet from "@danielx/civet"
import { CIVET_VERSION, cache_key, compile_civet, compile_civet_sync, options_for,
  options_for_sync } from "./civet.mjs"
import { install_module_warning } from "./warnings.mjs"

install_module_warning()

const { SourceMap } = Civet

// Remove embedded maps before composing them.
const SOURCE_MAP_COMMENT = /\n?\/\/# sourceMappingURL=[^\n]*/g

/** Strip types while preserving source positions when Node supports the syntax. */
const strip_types = (code, url, map) => {
  try {
    return stripTypeScriptTypes(code, { mode: "strip" })
  } catch (error) {
    if (error?.code !== "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX") throw error
    const moved = stripTypeScriptTypes(code, { mode: "transform", sourceMap: true, sourceUrl: url })
    return SourceMap.remap(moved, map, url).replace(SOURCE_MAP_COMMENT, "")
  }
}
const baseURL = pathToFileURL(process.cwd() + "/").href
const isCivet = /\.civet(?:$|[?#])/

// Which dialect a file is written in: civetan's own sources are under here.
const HOME = new URL("./", import.meta.url).href
/** ?civetan-resolve=X — `at`: where X resolves to from here, or null if it does not */
export { RESOLVE, ORIGINAL } from "./reserved.mjs"
import { RESOLVE, ORIGINAL } from "./reserved.mjs"
// The query gives the original module a distinct identity from its wrapper.
const bare = (url) => url.slice(0, url.length - ORIGINAL.length - 1)
const asks_for_original = (url) => url.endsWith(`?${ORIGINAL}`)

/** Interception plan sent to off-thread loader hooks. */
// URLs are known before their export names, so readiness is tracked in two phases.
let listed = new Set()
let names = new Map()
let list_told
let names_told
const list_arrived = new Promise((resolve) => { list_told = resolve })
const names_arrived = new Promise((resolve) => { names_told = resolve })
export const initialize = (data) => {
  const port = data?.port
  if (!port) { list_told(); return names_told() }
  port.on("message", (message) => {
    if (message.kind === "list") { listed = new Set(message.urls); return list_told() }
    names = new Map(message.names.map((e) => [e.url, e.names]))
    names_told()
  })
}

/** Set the interception plan directly for in-thread hooks. */
export const set_interceptions = (urls) => { listed = new Set(urls); list_told() }
export const set_interception_names = (told) => {
  names = new Map(told.map((e) => [e.url, e.names]))
  names_told()
}

/** Share hook logic between asynchronous and synchronous registration APIs. */
const when = (v, then) => (v && typeof v.then === "function" ? v.then(then) : then(v))
const attempt = (make, then, rescue) => {
  let v
  try { v = make() } catch (e) { return rescue(e) }
  return v && typeof v.then === "function" ? v.then(then, rescue) : then(v)
}

const OFF_THREAD = {
  list: () => list_arrived.then(() => listed),
  names: () => names_arrived.then(() => names),
  options: (path, dialect) => options_for(path, dialect),
  compile: (path, source, dialect) => compile_civet({ path, source, dialect }),
  compile_js: (path, source, dialect) => compile_civet({ path, source, dialect, js: true }),
}
const IN_THREAD = {
  list: () => listed,
  names: () => names,
  options: (path, dialect) => {
    const found = options_for_sync(path, dialect)
    if (found) return found
    // In-thread hooks cannot evaluate a code-based config discovered below the start directory.
    throw new Error(`the Civet config for ${path} has to be run to be read, and civetan`
      + " chose the hooks that cannot run one. Write it as JSON, or move it to or above the"
      + " directory civetan is started in, where it is seen before the choice is made")
  },
  compile: (path, source, dialect) =>
    compile_civet_sync({ path, source, parseOptions: IN_THREAD.options(path, dialect).parseOptions }),
  compile_js: (path, source, dialect) =>
    compile_civet_sync({
      path, source, parseOptions: IN_THREAD.options(path, dialect).parseOptions, js: true,
    }),
}

const INTERCEPT = new URL("./intercept.civet", import.meta.url).href

/** Build a wrapper whose function exports can be intercepted at call time. */
const wrapper_for = (url, names) => {
  const locals = names.map((name, i) =>
    `const _${i} = wrap_export(AT, original, ${JSON.stringify(name)})`)
  const exports = names.map((name, i) => `_${i} as ${JSON.stringify(name)}`)
  return `import * as original from ${JSON.stringify(`${url}?${ORIGINAL}`)}\n`
    + `import { wrap_export, note_original } from ${JSON.stringify(INTERCEPT)}\n`
    + `const AT = ${JSON.stringify(url)}\n`
    + `note_original(AT, original)\n`
    + `${locals.join("\n")}\n`
    + `export { ${exports.join(", ")} }\n`
}
const dialect_of = (url) => url.startsWith(HOME) ? "framework" : "project"
/** Only a file can be built differently: everything the plan names is one. */
const is_file = (url) => url.startsWith("file:")

// Bump whenever this loader changes the compiled module representation.
const CACHE_SCHEMA = 4

// Cache civetan's output only; later loader hooks are not represented in the cache key.
const CACHE = (() => {
  // Not knowing which Civet compiled an entry means not knowing whether it is still good.
  if (CIVET_VERSION === "unknown") return undefined
  const pkg = fileURLToPath(new URL("../", import.meta.url))
  for (const modules of [`${pkg}node_modules/`, `${pkg}../`]) {
    if (!existsSync(modules)) continue
    try {
      const dir = `${modules}.cache/civetan/`
      mkdirSync(dir, { recursive: true })
      return dir
    } catch { /* read-only install: carry on without a cache */ }
  }
  return undefined
})()

// Publish cache entries atomically because workers may compile the same source concurrently.
let serial = 0
const publish = (at, source) => {
  const writing = `${at}.writing-${process.pid}-${serial++}`
  try {
    writeFileSync(writing, source)
    renameSync(writing, at)
  } catch {
    // A cache is an optimisation, and a failed one costs a recompile rather than a run.
    try { rmSync(writing, { force: true }) } catch { /* nothing to do about it */ }
  }
}

/** Restore cached code and source-map mappings; invalid entries are cache misses. */
const restore = (at, source, path) => {
  if (!existsSync(at)) return undefined
  try {
    const kept = JSON.parse(readFileSync(at, "utf8"))
    if (typeof kept?.source !== "string" || typeof kept?.mappings !== "string") return undefined
    const map = new SourceMap(source, path)
    map.lines = SourceMap.parseWithLines({ mappings: kept.mappings }).lines
    return { code: kept.source, map }
  } catch { return undefined }
}

// A load hook may answer with a string or with bytes. Composing maps needs the text.
const text_of = (source) =>
  typeof source === "string" ? source : Buffer.from(source).toString("utf8")

// After Node resolution fails, try common relative TypeScript/Civet spellings. Preserve
// explicit module formats and leave aliases or bundler resolution to an external loader.
const ENDINGS = [".civet", ".ts", "/index.civet", "/index.ts"]
const REWRITE = [[/\.js$/, ".ts"], [/\.mjs$/, ".mts"], [/\.cjs$/, ".cts"]]

/** The two ways Node says "the file you named is not there" */
const not_found = (e) =>
  e?.code === "ERR_MODULE_NOT_FOUND" || e?.code === "ERR_UNSUPPORTED_DIR_IMPORT"

// "." and ".." are relative too, and name a directory the way a trailing slash does.
const RELATIVE = /^\.\.?(\/|$)/
const also_try = (specifier) => {
  if (!RELATIVE.test(specifier)) return []
  // A query or fragment is part of the module's identity, so it has to survive the rewrite.
  const [, path, suffix] = /^([^?#]*)(.*)$/.exec(specifier)
  for (const [from, to] of REWRITE) {
    if (from.test(path)) return [path.replace(from, to) + suffix]
  }
  if (path === "." || path === ".." || path.endsWith("/")) {
    const dir = path.replace(/\/$/, "")
    return [`${dir}/index.civet${suffix}`, `${dir}/index.ts${suffix}`]
  }
  // Only a specifier with no extension at all; "./v1.2/x" has no dot in its last segment.
  if (/\.[^./]*$/.test(path)) return []
  return ENDINGS.map((e) => path + e + suffix)
}

/** The file a .civet URL names, with any query or fragment set aside */
const on_disk = (url) => {
  const at = new URL(url)
  at.search = ""
  at.hash = ""
  try { return existsSync(fileURLToPath(at)) } catch { return false }
}

const resolver = (how) => {
  const resolve = (specifier, context, next) => {
  const { parentURL = baseURL } = context
  // The reserved query addresses an intercepted module's original implementation.
  if (asks_for_original(specifier)) return { shortCircuit: true, url: specifier }
  // Imports from an original module stay in the original graph instead of reaching wrappers.
  if (asks_for_original(parentURL)) {
    return when(next(specifier, { ...context, parentURL: bare(parentURL) }), (resolved) => {
      // Only file URLs can appear in the interception plan.
      if (!is_file(resolved.url)) return resolved
      return when(how.list(), (plan) => plan.has(resolved.url)
        ? { ...resolved, shortCircuit: true, url: `${resolved.url}?${ORIGINAL}` }
        : resolved)
    })
  }
  if (isCivet.test(specifier)) {
    const url = new URL(specifier, parentURL).href
    // Short-circuit only existing files so Node retains useful resolution errors.
    if (on_disk(url)) return { shortCircuit: true, format: "civet", url }
  }
  // Bare specifiers such as "civetan-dance" can also resolve to .civet files.
  return attempt(() => next(specifier, context), (resolved) => landed(resolved, context),
    (e) => {
      if (!not_found(e)) throw e
      // Only "not there" means "try the next ending". Anything else is worth seeing.
      const tried = also_try(specifier)
      const step = (i) => {
        if (i >= tried.length) throw e
        return attempt(() => resolve(tried[i], context, next), (r) => r,
          (miss) => { if (!not_found(miss)) throw miss; return step(i + 1) })
      }
      return step(0)
    })
  }
  return resolve
}

const landed = (resolved, context) => {
  if (isCivet.test(resolved.url)) return { ...resolved, shortCircuit: true, format: "civet" }
  // Add Node's JSON attribute after resolution, including package exports that resolve to JSON.
  if (context.importAttributes?.type === undefined
      && new URL(resolved.url).pathname.endsWith(".json")) {
    return { ...resolved, importAttributes: { ...resolved.importAttributes, type: "json" } }
  }
  return resolved
}

const loader = (how) => (url, context, next) => {
  if (asks_for_original(url)) {
    const at = bare(url)
    return next(at, { ...context, format: isCivet.test(at) ? "civet" : context.format })
  }
  // Resolve the probe from the spec's URL so nearby dependencies are visible.
  const asking = context.format === "civet" ? new URL(url).searchParams : undefined
  // Answer probes before waiting for the plan because probe results are used to build it.
  const named = asking?.get(RESOLVE) ?? null
  if (named !== null) {
    return { format: "module", shortCircuit: true, responseURL: url, source:
      `let at = null\ntry { at = import.meta.resolve(${JSON.stringify(named)}) } catch {}\n`
      + "export { at }\n" }
  }
  // Framework modules and non-file URLs cannot be intercepted and must not wait for the plan.
  const built = () => {
    if (context.format !== "civet") return next(url, context)
    const path = fileURLToPath(url)
    const source = readFileSync(path, "utf8")
    const dialect = dialect_of(url)
    // The next loader receives TypeScript/JSX under a synthetic .tsx URL.
    const transpiled = url + ".tsx"

    // Hand what civetan made to whatever loads after it, then put the positions back.
    const forward = ({ code, map }) =>
      when(next(transpiled, { ...context, format: "module", source: code }), (result) => {
        // Restore only the synthetic URL; preserve redirects chosen by later hooks.
        const named = result.responseURL ?? transpiled
        result.responseURL = named === transpiled ? url : named
        // A hook may answer with bytes; the map is composed over text.
        result.source = SourceMap.remap(text_of(result.source), map, url)
        return result
      })

    return when(how.options(path, dialect), ({ config, parseOptions }) => {
      const at = CACHE
        && `${CACHE}${cache_key(path, source, parseOptions, { config, schema: CACHE_SCHEMA })}.json`
      const kept = at && restore(at, source, path)
      if (kept) return forward(kept)
      return when(how.compile(path, source, dialect), ({ code, map }) => {
        const publish_and_forward = (built) => {
          // Cache before `forward`, which mutates the map while composing later transforms.
          if (at) publish(at, JSON.stringify({
            source: built.code, mappings: built.map.json(url).mappings,
          }))
          return forward(built)
        }
        return attempt(
          () => ({ code: strip_types(code, url, map), map }),
          publish_and_forward,
          (error) => {
            // Supported Node releases differ on whether transform mode is available. Detect
            // the capability instead of the version: only syntax rejected by strip mode is
            // recompiled, while native `using` stays on the position-preserving strip path.
            if (error?.code !== "ERR_INVALID_ARG_VALUE") throw error
            return when(how.compile_js(path, source, dialect), publish_and_forward)
          },
        )
      })
    })
  }
  if (!is_file(url) || dialect_of(url) === "framework") return built()
  return when(how.list(), (plan) => {
    if (!plan.has(url)) return built()
    return when(how.names(), (told) => {
      const exports = told.get(url)
      if (!exports) return built()
      return { format: "module", shortCircuit: true, responseURL: url,
               source: wrapper_for(url, exports) }
    })
  })
}

/** Off-thread hooks, as `register` wants them: everything they answer with is a promise. */
export const resolve = async (specifier, context, next) => resolver(OFF_THREAD)(specifier, context, next)
export const load = async (url, context, next) => loader(OFF_THREAD)(url, context, next)

/** In-thread hooks, as `registerHooks` wants them: values, and no waiting anywhere. */
export const hooks = {
  resolve: resolver(IN_THREAD),
  load: loader(IN_THREAD),
}
