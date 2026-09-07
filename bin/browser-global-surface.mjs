// `status` is a DOM global typed as a string. Redeclaring it as the browser target factory
// makes the globals entry impossible to consume with Playwright's required DOM declarations.
const OMITTED_BROWSER_GLOBALS = new Set(["status"])

export const browser_global_values = (api) => Object.fromEntries(
  Object.entries(api).filter(([name]) => !OMITTED_BROWSER_GLOBALS.has(name))
)

export const browser_global_names = (api) => Object.keys(browser_global_values(api)).sort()
