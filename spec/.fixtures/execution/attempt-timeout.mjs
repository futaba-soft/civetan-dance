import { subject, should, be, run } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

const quiet = { on() {} }
let cleaned = false
let abortedDuringCleanup = false
const scenario = subject(async () => {
  const execution = current_execution("scenario")
  return execution.run_attempt({ ordinal: 0, retry: 0 }, async (attempt) => {
    attempt.defer(() => {
      cleaned = true
      abortedDuringCleanup = attempt.deadline.signal.aborted
    }, { label: "attempt" })
    await new Promise((resolve) => setTimeout(resolve, 40))
    return true
  })
})
should(scenario, be(undefined))
const summary = await run({ timeout: 5, reporter: quiet })
process.stdout.write(JSON.stringify({ cleaned, abortedDuringCleanup, timedOut: summary.timed_out }))
