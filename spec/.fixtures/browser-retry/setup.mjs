import { register_browser_driver } from "civetan-dance/browser"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

const registration = register_browser_driver(create_fake_browser_driver({
  assertions: { visible: [{ pass: true }, { pass: true }, { pass: true }, { pass: true }] },
}), { browser: "chromium" })

export default () => () => registration.cancel()
