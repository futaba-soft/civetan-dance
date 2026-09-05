import { subject, should, eq, run, reset } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

const quiet = { on() {} }

let timedSignal
const timed = subject(async () => {
  timedSignal = current_execution("timed case").deadline.signal
  await new Promise((resolve) => setTimeout(resolve, 40))
  return true
})
should(timed, eq(true))
const timedSummary = await run({ timeout: 5, reporter: quiet })
const timedAborted = timedSignal?.aborted

reset()

let normalSignal
const normal = subject(() => {
  normalSignal = current_execution("normal case").deadline.signal
  return true
})
should(normal, eq(true))
const normalSummary = await run({ timeout: 100, reporter: quiet })
const normalAborted = normalSignal?.aborted

process.stdout.write(JSON.stringify({
  timedAborted,
  normalAborted,
  timedOut: timedSummary.timed_out,
  normalPassed: normalSummary.passed,
}))
