// The names a spec's own helpers need. A table of steps is the ordinary reason to write one of
// these down, and until these were exported the only way to say it was surgery on Visitor.
import {
  browse,
  by_role,
  button,
  advance_time,
  capture_download,
  capture_popup,
  click,
  create_playwright_driver,
  register_browser_driver,
  route,
  freeze_time,
  filtered,
  frame_ref,
  iframe,
  log_console,
  match_screenshot,
  never as never_event,
  open_popup,
  raise_page_error,
  raw_playwright_action,
  receive_response,
  response_ref,
  download,
  download_ref,
  page_ref,
  request_ref,
  resume_time,
  send_request,
  show,
  textbox,
  visit,
  visitor_context,
  websocket_ref,
  worker_ref,
  within,
  within_frame,
  within_time,
  type Action,
  type Expectation,
  type Scenario,
  type Target,
  type PlaywrightConfiguration,
  type ScreenshotOptions,
  type ResourceRef,
  type PageRef,
  type FrameRef,
  type ResponseRef,
  type RequestRef,
  type DownloadRef,
  type WebSocketRef,
  type WorkerRef,
  type BrowserDriver,
  type BrowserDriverRegistrationHandle,
  type RawBrowserRuntime,
  type RawActionBody,
  type RawExpectationBody,
} from '../dist/browser-public.js';
import type {
  BrowserContextOptions, Download, Frame, LaunchOptions, Page, Request, Response,
  WebSocket, Worker,
} from 'playwright';

