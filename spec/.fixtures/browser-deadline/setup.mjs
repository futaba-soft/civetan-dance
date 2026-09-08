import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"
import { create_playwright_driver_token } from "../../dist/browser-playwright-token.js"

// The text assertion answers only once its budget is spent, and reports what it found —
// which is what a real backend does when the page never says what the spec expected.
const driver = create_fake_browser_driver({
  assertions: {
    text: [{ pass: false, detail: 'Expected string: "Saved"\nReceived string: "Draft"' }],
    visible: [{ pass: true }, { pass: true }, { pass: true }],
  },
  assertions_take_their_budget: true,
})
create_playwright_driver_token(driver)
const registration = register_browser_driver(driver, { browser: "chromium" })

export default () => () => registration.cancel()
