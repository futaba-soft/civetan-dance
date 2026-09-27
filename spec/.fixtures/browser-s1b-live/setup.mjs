import { fileURLToPath } from "node:url";
import { create_playwright_driver, register_browser_driver } from "civetan-dance/browser";
const registration = register_browser_driver(create_playwright_driver(), {
  artifacts: fileURLToPath(new URL("./artifacts", import.meta.url)), trace: "off", aria_snapshot: "off", context_options: { viewport: { width: 80, height: 60 } },
});
export default () => () => registration.cancel();
