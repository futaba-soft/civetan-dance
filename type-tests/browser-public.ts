// The names a spec's own helpers need. A table of steps is the ordinary reason to write one of
// these down, and until these were exported the only way to say it was surgery on Visitor.
// @ts-expect-error BrowserDriver is an internal backend SPI, not a browser package type
import type { BrowserDriver as PublicBrowserDriver } from '../dist/browser-public.js';
import {
  browse,
  by_label,
  by_role,
  by_test_id,
  button,
  advance_time,
  all_of,
  be_checked,
  be_enabled,
  capture_download,
  capture_popup,
  capture_response,
  check,
  checkbox,
  click,
  combobox,
  create_playwright_driver,
  drag,
  fill,
  go_back,
  go_forward,
  go_offline,
  go_online,
  have_count,
  have_filename,
  have_json,
  have_status,
  have_text,
  have_title,
  have_url,
  have_value,
  hover,
  register_browser_driver,
  reload,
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
  raw_playwright_expectation,
  receive_response,
  response_ref,
  download,
  download_ref,
  page_ref,
  request_ref,
  resume_time,
  searchbox,
  select,
  send_request,
  show,
  textbox,
  uncheck,
  upload,
  visit,
  visitor_context,
  wait,
  websocket_ref,
  worker_ref,
  within,
  within_frame,
  within_time,
  press,
  type Action,
  type Visitor,
  type Expectation,
  type Scenario,
  type Target,
  type PlaywrightConfiguration,
  type ScreenshotOptions,
  type ResourceRef,
  type PageRef,
  type ContextRef,
  type FrameRef,
  type ResponseRef,
  type RequestRef,
  type DownloadRef,
  type WebSocketRef,
  type WorkerRef,
  type BrowserDriverRegistrationHandle,
  type RawBrowserRuntime,
  type RawActionBody,
  type RawExpectationBody,
} from '../dist/browser-public.js';
import type {
  Browser, BrowserContext, BrowserContextOptions, Download, Frame, LaunchOptions, Page, Request, Response,
  WebSocket, Worker,
} from 'playwright';
import type { EventObservation } from '../dist/browser-ir.js';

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
const docsActions: Action[] = [
  visit('/dashboard'), click(button('Next')), check(checkbox('Subscribe')),
  uncheck(checkbox('Subscribe')), hover(button('Account')),
  fill('alice@example.com', { in: textbox('Email') }),
  select('Admin', { in: combobox('Role') }), press('Enter', { in: searchbox('Search') }),
  upload('avatar.png', { to: by_label('Avatar') }),
  drag({ from: by_test_id('card-a'), to: by_test_id('done-column') }),
  click({ target: button('Menu'), mouse_button: 'right' }), wait(250),
  go_back, go_forward, reload, go_offline, go_online,
];
void docsActions;
const boundedAction: Action = within_time(500, click(save));
const boundedExpectation: Expectation = within_time(2_000, show(save));
const heterogeneousExpectations: Expectation[] = [
  show(save), have_title('Profile'), all_of(show(save), have_url('/profile')),
];
void heterogeneousExpectations;
const helperExpectation = (): Expectation => all_of(show(save), have_title('Profile'));
const nestedExpectation: Expectation = all_of(show(save), helperExpectation());
void nestedExpectation;
// @ts-expect-error all_of accepts only executable expectations
all_of(123);
// @ts-expect-error a Target is not an Expectation
all_of(save);
// @ts-expect-error an Action is not an Expectation
all_of(click(save));
// @ts-expect-error a factory must be invoked before it becomes an Expectation
all_of(helperExpectation);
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
const expectations: Expectation[] = [show(save)];
const docsStateExpectations: Expectation[] = [
  have_url('/profile'), have_title('Profile'), have_text('Saved', { in: button('Save') }),
  have_value('Alice', { in: textbox('Name') }), have_count(2, { in: by_role('row', { many: true }) }),
  be_checked({ in: checkbox('Ready') }), be_enabled({ in: button('Save') }),
];
const docsResponse = response_ref('docs response');
const docsDownload = download_ref('docs download');
capture_response(docsResponse, { from: click(button('Save')), method: 'POST', url: '/api/save' });
const docsResourceExpectations: Expectation[] = [
  have_status(200, { in: docsResponse }), have_json({ saved: true }, { in: docsResponse }),
  have_filename('report.csv', { in: docsDownload }),
];
void docsStateExpectations;
void docsResourceExpectations;
const screenshotOptions: ScreenshotOptions = {
  in: save,
  animations: 'disabled',
  caret: 'hide',
  mask: [button('Account number'), by_role('row', { many: true })],
  scale: 'css',
  max_ratio: 0.001,
};
const screenshotExpectation: Expectation = match_screenshot('checkout', screenshotOptions);
// @ts-expect-error absolute and ratio thresholds are deliberately exclusive
match_screenshot('ambiguous threshold', { max_changed: 4, max_ratio: 0.01 });
const absenceExpectations: Expectation[] = [
  never_event(send_request({ method: 'POST', url: '/analytics' })),
  never_event(receive_response({ method: 'POST', status: 500 })),
  never_event(log_console({ level: 'error' })),
  never_event(open_popup),
  never_event(download({ filename: /secret-[0-9]+\.csv/g })),
  never_event(raise_page_error),
];
const responseEvent = receive_response({ method: 'GET' });
// @ts-expect-error native event payload is unknown rather than an arbitrary caller-chosen type
const stringResponseObservation: EventObservation<string> = responseEvent.observation;
void stringResponseObservation;
// @ts-expect-error never quantifies event/stream observations, not post-scenario state
never_event(show(save));
const scenario: Scenario = browse().does(...steps);

