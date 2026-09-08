import { after, after_all, be, run, should, subject } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"
import { register_sweeper } from "../../../dist/snapshot.js"

let attempts = 0
let laterCases = 0
let afterHooks = 0
let afterAllHooks = 0
let finalizers = 0
let sweeps = 0
register_sweeper(() => { sweeps++; return { obsolete: 0, dropped: 0 } })
after(() => { afterHooks++ })
after_all(() => { afterAllHooks++ })

const artifactFailure = subject(async () => {
  attempts++
  const execution = current_execution("artifact failure probe")
  await execution.run_attempt({ ordinal: attempts, retry: attempts - 1 }, async (attempt) => {
    attempt.defer(() => { throw new Error("artifact write failed") }, {
      label: "write diagnostic",
      owner: "none",
    })
    attempt.confirm_quiescent()
  })
})
should(artifactFailure, be(undefined))

const later = subject(() => { laterCases++; return true })
should(later, be(true))

const events = []
const summary = await run({
  retries: 2,
  reporter: { on(event) { events.push(event) } },
  finalize: async () => { finalizers++ },
})
const first = events.find((event) => event.type === "case" && event.status === "failed")
process.stdout.write(JSON.stringify({
  attempts,
  laterCases,
  afterHooks,
  afterAllHooks,
  finalizers,
  sweeps,
  recordedAttempts: first?.attempts?.length ?? 1,
  message: first?.failure?.message,
  timedOut: summary.timed_out,
}))
