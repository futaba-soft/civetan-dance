import {
  by_role,
  create_playwright_driver,
  receive_response,
  register_browser_driver,
  route,
} from '../dist/browser-public.js';

// @ts-expect-error fixture guard: this project must actually enable exact optional properties
const exactOptionalFixtureGuard: { readonly value?: string } = { value: undefined };
void exactOptionalFixtureGuard;

// A strict consumer catches explicit undefined, while runtime validation remains authoritative
// for consumers that do not enable exactOptionalPropertyTypes.
// @ts-expect-error optional means omitted, not an explicitly undefined selector condition
by_role('button', { name: undefined });
// @ts-expect-error an explicitly undefined event condition would weaken what was written
receive_response({ method: undefined });
// @ts-expect-error nested route conditions follow the same omission contract
route({ matching: '**/*', fulfill: { status: undefined } });
// @ts-expect-error effective configuration must omit an unset known field
register_browser_driver(create_playwright_driver(), { headless: undefined });
