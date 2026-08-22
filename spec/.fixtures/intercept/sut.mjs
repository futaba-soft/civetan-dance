// Name the module to intercept two levels away. This has the same shape as ni's runCli.
import { run } from "./tool.mjs"
export const go = (what) => run("pnpm", ["add", what])
