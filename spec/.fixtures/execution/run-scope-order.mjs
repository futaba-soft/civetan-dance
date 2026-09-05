import { after, subject, should, eq, run } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

const quiet = { on() {} }
const order = []
after(() => { order.push("after") })
const scenario = subject(() => {
  current_execution("run resource").run.defer(
    () => { order.push("run cleanup") },
    { label: "run resource" },
  )
  return true
})
should(scenario, eq(true))
await run({
  reporter: quiet,
  finalize: async () => { order.push("finalize") },
})
process.stdout.write(JSON.stringify(order))
