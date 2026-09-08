import { register_browser_driver } from "../../dist/browser-registry.js"
import { create_fake_browser_driver } from "../../dist/browser-fake.js"

const PNG = [137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,13,73,68,65,84,120,156,99,224,18,145,251,15,0,1,164,1,60,147,139,14,183,0,0,0,0,73,69,78,68,174,66,96,130]
const registration = register_browser_driver(create_fake_browser_driver({
  screenshots: { page: [PNG, PNG, PNG, PNG, PNG, PNG, PNG, PNG] },
}), { browser: "chromium" })

export default () => () => registration.cancel()
