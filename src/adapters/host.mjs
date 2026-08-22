/** Native resolution capabilities exposed to module adapters. */
import { isAbsolute } from "node:path"
import { pathToFileURL } from "node:url"
import { RESOLVE } from "../reserved.mjs"

const standing_at = (query, specifier, from) => {
  if (!from) throw new Error(`nothing to resolve '${specifier}' from`)
  return `${pathToFileURL(from).href}?${query}=${encodeURIComponent(specifier)}`
}

/** Where node would find `specifier` if it were imported from `from`, or null. */
const resolveNative = async (specifier, from) => isAbsolute(specifier) ? specifier
  : (await import(standing_at(RESOLVE, specifier, from))).at

/** Import from the resolved URL so default exports are preserved. */
const importNative = async (specifier, from) => {
  if (isAbsolute(specifier)) return import(pathToFileURL(specifier).href)
  const at = await resolveNative(specifier, from)
  if (at === null) throw new Error(`cannot find module '${specifier}' from ${from}`)
  return import(at)
}

export const host = Object.freeze({ resolveNative, importNative })
