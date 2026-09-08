import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"
import { create_playwright_driver_token } from "../../dist/browser-playwright-token.js"

const driver = create_fake_browser_driver({
  assertions: { visible: [{ pass: true }, { pass: true }, { pass: true }, { pass: true }] },
})
create_playwright_driver_token(driver)
const registration = register_browser_driver(driver, { browser: "chromium" })

export default () => () => registration.cancel()
