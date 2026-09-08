import type { Page } from "playwright"
import { own_native_call } from "./browser-playwright.js"

export const all_bypass = (page: Page) =>
  own_native_call(() => Promise.all([page.title(), page.content()]))

export const all_settled_bypass = (page: Page) =>
  own_native_call(() => Promise.allSettled([page.title(), page.content()]))

export const race_bypass = (page: Page) =>
  own_native_call(() => Promise.race([page.title(), page.content()]))

export const any_bypass = (page: Page) =>
  own_native_call(() => Promise.any([page.title(), page.content()]))
