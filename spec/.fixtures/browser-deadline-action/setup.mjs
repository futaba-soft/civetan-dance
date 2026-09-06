import { register_browser_driver } from "civetan-dance/browser"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

// The text assertion answers only once its budget is spent, and reports what it found —
// which is what a real backend does when the page never says what the spec expected.
const registration = register_browser_driver(create_fake_browser_driver({
  assertions: {
    text: [{ pass: false, detail: 'Expected string: "Saved"\nReceived string: "Draft"' }],
    visible: [{ pass: true }, { pass: true }, { pass: true }],
  },
  assertions_take_their_budget: true,
}), { browser: "chromium" })

export default () => () => registration.cancel()
