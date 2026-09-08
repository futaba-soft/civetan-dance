import type {
  BrowserDriver,
  BrowserAttemptDriver,
  ComputedBrowserRuntime,
  DriverAssertion,
  RawBrowserRuntime,
} from '../dist/browser-driver.js';
import type { ResourceRef, Target } from '../dist/browser-ir.js';
import { url_pattern } from '../dist/browser-ir.js';
import type { Browser, BrowserContext, Page } from 'playwright';

const assertions: DriverAssertion[] = [
  { kind: 'visible' },
  { kind: 'hidden' },
  { kind: 'text', expected: { kind: 'exact', value: 'Saved' } },
  { kind: 'value', expected: /alice/ },
  { kind: 'count', expected: 3 },
  { kind: 'url', expected: url_pattern('/dashboard') },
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
const version: 5 = driver.contract_version;
void version;

// @ts-expect-error a browser driver cannot advertise another contract version
const incompatibleVersion: BrowserDriver['contract_version'] = 1;
void incompatibleVersion;

declare const attempt: BrowserAttemptDriver;
declare const runtime: RawBrowserRuntime;
const nativeBrowser: Browser = runtime.browser;
const nativeContext: BrowserContext = runtime.context;
const nativePage: Page = runtime.page;
void nativeBrowser;
void nativeContext;
void nativePage;
declare const pageRef: ResourceRef<unknown, 'page'>;
declare const responseRef: ResourceRef<unknown, 'response'>;
declare const downloadRef: ResourceRef<unknown, 'download'>;
declare const target: Target;
const rawSignal: AbortSignal = runtime.signal;
const rawRemaining: number | undefined = runtime.deadline.remaining_ms();
const rawPage: unknown = runtime.get(pageRef);
runtime.bind(pageRef, rawPage);
runtime.defer(() => undefined, { label: 'raw cleanup' });
const rawResolved = runtime.resolve(target);
void rawSignal;
void rawRemaining;
void rawResolved;

runtime.page.goto('/');
attempt.raw_runtime({} as never).context.newPage();

declare const computed: ComputedBrowserRuntime;
const statusRead: Promise<number> = computed.read_resource({ kind: 'response-status', ref: responseRef });
const jsonRead: Promise<unknown> = computed.read_resource({ kind: 'response-json', ref: responseRef });
const filenameRead: Promise<string> = computed.read_resource({ kind: 'download-filename', ref: downloadRef });
const pathRead: Promise<string | null> = computed.read_resource({ kind: 'download-path', ref: downloadRef });
const screenshotRead: Promise<Uint8Array> = computed.screenshot(target);
const actualWrite: Promise<void> = computed.attach({
  kind: 'screenshot', role: 'actual', name: 'checkout', file: 'page.png',
  bytes: Uint8Array.from([1, 2, 3]), mime: 'image/png',
});
const expectedReference: Promise<void> = computed.attach({
  kind: 'screenshot', role: 'expected', name: 'checkout',
  baseline: 'spec/__screenshots__/checkout.png', mime: 'image/png',
});
void statusRead;
void jsonRead;
void filenameRead;
void pathRead;
void screenshotRead;
void actualWrite;
void expectedReference;
// @ts-expect-error produced evidence accepts bytes and a safe filename, not a completed path
computed.attach({ kind: 'screenshot', role: 'actual', path: 'actual.png' });
// @ts-expect-error expected evidence references its baseline and is not copied from bytes
computed.attach({ kind: 'screenshot', role: 'expected', file: 'expected.png', bytes: new Uint8Array() });
// @ts-expect-error a response query requires a response ref
computed.read_resource({ kind: 'response-status', ref: downloadRef });
// @ts-expect-error canonical computation receives no Playwright page
computed.page;
// @ts-expect-error canonical computation cannot access the resource registry directly
computed.get(responseRef);
// @ts-expect-error canonical computation cannot obtain a backend-native resolved target
computed.resolve(target);