const save: Target<'strict-one'> = button('Save');
const receipt: PageRef = page_ref('receipt');
const payment: FrameRef = frame_ref('payment');
const response: ResponseRef = response_ref('save response');
const downloaded: DownloadRef = download_ref('report');
const requested: RequestRef = request_ref('save request');
const connected: WebSocketRef = websocket_ref('updates');
const background: WorkerRef = worker_ref('calculator');
const genericRequest: ResourceRef<Request, 'request'> = requested;
void response;
void downloaded;
void genericRequest;
void connected;
void background;
const popupButton: Target<'strict-one'> = within(receipt, button('Print'));
const frameField: Target<'strict-one'> = within(payment, textbox('Card number'));
const descendedField: Target<'strict-one'> = within_frame(iframe({ titled: 'Payment' }), textbox('Card number'));
const rows: Target<'many'> = filtered(
  by_role('row', { many: true }),
  { having: button('Delete'), text_matching: /^Alice/ },
);
// @ts-expect-error text filter modes are exclusive
filtered(by_role('row', { many: true }), { text_exactly: 'Alice', text_containing: 'Ali' });
// @ts-expect-error a filter must say at least one condition
filtered(by_role('row', { many: true }), {});
// @ts-expect-error only page and frame resources can own a target scope
within(download_ref('report'), button('Open'));
// @ts-expect-error frame descent needs exactly one iframe element
within_frame(by_role('iframe', { many: true }), textbox('Card number'));
void popupButton;
void frameField;
void descendedField;
void rows;
const steps: Action[] = [visit('/profile'), click(save)];
const boundedAction: Action = within_time(500, click(save));
const boundedExpectation: Expectation<boolean> = within_time(2_000, show(save));
// @ts-expect-error a time bound wraps executable browser steps, not targets
within_time(500, save);
steps.push(route({ matching: '**/api/**', abort: true }));
steps.push(route({ exactly: '/api/save', fulfill: { status: 200 } }));
steps.push(route({ matching: /\/api\//, continue: {} }));
steps.push(freeze_time('2026-01-01T00:00:00Z'), advance_time(250), resume_time);
// @ts-expect-error route selectors are exclusive
route({ matching: '**/*', exactly: '/api', abort: true });
// @ts-expect-error route outcomes are exclusive
route({ matching: '**/*', abort: true, continue: {} });
// @ts-expect-error route needs an explicit outcome
route({ matching: '**/*' });
const expectations: Expectation<boolean>[] = [show(save)];
const screenshotOptions: ScreenshotOptions = {
  in: save,
  animations: 'disabled',
  caret: 'hide',
  mask: [button('Account number'), by_role('row', { many: true })],
  scale: 'css',
  max_ratio: 0.001,
};
const screenshotExpectation: Expectation<unknown> = match_screenshot('checkout', screenshotOptions);
// @ts-expect-error absolute and ratio thresholds are deliberately exclusive
match_screenshot('ambiguous threshold', { max_changed: 4, max_ratio: 0.01 });
const absenceExpectations: Expectation<readonly unknown[]>[] = [
  never_event(send_request({ method: 'POST', url: '/analytics' })),
  never_event(receive_response({ status: 500 })),
  never_event(log_console({ level: 'error' })),
  never_event(open_popup),
  never_event(download({ filename: 'secret.csv' })),
  never_event(raise_page_error),
];
// @ts-expect-error never quantifies event/stream observations, not post-scenario state
never_event(show(save));
const scenario: Scenario = browse().does(...steps);

const captureVisitor = browse();
const capturedPage = page_ref('popup');
capture_popup(capturedPage, { in: visitor_context(captureVisitor), from: click(button('Open')) });
// @ts-expect-error the execution plan is not part of the public Visitor contract
captureVisitor.plan;
capture_download(download_ref('file'), {
  // @ts-expect-error downloads belong to page event streams, not browser contexts
  in: visitor_context(captureVisitor), from: click(button('Download')),
});

declare const nativePage: Page;
declare const nativeFrame: Frame;
declare const nativeResponse: Response;
declare const nativeDownload: Download;
declare const nativeRequest: Request;
declare const nativeWebSocket: WebSocket;
declare const nativeWorker: Worker;
declare const typedPage: PageRef;
declare const typedFrame: FrameRef;
declare const typedResponse: ResponseRef;
declare const typedDownload: DownloadRef;
const reusableRawAction: RawActionBody = (runtime: RawBrowserRuntime) => {
  runtime.bind(typedPage, nativePage);
  runtime.bind(typedFrame, nativeFrame);
  runtime.bind(typedResponse, nativeResponse);
  runtime.bind(typedDownload, nativeDownload);
  runtime.bind(requested, nativeRequest);
  runtime.bind(connected, nativeWebSocket);
  runtime.bind(background, nativeWorker);
  const page: Page = runtime.get(typedPage);
  const frame: Frame = runtime.get(typedFrame);
  const response: Response = runtime.get(typedResponse);
  const download: Download = runtime.get(typedDownload);
  const request: Request = runtime.get(requested);
  const socket: WebSocket = runtime.get(connected);
  const worker: Worker = runtime.get(background);
  void page; void frame; void response; void download; void request; void socket; void worker;
};
raw_playwright_action('bind typed resources', reusableRawAction, {
  outputs: [typedPage, typedFrame, typedResponse, typedDownload, requested, connected, background],
});
const reusableRawExpectation: RawExpectationBody = async (_runtime, polarity) => ({
  pass: polarity === 'positive',
});
void reusableRawExpectation;

void scenario;
void expectations;
void screenshotExpectation;
void absenceExpectations;
void boundedAction;
void boundedExpectation;

const playwrightConfiguration: PlaywrightConfiguration = {
  browser: 'chromium',
  launch_options: { channel: 'chromium', args: ['--disable-gpu'] },
  context_options: {
    viewport: { width: 1280, height: 720 },
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    colorScheme: 'dark',
    permissions: ['clipboard-read'],
    storageState: { cookies: [], origins: [] },
  },
};
void playwrightConfiguration;

const forbiddenLaunchHeadless: PlaywrightConfiguration = {
  // @ts-expect-error headless belongs to the civetan configuration, not launch_options
  launch_options: { headless: false },
};
const forbiddenLaunchTimeout: PlaywrightConfiguration = {
  // @ts-expect-error timeout belongs to the execution capsule, not Playwright
  launch_options: { timeout: 500 },
};
const forbiddenContextBase: PlaywrightConfiguration = {
  // @ts-expect-error base_url belongs to the civetan configuration, not context_options
  context_options: { baseURL: 'https://example.test' },
};
const aliasedLaunchHeadless: LaunchOptions = { headless: false };
const aliasedLaunchTimeout: LaunchOptions = { timeout: 500 };
const aliasedContextBase: BrowserContextOptions = { baseURL: 'https://example.test' };
// @ts-expect-error aliases cannot smuggle civetan-owned launch fields through structural typing
const forbiddenAliasedLaunchHeadless: PlaywrightConfiguration = { launch_options: aliasedLaunchHeadless };
// @ts-expect-error aliases cannot smuggle civetan-owned timeout through structural typing
const forbiddenAliasedLaunchTimeout: PlaywrightConfiguration = { launch_options: aliasedLaunchTimeout };
// @ts-expect-error aliases cannot smuggle civetan-owned base_url through structural typing
const forbiddenAliasedContextBase: PlaywrightConfiguration = { context_options: aliasedContextBase };
// @ts-expect-error context settings no longer have a second top-level spelling
const forbiddenTopLevelViewport: PlaywrightConfiguration = { viewport: { width: 390, height: 844 } };
void forbiddenLaunchHeadless;
void forbiddenLaunchTimeout;
void forbiddenContextBase;
void forbiddenAliasedLaunchHeadless;
void forbiddenAliasedLaunchTimeout;
void forbiddenAliasedContextBase;
void forbiddenTopLevelViewport;

const typedDriver: BrowserDriver<PlaywrightConfiguration> = create_playwright_driver();
const customDriver: BrowserDriver<PlaywrightConfiguration> = {
  contract_version: 5,
  name: 'custom wrapper',
  validate_configuration: typedDriver.validate_configuration,
  start_run(configuration, scope, budget) {
    return typedDriver.start_run(configuration, scope, budget);
  },
};
const registeredPlaywright: BrowserDriverRegistrationHandle = register_browser_driver(customDriver, {
  browser: 'chromium',
  context_options: { locale: 'ja-JP' },
});
registeredPlaywright.cancel();

register_browser_driver(create_playwright_driver(), {
  // @ts-expect-error registration infers PlaywrightConfiguration and keeps owned fields out
  launch_options: { headless: false },
});
