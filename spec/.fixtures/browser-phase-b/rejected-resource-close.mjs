import { be, run, should, subject } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

let attempts = 0
const scenario = subject(async () => {
  attempts++
  const execution = current_execution("rejected resource close probe")
  await execution.run_attempt({ ordinal: attempts, retry: attempts - 1 }, async (attempt) => {
    attempt.defer_owned(() => ({
      answer: Promise.reject(new Error("context close failed")),
      stopped: new Promise(() => {}),
      request_stop() {},
    }), { label: "close context", resource_id: "context" })
    attempt.confirm_quiescent()
  })
})
should(scenario, be(undefined))

const events = []
const summary = await run({
  cleanup_timeout: 10,
  retries: 2,
  reporter: { on(event) { events.push(event) } },
})
const failed = events.find((event) => event.type === "case" && event.status === "failed")
process.stdout.write(JSON.stringify({
  attempts,
  recordedAttempts: failed?.attempts?.length ?? 1,
  message: failed?.failure?.message,
  timedOut: summary.timed_out,
}))
