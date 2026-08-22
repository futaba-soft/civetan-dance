/** Native module runtime: the loader compiles .civet and Node resolves everything else. */
import { once } from "./once.mjs"

export const apiVersion = 1

export const create_native_adapter = async ({ host }) => ({
  resolveModule: (specifier, from) => host.resolveNative(specifier, from),
  importModule: (specifier, from) => host.importNative(specifier, from),
  // Native loading owns no disposable resources.
  close: once(async () => {}),
})
