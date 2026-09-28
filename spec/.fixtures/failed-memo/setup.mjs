import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

// One browser case under two projects: mobile always fails it, and chromium passes it once
// CHROMIUM_PASSES is set.
const registrations = ["chromium", "mobile"].map((project) => register_browser_driver(
  create_fake_browser_driver({
    assertions: { visible: [
      project === "chromium" && process.env.CHROMIUM_PASSES
        ? { pass: true }
        : { pass: false, detail: `${project} failed` },
    ] },
  }),
  { project, browser: "chromium" }))

export default () => () => {
  for (const registration of registrations) registration.cancel()
}
