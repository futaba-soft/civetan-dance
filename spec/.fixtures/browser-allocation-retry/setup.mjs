import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"
import { execution_if_any } from "../../dist/execution.js"

const fake = create_fake_browser_driver({
  assertions: { visible: [{ pass: true }] },
})
let starts = 0
let recovered = false
const driver = {
  contract_version: 5,
  name: "deadline-gated-once",
  validate_configuration: () => {},
  start_run: async (configuration, scope, budget) => {
    starts++
    if (starts === 1) {
      const execution = execution_if_any()
      if (!execution) throw new Error("browser allocation needs an active execution")
      // Return the first run only after the case's one real deadline has fired. A second
      // delay timer would race that one, and would make the retry's own budget part of it.
      await new Promise((resolve) => {
        if (execution.deadline.signal.aborted) resolve()
        else execution.deadline.signal.addEventListener("abort", resolve, { once: true })
      })
      const late = await fake.start_run(configuration, scope, budget)
      return {
        ...late,
        close: async () => {
          await late.close()
          recovered = true
        },
      }
    }
    // This makes the ordering claim observable: a retry beside the late run fails here.
    if (!recovered) throw new Error("retry started before the late browser run was closed")
    return fake.start_run(configuration, scope, budget)
  },
}

const registration = register_browser_driver(driver, {})
export default () => () => registration.cancel()
