import type { Page } from "playwright"

export const start_page_title = (page: Page): Promise<string> => page.title()
