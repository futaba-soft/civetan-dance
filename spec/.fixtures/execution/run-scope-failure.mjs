import { subject, should, eq, run } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

const events = []
const reporter = { on(event) { events.push(event) } }
const scenario = subject(() => {
  current_execution("run resource").run.defer(
    () => { throw new Error("close failed") },
    { label: "browser session" },
  )
  return true
})
should(scenario, eq(true))
const summary = await run({ reporter })
const failure = events.find((event) => event.type === "runtime-error")
process.stdout.write(JSON.stringify({
  runtimeErrors: summary.runtime_errors,
  phase: failure?.phase,
  message: failure?.message,
}))
