import { before_all, describe, eq, run, should, subject } from "../../../dist/index.js"

let hookCalls = 0
let caseCalls = 0
describe("quarantined suite", () => {
  before_all(() => {
    hookCalls++
    return new Promise(() => {})
  })
  should(subject(() => { caseCalls++; return true }), eq(true))
})

const first = await run({ timeout: 15, cleanup_timeout: 15, reporter: { on() {} } })
let secondError
try {
  await run({ timeout: 15, cleanup_timeout: 15, reporter: { on() {} } })
} catch (error) {
  secondError = error
}

process.stdout.write(JSON.stringify({
  firstTimedOut: first.timed_out,
  hookCalls,
  caseCalls,
  secondError: secondError?.message,
}))
