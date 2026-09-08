import type { Page } from "playwright"
import { own_native_call } from "./browser-playwright.js"
import { start_page_title } from "./native-transitive-bypass-helper.js"

export const transitive_bypass = (page: Page) =>
  own_native_call(() => start_page_title(page))
