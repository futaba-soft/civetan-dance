/** Shared Civet configuration and compilation for native and adapter runtimes. */
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import Civet from "@danielx/civet"
import { findConfig, loadConfig } from "@danielx/civet/config"

const { compile } = Civet

// Runtime output is loaded directly, so imports must keep their source extensions.
const forced = { rewriteTsImports: false, rewriteCivetImports: "" }

// Framework sources always use this package's config, not the surrounding project's.
const OWN_CONFIG = fileURLToPath(new URL("../civetconfig.json", import.meta.url))
let own
const framework_options = () => (own ??= loadConfig(OWN_CONFIG)
  .then((c) => ({ config: OWN_CONFIG, parseOptions: { ...c.parseOptions, ...forced } })))

/** Synchronous equivalent of Civet's config search for registerHooks. */
const CONFIG_NAMES = ["civetconfig", "civet.config", "package"]
const CONFIG_EXTENSIONS = [".civet", ".js", ".yaml", ".yml", ".json"]
const CONFIG_DIR = ".config"
const kind_of = (at) => {
  const there = (() => { try { return statSync(at).isFile() } catch { return false } })()
  return there ? at : undefined
}
const find_in_dir_sync = (dir) => {
  let entries
  try { entries = new Set(readdirSync(dir)) } catch { return undefined }
  if (entries.has(CONFIG_DIR)) {
    try {
      if (statSync(join(dir, CONFIG_DIR)).isDirectory()) {
        const found = find_in_dir_sync(join(dir, CONFIG_DIR))
        if (found) return found
      }
    } catch { /* not a directory after all */ }
  }
  for (const name of CONFIG_NAMES) {
    for (const ext of CONFIG_EXTENSIONS) {
      if (name === "package" && (ext === ".civet" || ext === ".js")) continue
      for (const entry of [`.${name}${ext}`, `${name}${ext}`]) {
        if (!entries.has(entry)) continue
        const found = kind_of(join(dir, entry))
        if (found) return found
      }
    }
  }
  return undefined
}
export const find_config_sync = (start) => {
  let curr = start
  let parent = dirname(curr)
  while (curr !== parent) {
    const found = find_in_dir_sync(curr)
    if (found) return found
    curr = parent
    parent = dirname(curr)
  }
  return undefined
}

/** Read JSON config synchronously; return undefined for formats that require async loading. */
export const parse_options_sync = (at) => {
  if (!at) return {}
  if (!at.endsWith(".json")) return undefined
  let json
  try { json = JSON.parse(readFileSync(at, "utf8")) }
  catch (e) { throw new Error(`Error parsing JSON config file ${at}: ${e}`) }
  const data = "civetConfig" in json ? json.civetConfig
    : basename(at).startsWith("package") ? {}
    : json
  return data?.parseOptions ?? {}
}

// A monorepo can hold several dialects below one cwd, so this is resolved from each source
// file rather than once at startup. Cached per directory, and misses are cached too.
const BY_DIRECTORY = new Map()
const BY_CONFIG = new Map()
const SYNC_BY_DIRECTORY = new Map()
const project_options = (path) => {
  const dir = dirname(path)
  let found = BY_DIRECTORY.get(dir)
  if (found) return found
  found = (async () => {
    const at = await findConfig(dir)
    const key = at ?? ""
    let parsed = BY_CONFIG.get(key)
    if (!parsed) {
      parsed = at ? read_config(at).then((c) => c.parseOptions ?? {}) : Promise.resolve({})
      BY_CONFIG.set(key, parsed)
    }
    return { config: at ?? "", parseOptions: { ...(await parsed), ...forced } }
  })()
  BY_DIRECTORY.set(dir, found)
  return found
}

/**
 * Civet reads the project's settings, and a file it cannot parse throws from inside it.
 * The message is the useful part — it names the file and the position — but the stack
 * below it is Civet's own, and points at nothing the reader can act on. Keep the first
 * and drop the second.
 */
const read_config = async (at) => {
  try {
    return await loadConfig(at)
  } catch (e) {
    const why = String(e?.message ?? e).replace(/^Error parsing JSON config file /, "")
    throw new Error(`cannot read the Civet settings in ${why}`, { cause: e })
  }
}

