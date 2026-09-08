import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

const registrations = [
  ["chromium", "artifact-chromium.png"],
  ["mobile", "artifact-mobile.png"],
].map(([project, artifact]) => register_browser_driver(create_fake_browser_driver({
  assertions: { visible: [
    { pass: true },
    { pass: false, detail: `${project} failed` },
  ] },
  artifacts: [{ kind: "screenshot", path: artifact }],
}), {
  project,
  browser: "chromium",
  context_options: {
    viewport: project === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 720 },
  },
}))

export default () => () => {
  for (const registration of registrations) registration.cancel()
}