const captureVisitor = browse();
// @ts-expect-error literal visitors have no factory provenance
const literalVisitor: Visitor = { family: 'visitor', does: captureVisitor.does };
// @ts-expect-error object spread cannot copy Visitor's private nominal identity
const spreadVisitor: Visitor = { ...captureVisitor };
// @ts-expect-error Object.assign cannot copy Visitor's private nominal identity
const assignedVisitor: Visitor = Object.assign({}, {
  family: captureVisitor.family, does: captureVisitor.does,
});
void literalVisitor; void spreadVisitor; void assignedVisitor;
// TypeScript's standard Proxy signature preserves nominal T; runtime WeakMap provenance rejects it.
const proxyVisitor: Visitor = new Proxy(captureVisitor, {});
void proxyVisitor;
const visitorContext: ContextRef = visitor_context(captureVisitor);
void visitorContext;
const capturedPage = page_ref('popup');
const canonicalScenario = captureVisitor.does();
// @ts-expect-error an object literal rebuilt from public scenario fields has no provenance
const literalScenario: Scenario = { ...canonicalScenario, description: 'forged scenario' };
// @ts-expect-error object spread cannot copy Scenario's private nominal identity
const spreadScenario: Scenario = { ...canonicalScenario };
// @ts-expect-error Object.assign from public fields cannot copy Scenario's private nominal identity
const assignedScenario: Scenario = Object.assign({}, {
  family: canonicalScenario.family,
  description: canonicalScenario.description,
  source: canonicalScenario.source,
});
void literalScenario; void spreadScenario; void assignedScenario;
// Proxy/structuredClone are standard-library nominal exceptions; runtime provenance remains strict.
const proxyScenario: Scenario = new Proxy(canonicalScenario, {});
const clonedScenario: Scenario = structuredClone(canonicalScenario);
void proxyScenario; void clonedScenario;
capture_popup(capturedPage, { in: visitor_context(captureVisitor), from: click(button('Open')) });
// @ts-expect-error the execution plan is not part of the public Visitor contract
captureVisitor.plan;
capture_download(download_ref('file'), {
  // @ts-expect-error downloads belong to page event streams, not browser contexts
  in: visitor_context(captureVisitor), from: click(button('Download')),
});
capture_download(download_ref('pattern file'), {
  from: click(button('Download')), filename: /report-[0-9]+\.csv/g,
});
// @ts-expect-error response methods are strings
receive_response({ method: 7 });
// @ts-expect-error event options are exact at the typed boundary
receive_response({ status: 500, stats: 500 });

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
  const browser: Browser = runtime.browser;
  const context: BrowserContext = runtime.context;
  const primaryPage: Page = runtime.page;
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
  void browser; void context; void primaryPage;
  void page; void frame; void response; void download; void request; void socket; void worker;
};
raw_playwright_action('bind typed resources', reusableRawAction, {
  outputs: [typedPage, typedFrame, typedResponse, typedDownload, requested, connected, background],
  timeout_ms: 500,
});
const reusableRawExpectation: RawExpectationBody = async (_runtime, polarity) => ({
  pass: polarity === 'positive',
});
void reusableRawExpectation;
raw_playwright_expectation('typed raw expectation', reusableRawExpectation, { timeout_ms: 500 });
// @ts-expect-error raw expectation timeout uses the public timeout_ms spelling
raw_playwright_expectation('old timeout spelling', reusableRawExpectation, { timeout: 500 });
// @ts-expect-error raw action timeout uses the public timeout_ms spelling
raw_playwright_action('old timeout spelling', reusableRawAction, { timeout: 500 });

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

const typedDriver: ReturnType<typeof create_playwright_driver> = create_playwright_driver();
const registeredPlaywright: BrowserDriverRegistrationHandle = register_browser_driver(typedDriver, {
  browser: 'chromium',
  context_options: { locale: 'ja-JP' },
});
registeredPlaywright.cancel();

const spreadDriver = { ...typedDriver };
// @ts-expect-error a structural clone does not carry the package-private driver brand
register_browser_driver(spreadDriver);

// @ts-expect-error a literal cannot forge the package-private token
register_browser_driver({});

const forgedObject = Object.freeze({});
// @ts-expect-error even an opaque-looking object lacks package factory provenance
register_browser_driver(forgedObject);

class DriverImpostor {}
// @ts-expect-error class instances cannot implement the private driver token
register_browser_driver(new DriverImpostor());

// @ts-expect-error the public token exposes no backend lifecycle
typedDriver.start_run;

const defaultPlaywright: BrowserDriverRegistrationHandle = register_browser_driver(create_playwright_driver());
defaultPlaywright.cancel();

register_browser_driver(create_playwright_driver(), {
  // @ts-expect-error registration infers PlaywrightConfiguration and keeps owned fields out
  launch_options: { headless: false },
});
