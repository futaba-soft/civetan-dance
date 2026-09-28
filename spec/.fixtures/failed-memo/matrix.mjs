import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

// The browser projects PROJECTS names, comma-separated, or one registration without a project
// when it names none. Every browser case fails under them, unless PASSES is set.
const names = (process.env.PROJECTS ?? "").split(",").filter((name) => name)
const registrations = (names.length ? names : [undefined]).map((project) => register_browser_driver(
  create_fake_browser_driver({
    assertions: { visible: [
      process.env.PASSES ? { pass: true } : { pass: false, detail: `${project ?? "default"} failed` },
    ] },
  }),
  project === undefined ? { browser: "chromium" } : { project, browser: "chromium" }))

export default () => () => {
  for (const registration of registrations) registration.cancel()
}
