import { register_browser_driver } from '../../dist/browser-registry.js'
import { create_fake_browser_driver } from '../../dist/browser-fake.js'
export const register = (project, pass = true) => register_browser_driver(
  create_fake_browser_driver({ assertions: { visible: [{ pass, detail: 'wrong registration' }] } }),
  project === undefined ? {} : { project },
)
