import { register_browser_driver } from '../../dist/browser-registry.js'
import { create_fake_browser_driver } from '../../dist/browser-fake.js'
import { encode_png } from '../../dist/browser-screenshot.js'

const png = [...encode_png({
  width: 1, height: 1, data: Uint8Array.from([10, 20, 30, 255]),
})]

export const register = project => register_browser_driver(
  create_fake_browser_driver({ screenshots: { page: [png, png] } }),
  project === undefined ? {} : { project },
)
