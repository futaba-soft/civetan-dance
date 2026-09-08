import type { Page } from "playwright"
import { own_native_call } from "./browser-playwright.js"

export const multiple_start_bypass = (page: Page) => own_native_call(async () => {
  const title = page.title()
  const content = page.content()
  return `${await title}${await content}`
})
