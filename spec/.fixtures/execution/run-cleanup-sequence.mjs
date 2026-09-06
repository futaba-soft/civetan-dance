import { subject, should, eq, run } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const order = []
const events = []
const scenario = subject(() => {
  const scope = current_execution("scenario").run
  scope.defer(async () => { await delay(15); order.push("older") }, { label: "older" })
  scope.defer(async () => { await delay(15); order.push("newer") }, { label: "newer" })
  return true
})
should(scenario, eq(true))
const summary = await run({
  cleanup_timeout: 20,
  reporter: { on(event) { events.push(event) } },
  finalize: async () => { order.push("finalize") },
})
process.stdout.write(JSON.stringify({
  order,
  runtimeErrors: summary.runtime_errors,
  closeErrors: events.filter((event) => event.type === "runtime-error" && event.phase === "close").length,
}))
