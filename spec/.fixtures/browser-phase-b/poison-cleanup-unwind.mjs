import {
  after_owned, describe, eq, given, run, should, subject,
} from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

let givenReleases = 0
let ownedAfters = 0
let cases = 0

describe("cleanup-only unwind", () => {
  const resource = given(() => ({
    [Symbol.asyncDispose]: async () => { givenReleases++ },
  }))
  after_owned("fixture resource", async () => { ownedAfters++ })
  should(subject(async () => {
    cases++
    resource()
    current_execution("poison cleanup fixture").run.poison({
      kind: "owned_call_pending",
      operation: "fixture poison",
    })
    return true
  }), eq(true))
})

const summary = await run({ reporter: { on() {} }, cleanup_timeout: 25 })
process.stdout.write(JSON.stringify({ givenReleases, ownedAfters, cases, timedOut: summary.timed_out }))
