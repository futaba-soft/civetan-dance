// The same driver as setup-both.mjs, with the mobile project taken out of the registration.
import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

const registration = register_browser_driver(
  create_fake_browser_driver({ assertions: { visible: [{ pass: true }, { pass: false, detail: "missing" }] } }),
  { project: "chromium", browser: "chromium" },
)

export default () => () => registration.cancel()
