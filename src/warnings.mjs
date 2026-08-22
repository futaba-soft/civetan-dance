import { closeSync, openSync, unlinkSync, writeSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

let installed = false

export const install_module_warning = () => {
  // The CLI and the loader both call this, and in one process that is one installation.
  if (installed) return
  installed = true
  // Workers share one lock. A civetan process started by a spec creates its own.
  const inherited = process.env.CIVETAN_WORKER
    ? process.env.CIVETAN_MODULE_WARNING_LOCK
    : undefined
  const lock = inherited ?? join(tmpdir(), `civetan-module-warning-${process.pid}-${Date.now()}`)
  if (!inherited) {
    process.env.CIVETAN_MODULE_WARNING_LOCK = lock
    process.on("exit", () => { try { unlinkSync(lock) } catch {} })
  }
  const emit = process.emitWarning.bind(process)
  process.emitWarning = (warning, ...args) => {
    // Suppress warnings caused by civetan's own type stripping and de-duplicate Node's
    // typeless-package warning across workers.
    const kind = args.find((x) => typeof x === "string")
    if (kind === "ExperimentalWarning" && /stripTypeScriptTypes/.test(String(warning))) return
    const options = args.find((x) => x && typeof x === "object")
    if (options?.code !== "MODULE_TYPELESS_PACKAGE_JSON") return emit(warning, ...args)
    try {
      closeSync(openSync(lock, "wx"))
      const match = /add "type": "module" to (.+?package\.json)\./.exec(String(warning))
      writeSync(2, `[civetan] ${(match?.[1] ?? "package.json")} should set "type": "module"; `
        + "the TypeScript under test is loaded as native ESM\n")
    } catch { /* another process already said it */ }
  }
}
