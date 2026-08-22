import { writeFileSync } from "node:fs"

export default () => {
  globalThis.viteSetupRuns = (globalThis.viteSetupRuns ?? 0) + 1
  return () => writeFileSync(new URL("setup-disposed", import.meta.url), "disposed")
}
