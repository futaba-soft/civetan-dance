// Read a builtin without ever sending the plan for which modules to intercept.
// A builtin cannot be in the plan, so do not wait for it — otherwise civetan's own module
// would wait for the plan while reading a builtin to build that plan.
import { register } from "node:module"
import { MessageChannel } from "node:worker_threads"

const { port1, port2 } = new MessageChannel()
port1.unref()
register(new URL("../../../dist/loader.js", import.meta.url),
  { parentURL: import.meta.url, data: { port: port2 }, transferList: [port2] })

const { serialize } = await import("node:v8")
console.log(JSON.stringify({ builtin: typeof serialize }))
