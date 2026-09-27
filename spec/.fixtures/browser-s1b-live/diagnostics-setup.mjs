import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { create_playwright_run_driver } from "../../dist/browser-playwright.js";
import { register_browser_driver } from "../../dist/browser-registry.js";
const paths = ['http', 'https', 'ws', 'wss', 'ftp', 'file', 'HTTPS'].flatMap(scheme => [
  `${scheme}://example.test\\folder@token/a`,
  `${scheme}://path:secret@example.test\\folder@token/a`,
  `${scheme}://\\leading:secret@example.test\\folder@token/a`,
]).join(' ');
const message = 'first https://alice:secret@example.test/a second http://bob:password@example.test/b adjacent https://carol:hidden@example.test/c,https://dave:private@example.test/d ' + `"http://u:pa'ss@example.test/apostrophe" "https:v:se'cret@example.test/fallback" ` + paths + ' ' + 'あ😀'.repeat(1100);
const browser = await chromium.launch({ headless: true });
const context = browser.newContext.bind(browser);
browser.newContext = async (...args) => {
  const native = await context(...args);
  const newPage = native.newPage.bind(native);
  native.newPage = async (...args) => {
    const page = await newPage(...args);
    page.goto = async () => { throw new Error(message); };
    return page;
  };
  const close = native.close.bind(native);
  native.close = async () => { await close(); throw new Error(message); };
  return native;
};
const registration = register_browser_driver({
  name: 'playwright', contract_version: 5, validate_configuration() {},
  start_run: async () => create_playwright_run_driver(browser, () => ({
    toHaveTitle: async () => { throw new Error(message); }
  }), { artifacts: fileURLToPath(new URL('./artifacts', import.meta.url)), trace: 'off', aria_snapshot: 'off' }),
}, { artifacts: fileURLToPath(new URL('./artifacts', import.meta.url)), trace: 'off', aria_snapshot: 'off' });
export default () => async () => { registration.cancel(); await browser.close(); };
