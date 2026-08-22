import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import { pathToFileURL } from "node:url"

// Node's default import conditions. `default` is handled separately; bundler-only
// conditions such as `module` are intentionally excluded.
const CONDITIONS = new Set(["node", "import", "node-addons"])

// A condition can explicitly decline an export without invalidating array fallbacks.
const CLOSED = Symbol("closed")

// Export targets must stay inside the package.
const OUTSIDE = new Set(["", ".", "..", "node_modules"])

/** A target as a path inside the package, or undefined when it does not name one. */
const target_of = (target) => {
  if (!target.startsWith("./")) return undefined
  return target.split("/").slice(1).some((segment) => OUTSIDE.has(segment)) ? undefined : target
}

/** Select an export using manifest order. CLOSED blocks a condition but not an array fallback. */
const pick_export = (node) => {
  if (typeof node === "string") return target_of(node)
  if (Array.isArray(node)) {
    for (const fallback of node) {
      const found = pick_export(fallback)
      if (found !== undefined && found !== CLOSED) return found
    }
    return undefined
  }
  if (node === null) return CLOSED
  if (typeof node !== "object") return undefined
  for (const [condition, value] of Object.entries(node)) {
    if (condition !== "default" && !CONDITIONS.has(condition)) continue
    const found = pick_export(value)
    if (found !== undefined) return found
  }
  return undefined
}

/** Return the package's root export. Mixed subpath and condition keys are invalid. */
const main_export = (field) => {
  if (typeof field === "string" || Array.isArray(field)) return pick_export(field)
  if (field === null || typeof field !== "object") return undefined
  const keys = Object.keys(field)
  const subpaths = keys.filter((key) => key.startsWith("."))
  if (subpaths.length === 0) return pick_export(field)
  if (subpaths.length !== keys.length) return undefined
  return "." in field ? pick_export(field["."]) : undefined
}

/** The manifest of an installed package, found the way a bare specifier finds one. */
const installed_at = (project, package_name) => {
  let at = resolve(project)
  for (;;) {
    const candidate = resolve(at, "node_modules", package_name, "package.json")
    if (existsSync(candidate)) return candidate
    const up = dirname(at)
    if (up === at) return undefined
    at = up
  }
}

/** Resolve an installed package's ESM entry and distinguish absence from an invalid entry. */
export const from_project = (project, package_name) => {
  const require = createRequire(resolve(project, "package.json"))
  let package_json
  try {
    package_json = require.resolve(`${package_name}/package.json`)
  } catch {
    // package.json may be hidden by exports, so fall back to walking node_modules.
    package_json = installed_at(project, package_name)
    if (package_json === undefined) {
      throw new Error(`'${package_name}' is not installed in ${project}`)
    }
  }
  const no_entry = (cause) =>
    new Error(`'${package_name}' has no importable entry (${package_json})`, { cause })
  let manifest
  try {
    manifest = require(package_json)
  } catch (error) {
    throw no_entry(error)
  }

  // Do not fall back to legacy fields when exports is present.
  if (manifest.exports != null) {
    const found = main_export(manifest.exports)
    if (typeof found !== "string") throw no_entry(new Error("the manifest exports no entry"))
    return pathToFileURL(resolve(dirname(package_json), found)).href
  }

  // For legacy manifests, prefer an existing `module` file, then use Node resolution.
  if (typeof manifest.module === "string") {
    const at = resolve(dirname(package_json), manifest.module)
    if (existsSync(at)) return pathToFileURL(at).href
  }
  try {
    return pathToFileURL(require.resolve(package_name)).href
  } catch (error) {
    throw no_entry(error)
  }
}
