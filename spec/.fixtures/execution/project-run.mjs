import { describe, subject, run } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

const identities = []
let flakyRuns = 0
describe("project", () => {
  const flaky = subject(async () => {
    const execution = current_execution("record attempt identity")
    await execution.run_attempt({ ordinal: 7, project: "wrong", retry: 99 }, (attempt) => {
      identities.push(attempt.identity)
    })
    return ++flakyRuns
  })
  flaky("recovers", (n) => { if (n === 1) throw new Error("once") })

  const permanent = subject(() => 1)
  permanent("fails", () => { throw new Error("boom") })
})

const events = []
const summary = await run({ project: "desktop", retries: 1,
                            reporter: { on: (event) => events.push(event) } })
const result = events.find((event) => event.type === "case" && event.name === "fails")
const replayEvents = []
await run({ project: "desktop",
  only: [{ file: "", path: ["project", "fails"], project: "mobile" }],
  reporter: { on: (event) => replayEvents.push(event) },
})
const replay = replayEvents.find((event) => event.type === "case" && event.name === "fails")
console.log(JSON.stringify({ result, failures: summary.failures, identities, replay }))
