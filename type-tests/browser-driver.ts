import type {
  BrowserDriver,
  BrowserAttemptDriver,
  DriverAssertion,
  RawBrowserRuntime,
} from '../dist/browser-driver.js';

const assertions: DriverAssertion[] = [
  { kind: 'visible' },
  { kind: 'hidden' },
  { kind: 'text', expected: { kind: 'exact', value: 'Saved' } },
  { kind: 'value', expected: /alice/ },
  { kind: 'count', expected: 3 },
  { kind: 'url', expected: '/dashboard' },
  { kind: 'title', expected: /Checkout/ },
  { kind: 'checked', expected: true },
  { kind: 'enabled', expected: false },
  { kind: 'aria-snapshot', expected: '- button "Save"' },
];
void assertions;

// @ts-expect-error DriverAssertion is closed; new Playwright calls cross the raw boundary
const unknownAssertion: DriverAssertion = { kind: 'custom-playwright-assertion', expected: true };
void unknownAssertion;

declare const driver: BrowserDriver;
const version: 1 = driver.contract_version;
void version;

// @ts-expect-error a browser driver cannot advertise another contract version
const incompatibleVersion: BrowserDriver['contract_version'] = 2;
void incompatibleVersion;

declare const attempt: BrowserAttemptDriver;
declare const runtime: RawBrowserRuntime;
const opaquePage: unknown = runtime.page;
void opaquePage;

// @ts-expect-error core declarations deliberately expose no Playwright page methods
runtime.page.goto('/');
// @ts-expect-error driver implementations must narrow their own native values
attempt.raw_runtime({} as never).context.newPage();
