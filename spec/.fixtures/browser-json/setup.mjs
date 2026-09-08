import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"
import { identify_browser_resource } from "../../dist/browser-driver.js"

// Keyed by the action's own words, which is how the fake is scripted.
// A resource says what kind it is; the registry refuses one that does not.
const captured = identify_browser_resource({
  url: () => "http://example.test/api/save",
  status: () => 200,
  json: async () => ({ saved: true, id: 7 }),
}, "response")
const registration = register_browser_driver(create_fake_browser_driver({
  captures: { 'capture response as save from click button "Save"': { value: captured } },
  resource_reads: { 'response-json|save': [{ saved: true, id: 7 }] },
}), { browser: "chromium" })

export default () => () => registration.cancel()
