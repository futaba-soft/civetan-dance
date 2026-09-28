// Two browser projects on a fake driver: a check for "Save" passes and one for "Missing" fails.
import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

const registrations = ["chromium", "mobile"].map((project) => register_browser_driver(
  create_fake_browser_driver({ assertions: { visible: [{ pass: true }, { pass: false, detail: "missing" }] } }),
  { project, browser: "chromium" },
))

export default () => () => {
  for (const registration of registrations) registration.cancel()
}
