import { subject, should, be, run } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

// A browser context that will not close is the case this exists for: every other cleanup the
// runner performs is bounded, so an unbounded attempt cleanup would hang the whole run.
const events = []
const collector = { on(e) { events.push(e) } }
const scenario = subject(async () => {
  const execution = current_execution("scenario")
  return execution.run_attempt({ ordinal: 0, retry: 0 }, async (attempt) => {
    attempt.defer(() => new Promise(() => {}), { label: "wedged context" })
    return true
  })
})
should(scenario, be(undefined))
const summary = await run({ timeout: 50, cleanup_timeout: 20, reporter: collector })
const failed = events.find((e) => e.type === "case" && e.status === "failed")
process.stdout.write(JSON.stringify({
  returned: true,
  timedOut: summary.timed_out,
  extras: (failed?.failure?.extras ?? []).map((x) => `${x.phase}: ${x.message}`),
}))
