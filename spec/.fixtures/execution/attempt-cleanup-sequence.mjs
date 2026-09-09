import { subject, should, be, run } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

// Each entry gets the limit, so two of them together must exceed it while neither does
// alone. That relation is the claim; the wait is ten times the slack a loaded run needs.
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const order = []
const quiet = { on() {} }
const scenario = subject(async () => {
  const execution = current_execution("scenario")
  return execution.run_attempt({ ordinal: 0, retry: 0 }, async (attempt) => {
    attempt.defer(async () => { await delay(150); order.push("older") }, { label: "older" })
    attempt.defer(async () => { await delay(150); order.push("newer") }, { label: "newer" })
    await new Promise(() => {})
  })
})
should(scenario, be(undefined))
await run({
  timeout: 5,
  cleanup_timeout: 200,
  reporter: quiet,
  finalize: async () => { order.push("finalize") },
})
process.stdout.write(JSON.stringify(order))
