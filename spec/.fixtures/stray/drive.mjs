// Drive programmatic run() in one process to see whether **work abandoned by timeout** can
// add definitions after run. The CLI calls run() only once, so this only happens here.
import { register } from "node:module"

register(new URL("../../../dist/loader.js", import.meta.url), { parentURL: import.meta.url })
const { describe, subject, run, reset, cases_registered } =
  await import(new URL("../../../dist/index.js", import.meta.url).href)

let stray_ran = false
let stray_said = "not run yet"
let stray_reset_said = "not run yet"

describe("suite that times out", () => {
  const it = subject(async () => {
    // Wake after run ends. This is the "abandoned work".
    setTimeout(() => {
      stray_ran = true
      try {
        describe.only("suite added later", () => {
          const inner = subject(() => 1)
          inner("add one case", () => {})
        })
        stray_said = "accepted"
      } catch (e) {
        stray_said = e.message
      }
      // Resetting the tree has the same issue: it deletes what the next run is collecting.
      try {
        reset()
        stray_reset_said = "accepted"
      } catch (e) {
        stray_reset_said = e.message
      }
    }, 60)
    await new Promise(() => {})
  })
  it("never finishes", () => {})
})

const before = cases_registered()
const summary = await run({ timeout: 20, reporter: { on: () => {} } })
const after_run = cases_registered()
await new Promise((r) => setTimeout(r, 250))

const after_stray = cases_registered()

// If abandoned work got `describe.only` through, `has_only` is set and this case ends
// unselected. It also checks that collecting again after `run` is the right call.
describe("suite written after run", () => {
  const it = subject(() => 1)
  it("runs", () => {})
})
// The timed-out suite remains in the tree, so the second run selects only the new one.
// If `has_only` is still set, grep still excludes anything that is not `only`.
const second = await run({ timeout: 20, grep: /suite written after run/,
                          reporter: { on: () => {} } })

console.log(JSON.stringify({
  stray_ran,
  stray_said,
  stray_reset_said,
  registered: { before, after_run, after_stray },
  failed: summary.failed,
  second: { passed: second.passed, failed: second.failed, skipped: second.skipped },
}))
