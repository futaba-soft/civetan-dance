import { subject, should, be, run } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"
import { visitor_plan } from "../../../dist/browser-ir.js"
import { allocate_browser_attempt } from "../../../dist/browser-driver.js"
import { create_fake_browser_driver } from "../../../dist/browser-fake.js"

const fake = create_fake_browser_driver({ close_attempts: { 0: { kind: "hang" } } })
const visitor = visitor_plan("Alice")
const scenario = subject(async () => {
  const execution = current_execution("browser scenario")
  const browser = await fake.start_run({}, execution.run)
  return execution.run_attempt({ ordinal: 0, retry: 0 }, async (attempt) => {
    const allocation = await allocate_browser_attempt(browser, [visitor], visitor.page, attempt)
    allocation.settled("passed")
    return true
  })
})
should(scenario, be(undefined))

const events = []
const summary = await run({
  timeout: 40,
  cleanup_timeout: 20,
  reporter: { on(event) { events.push(event) } },
})
const failed = events.find((event) => event.type === "case" && event.status === "failed")
process.stdout.write(JSON.stringify({
  returned: true,
  timedOut: summary.timed_out,
  extras: (failed?.failure?.extras ?? []).map((entry) => `${entry.phase}: ${entry.message}`),
  operations: fake.transcript.map((entry) => entry.op),
  artifactReasons: fake.artifact_reasons,
}))