/** Inspect the nearest config for `civetan --init`. */
export const config_state = async (dir) => {
  const at = await findConfig(dir)
  if (!at) return { at: undefined, declared: false, writable: true }
  const held = await read_config(at)
  const in_package = at.endsWith("package.json")
  let nested = false
  if (in_package) {
    // A new config beside package.json would shadow its existing civetConfig.
    try { nested = !!JSON.parse(readFileSync(at, "utf8")).civetConfig } catch { nested = false }
  }
  return {
    at,
    declared: (held?.parseOptions?.operators ?? []).includes("should"),
    // A plain package.json does not prevent creating civetconfig.json beside it.
    writable: in_package,
    /** Whether package.json already contains civetConfig. */
    nested,
  }
}

/** Read civetan settings from the nearest Civet config, cached per directory. */
const SETTINGS = new Map()
export const settings_for = (dir) => {
  let held = SETTINGS.get(dir)
  if (held) return held
  held = (async () => {
    const at = await findConfig(dir)
    if (!at) return {}
    const { civetan } = await read_config(at)
    return civetan ?? {}
  })()
  SETTINGS.set(dir, held)
  return held
}

/** Return compile options synchronously, or undefined when the config must be loaded. */
export const options_for_sync = (path, dialect) => {
  if (dialect === "framework") {
    const parseOptions = parse_options_sync(OWN_CONFIG)
    return parseOptions && { config: OWN_CONFIG, parseOptions: { ...parseOptions, ...forced } }
  }
  const dir = dirname(path)
  if (SYNC_BY_DIRECTORY.has(dir)) return SYNC_BY_DIRECTORY.get(dir)
  const at = find_config_sync(dir)
  const parsed = parse_options_sync(at)
  const answer = parsed && { config: at ?? "", parseOptions: { ...parsed, ...forced } }
  SYNC_BY_DIRECTORY.set(dir, answer)
  return answer
}

export const options_for = (path, dialect) => {
  if (dialect === "framework") return framework_options()
  if (dialect === "project") return project_options(path)
  // Reject unknown dialects instead of falling back to project settings.
  throw new TypeError(`unknown Civet dialect: ${dialect}`)
}

// Resolve from this module so normal and hoisted installations behave the same.
export const CIVET_VERSION = (() => {
  try {
    const at = createRequire(import.meta.url).resolve("@danielx/civet/package.json")
    return JSON.parse(readFileSync(at, "utf8")).version
  } catch { return "unknown" }
})()

/** Hash every input that can change compiled code or source locations. */
export const cache_key = (path, source, options, identity = {}) => {
  const { schema } = identity
  // The cache owner supplies a schema for implementation changes not represented above.
  if (!Number.isSafeInteger(schema)) throw new TypeError("cache_key needs a schema number")
  const civet = identity.civet ?? CIVET_VERSION
  const node = identity.node ?? process.versions.node
  const config = identity.config ?? ""
  return createHash("sha256")
    .update(`${schema}\0${civet}\0${node}\0${config}\0${path}\0${JSON.stringify(options)}\0${source}`)
    .digest("hex")
}

/** Compile synchronously after the caller has resolved parse options. */
export const compile_civet_sync = ({ path, source, parseOptions, js = false }) => {
  const { code, sourceMap } = compile(source, {
    filename: path, sourceMap: true, parseOptions, sync: true, js,
  })
  return { code, map: sourceMap }
}

/**
 * Read a project's source into Civet's tree with the settings it is compiled with, and so with
 * the positions its compiled code maps back to. The settings are found once; each read is sync.
 */
export const civet_reader = async (path) => {
  const { parseOptions } = await options_for(path, "project")
  return (source) => compile(source, { filename: path, ast: true, sync: true, parseOptions })
}

export const compile_civet = async ({ path, source, dialect, js = false }) => {
  const { config, parseOptions } = await options_for(path, dialect)
  // Keep TypeScript and JSX for the next stage. Native mode strips types; Vite transforms
  // both. Civet's JavaScript mode would reject `using`, which supported runtimes execute.
  const { code, sourceMap } = await compile(source, {
    filename: path, sourceMap: true, parseOptions, js,
  })
  return { code, map: sourceMap, config, parseOptions }
}
