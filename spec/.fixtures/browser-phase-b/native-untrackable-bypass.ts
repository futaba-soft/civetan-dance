import type { Page } from "playwright"
import { own_native_call } from "./browser-playwright.js"
declare const opaque_start: any

export const untrackable_bypass = (page: Page) =>
  own_native_call(() => opaque_start(page))
