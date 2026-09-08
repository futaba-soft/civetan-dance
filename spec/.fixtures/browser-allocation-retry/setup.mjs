import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

const fake = create_fake_browser_driver({
  assertions: { visible: [{ pass: true }] },
})
let starts = 0
const driver = {
  contract_version: 5,
  name: "delayed-once",
  validate_configuration: () => {},
  start_run: async (configuration, scope, budget) => {
    starts++
    if (starts === 1) await new Promise((resolve) => setTimeout(resolve, 20))
    return fake.start_run(configuration, scope, budget)
  },
}

const registration = register_browser_driver(driver, {})
export default () => () => registration.cancel()
