// What `--import tsx` does: register a loader before anything else is read.
import { register } from "node:module"
register("./hook.mjs", import.meta.url)
