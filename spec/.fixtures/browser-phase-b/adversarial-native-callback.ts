import type { Page } from "playwright"

export function starts_native_work_in_callback(page: Page): void {
  page.on("dialog", dialog => {
    void dialog.dismiss()
  })
}
