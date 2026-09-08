import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  after, after_all, eq, match_snapshot, run, should, subject,
} from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"
import { register_sweeper } from "../../../dist/snapshot.js"

let attempts = 0
let laterCases = 0
let afterHooks = 0
let afterAllHooks = 0
let finalizers = 0
let baselineSweeps = 0
const events = []

register_sweeper(() => {
  baselineSweeps++
  return { obsolete: 0, dropped: 0 }
})
after(() => { afterHooks++ })
after_all(() => { afterAllHooks++ })

const poison = subject(() => {
  attempts++
  current_execution("phase B poison probe").run.poison({
    kind: "owned_call_pending",
    operation: "phase B poison probe",
  })
  return { attempt: attempts }
})
const snapshotThenFail = {
  ...match_snapshot,
  desc: "record a snapshot and then fail",
  async test(value) {
    await match_snapshot.test(value)
    return { pass: false, actual: value, expected: "forced failure" }
  },
}
should(poison, snapshotThenFail)

const later = subject(() => { laterCases++; return true })
should(later, eq(true))

const summary = await run({
  retries: 2,
  update_snapshots: true,
  reporter: { on(event) { events.push(event) } },
  finalize: async () => { finalizers++ },
})
const cases = events.filter((event) => event.type === "case")
const snapshotPath = fileURLToPath(new URL("./__snapshots__/run-poison.mjs.snap", import.meta.url))
process.stdout.write(JSON.stringify({
  attempts,
  laterCases,
  afterHooks,
  afterAllHooks,
  finalizers,
  baselineSweeps,
  snapshotExists: existsSync(snapshotPath),
  statuses: cases.map((event) => event.status),
  timedOut: summary.timed_out,
}))
