# Browser testing

Browser specs are written in the same shape as every other spec: conditions, an action, and
what should be true afterwards. Playwright drives the browser; civetan-dance owns the language
and decides when each step runs.

```coffee
import { describe, given, subject, should } from "civetan-dance"
import { browse, button, click, fill, show, text, textbox, visit } from "civetan-dance/browser"

describe "saving a profile", ->
  visitor := given -> browse "http://localhost:3000"

  it := subject ->
    visitor().does
      visit "/profile"
      fill "alice@example.com", in: textbox "Email"
      click button "Save"

  it should show text exactly: "Saved"
```

## Getting a browser

```sh
npm i -D playwright
npx playwright install chromium
npx civetan spec --browser chromium
```

`playwright` is an optional peer dependency: a project that writes no browser specs never
installs it. `--browser` picks `chromium`, `firefox`, or `webkit`, and `--headed` shows the
window rather than running headless.

The file timeout measures silence, not total time: a file is given up on 60s after its last
result, so a browser file with fifty cases in it is never stopped for taking a while. Whether
the driver comes from `--browser` or from a `--setup` module makes no difference.

## Browser projects

A setup module can register several named browser configurations. Each spec uses its own
file-local registration set if it has one; otherwise it inherits the setup/CLI registration
set. The local and setup sets are never combined. A case defined by applying a browser
expectation to a subject runs once for each project in that file's effective set; ordinary
unit cases still run once and have no project identity. This resolution is the same in serial
runs (`-j 1`) and workers.

Within one scope, registering an unnamed backend again replaces the previous unnamed backend:
each spec can arrange its own browser without changing another spec's base URL, context options,
or artifacts. Named projects take precedence over unnamed registrations in the same scope.
Duplicate project names are rejected within the effective set, but separate files may reuse a
project name. Registrations from a spec that fails to import or declares no cases are discarded.

Shared settings belong in `--setup`. For file-local settings, call a registration helper from
each spec. Importing a shared helper solely for its side effect does not register a browser for
every importer: the module cache evaluates that helper only once.

Register drivers at setup or spec top-level, during collection. Calling
`register_browser_driver` from suite hooks, per-case hooks, `around`, or a case body throws:
project expansion and selection have already finished by then. The returned handle may still
be cancelled in `after_all`.

`--browser-project X` selects browser rows only in files whose effective set contains `X`.
Files without `X` do not gain that project or fall back to setup; their ordinary unit cases
remain independent of the browser selection. If none of the target files has `X`, the run
reports a setup error. `--browser` and `--headed` apply to the effective local or inherited
registrations.

```js
// spec/setup.mjs
import { register_browser_driver, create_playwright_driver } from "civetan-dance/browser"

const registrations = [
  register_browser_driver(create_playwright_driver(), {
    project: "chromium",
    browser: "chromium",
    base_url: "http://localhost:6006",
    launch_options: { channel: "chromium" },
    context_options: { viewport: { width: 1280, height: 720 } },
  }),
  register_browser_driver(create_playwright_driver(), {
    project: "mobile",
    browser: "chromium",
    context_options: {
      viewport: { width: 390, height: 844 },
      locale: "ja-JP",
      timezoneId: "Asia/Tokyo",
      colorScheme: "dark",
      permissions: ["clipboard-read"],
      storageState: "spec/.auth/user.json",
    },
  }),
]

export default () => () => {
  for (const registration of registrations) registration.cancel()
}
```

TypeScript setup helpers can name the shipped factory token as
`ReturnType<typeof create_playwright_driver>` and can import
`BrowserDriverRegistrationHandle` from `civetan-dance/browser` for the handle returned by
`register_browser_driver`. The public browser entry does not expose a reusable custom-driver
interface; use the shipped Playwright factory.

Run it with `npx civetan spec --setup spec/setup.mjs`. `--browser` and `--headed` still belong
to the command: whichever project runs, they win over what the setup asked for, so a matrix can
be watched with `--headed` without editing it. Every registration in a matrix needs a
unique, non-empty `project`. `--browser-project mobile` selects one; an unknown name is a setup
diagnostic and no case runs. Do not use `--project` for this: that option remains the application
root used by a module adapter.

`launch_options` and `context_options` use Playwright's `LaunchOptions` and
`BrowserContextOptions` names and behavior. Civetan owns three exceptions: `headless` stays at
the top level so `--headed` can override it, `base_url` stays at the top level so a visitor can
override it, and operation timeouts come only from the execution capsule. Consequently
`headless` and `timeout` are not accepted in `launch_options`, and `baseURL` is not accepted in
`context_options`; registration rejects those properties even when their value is `undefined`.
A visitor's URL overrides the project's `base_url`; `browse()` names none and
leaves the project's standing, while `browse ""` refuses a base so every visit has to be
absolute. Registration snapshots plain data containers. Arrays and plain objects are recursively
copied and frozen; `Buffer`, `Date`, and `RegExp` values are copied, with `Date` and `RegExp`
left operational rather than frozen. Other instances, including behavior-bearing objects such
as Playwright loggers, retain their identity and are outside the mutation-isolation guarantee.
The top-level configuration itself must be a plain object.
The project name is included in case events, snapshot keys, screenshot baselines, artifact paths,
and failed-case replay. A run with one unnamed driver, such as `--browser chromium`, retains the
previous project-free output.

## Starting the application

The runner can own one foreground web-server command. Its JSON value has the same shape in every
shell; quote it according to that shell:

```sh
npx civetan spec --setup spec/setup.mjs --web-server \
  '{"command":"pnpm exec storybook dev -p 6006","url":"http://localhost:6006","timeout":180000,"reuse_existing":true}'
```

The parent process checks `url` first. With `reuse_existing` true it uses whatever answers;
with it false, something already answering is a setup error rather than a server this run
silently borrows and never stops. Otherwise it starts `command`,
waits until any HTTP response arrives, runs the specs, and then sends the command's process group
`SIGTERM` (with a `SIGKILL` fallback). The server is therefore stopped even when an isolated worker
is killed by `--file-timeout`. A command that exits or reaches `timeout` before readiness produces a
setup `runtime-error`, and no spec runs. Reused servers are not stopped.

This configuration is CLI-only. Setup modules run inside each worker so they can install drivers
in that worker's module graph; using the same setup hook to own a server would start one process per
worker and race for the port. Keeping server ownership in the CLI parent makes its lifetime and
failure reporting unambiguous. The current contract deliberately supports one server per run.

## The words

Everything below comes from `civetan-dance/browser`. They are a separate import because
`text`, `click`, `select` and `status` are names a project is likely to have already; adding
`civetan-dance/browser/globals` to a tsconfig makes them global for specs that want that
(`npx civetan --init --browser-globals`).

The one exception is `status`: the DOM library already declares that global as a string, and
Playwright's declarations require the DOM library. Import the `status` target factory explicitly
from `civetan-dance/browser`; the globals entry intentionally does not redeclare or install it.

### Targets

| | |
|---|---|
| `button "Save"`, `link`, `textbox`, `combobox`, `searchbox`, `checkbox`, `radio`, `dialog`, `heading` | By role and accessible name |
| `by_role "switch", name: "Dark mode"` | Any role |
| `by_label`, `by_placeholder`, `by_alt_text`, `by_title`, `by_test_id`, `by_css`, `by_xpath` | The mechanism is in the name |
| `text exactly: "Saved"`, `text containing:`, `text matching: /re/` | How the text matches is said, not defaulted |
| `within dialog("Settings"), button "Save"` | A target inside another |
| `within receipt, button "Print"` | A target in a captured page or raw-bound frame |
| `within_frame iframe(titled: "Payment"), textbox "Card number"` | Cross an iframe boundary explicitly |
| `filtered rows, having: button "Delete"` | Keep targets with a descendant target |
| `filtered rows, not_having: status` | Keep targets without a descendant target |
| `filtered rows, text_exactly: "Alice"` | Text modes are explicit; `text_containing:` and `text_matching:` are also available |
| `same_element button("Subscribe"), by_title "Subscribe"` | One element satisfying both |
| `one_of button("Continue"), dialog("Security")` | Exactly one of them resolves |
| `first link "Result"`, `last link "Result"` | |
| `item_number 3, in: rows` | One-based |
| `at_index 2, in: rows` | Zero-based |

Every string matches **exactly**. Exact text comparison ignores leading and trailing whitespace
and treats consecutive whitespace as one space, so `"Alice Smith"` matches `" Alice   Smith "`.
Like Playwright, it also removes U+200B zero-width spaces and U+00AD soft hyphens before comparing.
Playwright's own default differs per API; inheriting any other default would make one word mean
something another does not.

`within` stays inside one DOM tree. Its first argument may be a target, a captured page, or a
raw-bound frame; resource descriptions retain both the kind and label, such as `button "Print"
within page "receipt"`. `within_frame` is deliberately separate because it crosses a browsing
context boundary. Its iframe target must resolve strictly to one element, while the child keeps
its own cardinality. An iframe that has not attached yet is waited for until the deadline; if it
never does, the failure names the frame boundary it was waiting for, not only that time ran out.
Two paths do not wait: `remain_hidden … for_ms:` and other interval observations, whose window
opens when the scenario completes (see [Expectations](#expectations)), and the `resolve` of a raw
callback's runtime, which fails at once because the frame boundary matched no elements.

### Actions

```coffee
visitor.does
  visit "/dashboard"      # go_back, go_forward and reload take no argument and are written bare
  click button "Next"
  check checkbox "Subscribe"
  hover link "Account"
  fill "alice@example.com", in: textbox "Email"
  select "Admin", in: combobox "Role"
  press "Enter", in: searchbox "Search"
  upload "avatar.png", to: by_label "Avatar"
  drag from: by_test_id("card-a"), to: by_test_id "done-column"
  click target: button("Menu"), mouse_button: "right"
  wait 250
```

The argument-free words `go_back`, `go_forward`, `reload`, `go_offline`, `go_online`, and
`resume_time` are module-level descriptor values. They cannot carry the line where a scenario
reuses them. Their report source therefore falls back to the scenario-construction line; a
library definition is never presented as the user's step line.

`wait` is for the things that happen after a while and not because of anything — a debounce, an
animation, a cooldown — where the passing of time is itself a step. It does **not** wait for a
condition: an expectation already waits, and says what it was waiting for when it never arrives.
Reach for it when what you are about to assert only becomes true once time has passed, and never
to make a flaky assertion pass.

The scenario's clock is the case's, so a wait spends the case deadline and leaves that much less
for what follows. If the case runs out mid-wait, the wait is the step that failed and says so.
It does not move virtual time; use `freeze_time`, `advance_time`, and `resume_time` for that. Events and
streams are watched across it, and state is only read once the whole scenario, wait included, has
finished.

The value comes first and the target is named last. Written the other way round the named
argument binds to the target instead, and the line compiles into something other than it
reads. `fill field "Email", with: "alice"` is that mistake, which is why `field` is not a word
here.

### Dialogs, popups, downloads

A handler is bound to the action that provokes it, so it cannot be left installed and cannot
pass when nothing arrived.

```coffee
receipt := page_ref "receipt"
saved := response_ref "save"

it := subject ->
  visitor().does
    accept_dialog from: click button "Delete"
    answer_dialog "Alice", from: click button "Ask name"
    capture_popup receipt, url: "/receipt", from: click link "Receipt"
    click within receipt, button "Print"
    capture_response saved, method: "POST", url: "/api/save", from: click button "Confirm"

it should all_of
  have_url "/receipt", in: receipt
  have_status 200, in: saved
```

### Complete public examples

These three marked examples are complete files. The Section 3 harness extracts their actual byte
ranges without a hidden preamble, checks them through the public package entries, and runs the
listed scenarios. This says only that the listed executable scenarios agree on projection P; it
does not claim that unmarked prose or examples are executable or that documentation and live specs
are semantically equivalent.

<!-- phase-d-s3 {"scenario_id":"capture-download-public","input":"link trigger; ref unbound before trigger; new download report.csv","public_entries":["civetan-dance","civetan-dance/browser"],"execution_profile":"browser-doc-capture-download-v1","argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"],"cwd":".","fixture":"embedded-data-url","expected_exit":0,"expected_action":"capture-download","expected_assertion":"have_filename","expected_value":"report.csv","expected_basis":"execution","live_source":"spec-browser/examples/capture-download-public.spec.civet","mode":"complete"} -->
```coffee
# phase-d-s3-live {"scenario_id":"capture-download-public","input":"link trigger; ref unbound before trigger; new download report.csv","public_entries":["civetan-dance","civetan-dance/browser"],"execution_profile":"browser-doc-capture-download-v1","argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"],"cwd":".","fixture":"embedded-data-url","expected_exit":0,"expected_action":"capture-download","expected_assertion":"have_filename","expected_value":"report.csv","expected_basis":"execution","live_source":"spec-browser/examples/capture-download-public.spec.civet"}
import { after_all, describe, should, subject } from "civetan-dance"
import {
  browse, capture_download, click, create_playwright_driver, download_ref,
  have_filename, link, register_browser_driver, visit,
} from "civetan-dance/browser"

registration := register_browser_driver create_playwright_driver(), {
  browser: "chromium", headless: true
}
after_all -> registration.cancel()

page := "data:text/html," + encodeURIComponent """
  <!doctype html><title>download</title>
  <a download="report.csv" href="data:text/csv,month,total%0ASep,42">Download</a>
"""

describe "public capture_download example through chromium", ->
  report := download_ref "report download"
  it := subject -> browse().does
    visit page
    capture_download report, from: click link "Download"

  it should have_filename "report.csv", in: report
```

<!-- phase-d-s3 {"scenario_id":"dismiss-dialog-public","input":"result waiting; click provokes confirm; dismiss yields cancelled","public_entries":["civetan-dance","civetan-dance/browser"],"execution_profile":"browser-doc-dismiss-dialog-v1","argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"],"cwd":".","fixture":"embedded-data-url","expected_exit":0,"expected_action":"dismiss-dialog","expected_assertion":"have_text at by_css #result","expected_value":"cancelled","expected_basis":"backend-assertion","live_source":"spec-browser/examples/dismiss-dialog-public.spec.civet","mode":"complete"} -->
```coffee
# phase-d-s3-live {"scenario_id":"dismiss-dialog-public","input":"result waiting; click provokes confirm; dismiss yields cancelled","public_entries":["civetan-dance","civetan-dance/browser"],"execution_profile":"browser-doc-dismiss-dialog-v1","argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"],"cwd":".","fixture":"embedded-data-url","expected_exit":0,"expected_action":"dismiss-dialog","expected_assertion":"have_text at by_css #result","expected_value":"cancelled","expected_basis":"backend-assertion","live_source":"spec-browser/examples/dismiss-dialog-public.spec.civet"}
import { after_all, describe, should, subject } from "civetan-dance"
import {
  browse, button, by_css, click, create_playwright_driver, dismiss_dialog,
  have_text, register_browser_driver, visit,
} from "civetan-dance/browser"

registration := register_browser_driver create_playwright_driver(), {
  browser: "chromium", headless: true
}
after_all -> registration.cancel()

page := "data:text/html," + encodeURIComponent """
  <!doctype html><title>dialog</title>
  <button onclick="result.textContent = confirm('continue?') ? 'accepted' : 'cancelled'">Ask</button>
  <p id="result">waiting</p>
"""

describe "public dismiss_dialog example through chromium", ->
  it := subject -> browse().does
    visit page
    dismiss_dialog from: click button "Ask"

  it should have_text "cancelled", in: by_css "#result"
```

<!-- phase-d-s3 {"scenario_id":"uncheck-public","input":"checkbox Ready initially checked","public_entries":["civetan-dance","civetan-dance/browser"],"execution_profile":"browser-doc-uncheck-v1","argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"],"cwd":".","fixture":"embedded-data-url","expected_exit":0,"expected_action":"uncheck","expected_assertion":"negative be_checked","expected_value":"false","expected_basis":"backend-assertion","live_source":"spec-browser/examples/uncheck-public.spec.civet","mode":"complete"} -->
```coffee
# phase-d-s3-live {"scenario_id":"uncheck-public","input":"checkbox Ready initially checked","public_entries":["civetan-dance","civetan-dance/browser"],"execution_profile":"browser-doc-uncheck-v1","argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"],"cwd":".","fixture":"embedded-data-url","expected_exit":0,"expected_action":"uncheck","expected_assertion":"negative be_checked","expected_value":"false","expected_basis":"backend-assertion","live_source":"spec-browser/examples/uncheck-public.spec.civet"}
import { after_all, describe, should_not, subject } from "civetan-dance"
import {
  be_checked, browse, by_css, checkbox, create_playwright_driver, register_browser_driver,
  uncheck, visit,
} from "civetan-dance/browser"

registration := register_browser_driver create_playwright_driver(), {
  browser: "chromium", headless: true
}
after_all -> registration.cancel()

page := "data:text/html," + encodeURIComponent """
  <!doctype html><title>uncheck</title>
  <label><input type="checkbox" checked> Ready</label>
"""
valid_input := by_css "input:valid"
invalid_input := by_css "input:invalid"

describe "public uncheck example through chromium", ->
  it := subject -> browse().does
    visit page
    uncheck checkbox "Ready"

  it should_not be_checked in: checkbox "Ready"
```

A reference is a name, not a page. What it stands for exists only while one attempt runs.
A capture listens to the scenario page unless `in:` names another page or context. The owner is
part of the capture itself, so a popup can open and capture a second popup without falling back
to the scenario's primary page.

Use `visitor_context(visitor)` when the context belonging to a particular visitor owns the
capture. The visitor's execution plan is internal and is not a public way to reach that context.
TypeScript helpers can import `PageRef`, `FrameRef`, `RequestRef`, `ResponseRef`, `DownloadRef`,
`WebSocketRef`, `WorkerRef`, or the generic `ResourceRef<T, Kind>` from
`civetan-dance/browser`; the concrete aliases preserve their corresponding Playwright object
types across `runtime.get` and `runtime.bind`. Each concrete name has a matching constructor:
`page_ref`, `frame_ref`, `request_ref`, `response_ref`, `download_ref`, `websocket_ref`, and
`worker_ref`. Request, WebSocket, and Worker references are chiefly useful when raw code binds a
native object for a later raw step.

Popup observation uses the opener page's `popup` event as its single delivery route. The browser
context's `page` event only discovers new pages and installs listeners on them. Keeping discovery
and delivery separate means a captured parent is not mistaken for its own popup, while a child
opened by that parent is counted once.

Within one attempt, every reachable resource needs a non-empty name, and two different references
of the same kind cannot share one name. Reuse the same reference when two steps mean the same
resource; use names such as `"first receipt"` and `"second receipt"` for different pages. Another
scenario may use `"receipt"` again.

There is no canonical `capture_frame`. A `frameattached` event occurs before a frame's name or
URL is necessarily final, so selecting the frame at that instant would make a readable-looking
spec silently miss the frame it meant. `within_frame` descends through a stable iframe element.
When a native `Frame` itself is required, create a `frame_ref` and bind it through
`raw_playwright_action`; that reference can then be the parent of canonical `within` targets.

### URLs

A canonical URL argument has one of three forms: an absolute URL with a scheme, an
origin-relative path beginning with a slash, or a `RegExp`. A slash path is accepted only when
it is not a network path and the WHATWG URL parser confirms that it stays on a fixed origin.
Network paths beginning with `//` or `/\` are rejected even when they name that same origin,
contain userinfo, or have ignored control characters between the leading separators. The path
is resolved against the origin of the visitor's browser context, so `/api/save` means the same
thing whether `base_url` ends in a slash or contains a path. A `RegExp` is tested against the complete URL.

Bare relative and network-path spellings are rejected when the descriptor is made: `api`,
`./api`, `../api`, `?page=2`, `#section`, the empty string, and `//other.example/path`. A slash
path also needs a known context base when the scenario is prepared. A popup inherits its parent's
context base. A page supplied through `raw_playwright_action` has no inferred base, so canonical
operations on that page must use an absolute URL or `RegExp`.

These rules apply to `visit`, `have_url`, request and response observations, popup captures and
observations, and every other canonical URL field. URL matching happens once at the driver
boundary; an event handed to an expectation has already satisfied its query.

Civetan-generated step descriptions remove a URL's username and password. They deliberately
keep its query string: civetan cannot know which query fields are secrets, and removing them
would make an exact URL assertion impossible to audit. Source excerpts are the spec text itself
and are not redacted. Do not put credentials or tokens directly in a spec when its report may be
shared.

### Runtime mutations

Routes describe interception, not a URL assertion. `matching:` takes a Playwright glob or
`RegExp`; `exactly:` takes a canonical exact URL. Exactly one behavior is required:

```coffee
route matching: "**/api/**", abort: true
route exactly: "/api/save", fulfill: { status: 200 }
route matching: /\/api\/v\d+\//, continue: {}
grant_permissions ["clipboard-read"], to: "https://example.test"
go_offline
go_online
freeze_time "2026-01-01T00:00:00Z"
advance_time 250
resume_time
```

The report names the selector and whether the route aborts, fulfills, or continues, but does not
print response bodies, headers, or URL credentials. Advanced Playwright clock operations remain
available through `raw_playwright_action`; the canonical vocabulary names only the three
specification-level behaviors above.

### Expectations

| | |
|---|---|
| `show target`, `remain_hidden banner, for_ms: 500` | Visibility |
| `have_url`, `have_title` | The page |
| `have_text "x", in: status`, `have_value`, `be_checked`, `be_enabled` | One element |
| `have_count 3, in: rows` | A collection declared with `many: true` |
| `send_request method: "POST", url: "/api/save"`, `receive_response status: 200` | One event |
| `download filename: "report.csv"`, `open_popup url: "/receipt"` | One event |
| `log_console level: "error", message: /failed/`, `raise_page_error` | Events and streams |
| `never send_request …`, `never download …`, `never raise_page_error` | Zero matches in the scenario window |
| `have_status`, `have_json`, `have_filename` | A captured resource |
| `match_screenshot "checkout"` | The screenshot, against its baseline |

`have_json` compares the body the way `eq` compares anything: key order does not matter, and a
matcher can stand in for a field — `have_json { id: any(Number), name: "Alice" }, in: saved`. A
single failing body is reported as a diff of the two, unless a matcher stands in somewhere,
where a diff would call a field different even though the expectation accepted it.

Download filename strings use full-string equality in `download`, `capture_download`, and
`have_filename`. Unlike DOM text comparison, filenames preserve leading, trailing, and repeated
whitespace: `"a b.txt"` does not match `"a  b.txt"` or `" a b.txt "`. RegExp filters in
`download` and `capture_download` run against the original filename, with a fresh `lastIndex`
for each comparison, including expressions with `g` or `y` flags.

Request and response event observations intentionally expose only stable matching fields: method,
URL, and response status. A captured response additionally supports status and JSON body reads.
Response headers and non-JSON response bodies, including text and bytes, remain at the explicit raw
boundary; there are no canonical response-header, response-text, or response-bytes helpers. Request
headers and bodies likewise have no canonical matcher. A suite whose claim is specifically about
those native request or response details must use an explicit raw expectation. Native popup opener
relations also remain raw; canonical popup capture observes URL/title/content through its reference.

<!-- phase-d-s3-inventory {"canonical_response_event":["method","URL","status"],"canonical_captured_response":["status","JSON body"],"raw_response":["headers","non-JSON text body","non-JSON bytes body"],"raw_request":["headers","body"],"raw_popup":["native opener relation"],"forbidden_canonical_helpers":["have_response_headers","have_response_text","have_response_bytes"]} -->

Native constraint validity has a canonical boolean observation: use public CSS targets such as
`show by_css("input:valid")` and `show by_css("input:invalid")`. Browser-specific
`validationMessage` strings and individual `ValidityState` properties remain at the explicit raw
boundary; an application-rendered error is therefore useful but is not the only canonical way to
observe validity.

The measured ownership and finalization contracts are deliberately narrower than “all Playwright
behavior”. Popup discovery uses the context `page` event, while delivery uses the captured opener's
`popup` event: an ordinary `context.newPage()` is not a popup, and each captured direct child is
delivered once. Screenshot masks must resolve in the same live page tree as the screenshot subject;
a foreign owner fails as `browser-mask-owner-mismatch`, while a zero-match collection mask is a
valid no-op. One absolute case deadline covers allocation, actions, delegated assertions, captures,
and dialogs. Artifact collection and bounded cleanup have separate cleanup budgets. A resource
whose stop cannot be confirmed keeps the run unsafe and suppresses retries, later cases, and finalization.

Artifact collection records a closed outcome for each collector (`absent`, `saved`, `failed`, or
`timed-out`) before the browser-schema-2 result is finalized. Final attachment transport preserves
that result's attachment order and semantic `expected`, `actual`, `diff`, and `failure` roles; it
does not turn a raw callback's path into civetan-owned evidence.

<!-- phase-d-s3-contracts {"popup":["context page discovers","opener popup delivers","ordinary context.newPage excluded","captured direct child once"],"mask":["same live page tree","browser-mask-owner-mismatch","zero-match collection no-op"],"deadline":["allocation","action","delegated assertion","capture","dialog","artifact collection","bounded cleanup","unsafe suppresses retry later-case finalization"],"artifact":["closed outcome absent saved failed timed-out","browser-schema-2","final attachment order","roles expected actual diff failure"]} -->

Captured response status/body and download filename are immutable, one-shot resource reads.
Civetan sends the driver a closed typed query and reads each `(resource reference, query kind)`
once per attempt. Every member of one `all_of` sees that same immutable result; a retry starts a
new attempt and reads it again. Civetan does not repeatedly call a Playwright resource method
until a deadline. Screenshot matching is also civetan-owned computation, using only the driver's
screenshot capability. Neither form receives a Playwright `Browser`, `BrowserContext`, `Page`,
`Response`, or `Download`, nor a registry `get` escape hatch.

`have_count` accepts only a collection target such as `by_role "row", many: true`. To verify that
one specifically named element is absent, write `should_not show button "Busy"`; to require that
absence for an interval, write `remain_hidden banner, for_ms: 500`. A strict-one target with zero
matches is hidden for these visibility expectations. Its value, text, actions, and other
single-element operations still require exactly one match, and two or more matches are always a
strictness failure.

A missing frame is not a hidden element. Zero matches count as hidden only for the element inside
a `within_frame` scope that exists; the frame itself must exist. `should_not show` waits for the
frame to attach and then judges the element inside it, and fails naming the frame boundary if it
never attaches. `remain_hidden … for_ms:` watches a window that opens when the scenario completes,
so it does not wait for the frame. The window is watched by reading it repeatedly, and a read
that finds the frame missing fails the expectation because there was nothing to observe; this
holds for every interval observation inside a frame, not only for hidden. A frame that goes
away and comes back between two reads is not seen.

Separate `should` statements are separate cases and run the scenario separately. `all_of` runs
it once and reports every failure together:

```coffee
it should all_of
  show text exactly: "Saved"
  send_request method: "POST", url: "/api/save"
  never raise_page_error
```

## When each thing is observed

| Observation | Window |
|---|---|
| State | From the end of the scenario until the deadline |
| Event | From before the scenario until it matches or the deadline |
| Stream | From before the scenario until the scenario ends |
| `never event_or_stream` | From before the scenario until the scenario ends; succeeds only with zero matches |
| A captured event | From immediately before its trigger until the capture completes |
| `for_ms:` | From the end of the scenario, for that long |

Event observers are armed before the first action runs. An event that arrived while the
scenario was running is therefore caught, rather than missed by an observer installed after
the fact.

An event is judged by when it arrived. The first match that arrives before the expectation's
deadline is kept, and it still counts when the scenario runs on past that deadline and settle
reads it later. A match that arrives after the deadline never counts, even when it was waiting in
a buffer for its resource to be bound, or a late timer let it through. A resource bound during the
scenario keeps each buffered event's own arrival time, not the time of the binding. Only an
event that has not arrived yet is waited for, and only for the time that is left. The case
deadline still holds: once the case has run out, an event caught earlier does not make it pass.

`never` turns an event or stream query into a positive zero-match assertion over that complete
scenario window. These are the canonical absence forms:

```coffee
it should never send_request method: "POST", url: "/analytics"
it should never receive_response status: 500
it should never log_console level: "error"
it should never open_popup
it should never download filename: "secret.csv"
it should never raise_page_error
```

Every such observer is armed before the scenario. Members of one `all_of` are all armed first,
then share the same single scenario execution and its end boundary. A resource named by `in:`
must still be bound during that execution; an unbound resource fails with
`browser-resource-unbound` rather than pretending that its missing event stream was empty.

A resource may still be unbound while observers are armed: a capture or raw action can bind it
during the scenario. Immediately after the last awaited action, before a stream is frozen, each
event and stream observation fixes whether its resource was bound. An unbound one fails only its
own expectation as `browser-resource-unbound`; it does not wait for an event timeout or turn other
members of `all_of` into “not judged”. If an action already failed, expectations remain skipped and
no extra unbound-resource failure is added.

Initial visitor contexts and pages are allocated first but their references remain staged. The
executor arms every observer and only then publishes those bindings. Later captures and raw action
outputs register `on_bind` observers before the action; binding publishes a monotonic `bound_at`
and installs direct listeners synchronously before `bind` returns. Execution records call this
coverage `binding-synchronous`.

A from-binding window is rejected with `browser-observation-window-unavailable` if its reference
was already bound before arming and the backend has no history for the gap. A duration opened by a
binding closes at `bound_at + for_ms`; delayed callback continuation does not grant another full
duration.

## `should_not`

`should_not show spinner` waits for the spinner to become hidden after the scenario. It does
**not** mean the spinner never appeared.

Event and stream expectations cannot be negated: "no request like this arrived" is a claim
about everything that did not happen, which no single observation can settle. Say the positive
instead — the request you do expect — or quantify its query with `never`. `should_not never …`
is rejected at runtime as a double negative.

`within_time` cannot wrap `never`, and `never` cannot wrap a `within_time` expectation. `never`
means zero matches across the complete scenario window; shortening that window would call the
unmeasured remainder “absent”, and ignoring the bound would report a limit that was never
applied. Both orders are refused at runtime, including through a factory or a bounded `all_of`.
Keep the scenario within its case deadline or choose a positive event expectation with an
explicit step bound.

`never` and `remain_hidden banner, for_ms: 500` have different windows. `never` watches events
from before the scenario through its end. `remain_hidden … for_ms:` starts after the scenario
and continuously checks element state for the stated duration. Neither spelling substitutes for
the other.

## Recorded screenshots

```coffee
it should match_screenshot "checkout"
it should match_screenshot "the form", in: by_test_id "form"
it should match_screenshot "stable form",
  in: by_test_id("form")
  animations: "disabled"
  caret: "hide"
  mask: [by_test_id("clock")]
  scale: "css"
```

Baselines live under `__screenshots__` beside the spec, named by case, screenshot, project and
platform, and belong in version control. A platform is part of the name because the same page
does not render identically on two of them.

Prefer baselines recorded by civetan itself. Its deliberately small PNG reader verifies chunk
checksums and reads the 8-bit, non-interlaced greyscale/RGB/RGBA forms produced by the supported
Playwright browsers; it does not promise to read every palette, interlaced, high-bit-depth, or
otherwise optimized PNG another tool can create. Image dimensions, total pixels, inflated
scanline bytes, and compressed IDAT bytes are bounded before allocation. Bytes after the zlib
stream are rejected, so an untrusted baseline cannot request input-sized copies or hide an
unused payload after a valid picture.

The first run records and passes, unless `CI` is set, where it fails instead. `-u` re-records.
Reaching a screenshot identity marks its baseline in use before capture: an update whose page
is still changing, or whose capture fails, does not delete the existing version-controlled
baseline. Usage belongs only to the current run: it is cleared when a run starts, after
sweeping, and by an explicit programmatic `reset()`.

A baseline is written only when the case that took it passes, cleanup and every assertion
included, and only once the run finishes. A case that fails records no new baseline and leaves
an existing one as it was, under `-u` too. With `--retries`, each attempt records on its own. A
retry compares against the baseline the run found beside the spec, not against a picture an
earlier attempt took. Only the attempt that passes has its pictures written, and a baseline only
a failed attempt referred to does not count as in use. A case that fails in the end keeps every
baseline it owns, the ones it did not reach included. A run whose owned work could not be
confirmed stopped writes no baselines, as it writes no snapshots.

Baselines are written after the text snapshots and inline rewrites, each on its own. One that
cannot be written, because its directory cannot be made or the file replaced, is named with why
in a `snapshot-error` at the end of the run, which then exits with code 2, as for a snapshot file
that cannot be written. The rest are still written. A screenshot taken after its
case's attempt has ended, or whose attempt ends while its pictures are being taken, is not
recorded or compared, as a late snapshot is not, and the baseline it would have used is kept
from being removed as unused. A screenshot taken in the callback of a resource a `before_all`
created belongs to the case of that suite running at the time (see
[When a snapshot is saved](writing-specs.md#when-a-snapshot-is-saved)).

Two consecutive screenshots must have identical decoded pixels before either is compared against
the baseline, so a page still drawing is not recorded as settled. PNG compression or ancillary
chunks do not make an unchanged picture unstable. Tolerances default to zero:

```coffee
it should match_screenshot "chart", max_ratio: 0.001
it should match_screenshot "chart", per_channel: 2, max_changed: 40
```

`max_changed` measures an absolute count and `max_ratio` compares the changed-pixel fraction
directly, including equality at the written threshold. Supplying both is rejected rather than
silently choosing one, so the threshold a reader sees is the threshold the matcher measures.
`per_channel` may accompany either. `should_not match_screenshot …` is also
rejected: “different from this baseline” does not describe or measure a meaningful visual state;
write a positive screenshot expectation for the state the case should have.

The capture options above map to Playwright's screenshot options. `animations`, `caret`, and
`scale` keep Playwright's names and values. `mask` takes civetan targets (including collection
targets) rather than Playwright `Locator` objects, preserving planning and scope checks. A
`strict-one` mask must resolve to exactly one element. One that matches nothing yet is waited for
until the deadline, then counted again: one match is masked, none fails naming the mask, and two
or more are a strictness failure. A mask that already matches two or more fails at once. A
collection mask may resolve to zero or more and is never waited for. The same options, and the
same wait, are applied to both consecutive stability captures and work for page and locator
screenshots.

Playwright takes the screenshot; civetan stores the baseline and decides what counts as
different. `toHaveScreenshot` is not used — it belongs to the Playwright runner.

When a settled comparison fails, the matcher registers three screenshots in order: `expected`
references the version-controlled baseline in place, `actual` is the exact second capture that
was compared, and `diff` is a civetan-encoded RGBA PNG. Unchanged diff pixels are transparent and
changed pixels are opaque magenta; a dimension change marks the whole actual-sized diff canvas.
Recording, updating, a successful match, or an unsettled pair does not create comparison
artifacts.

### Which baselines a run removes

A baseline goes on the same terms as a recorded text snapshot (see
[When a record is removed](writing-specs.md#when-a-record-is-removed)). Only a run that reaches
every case looks for unused baselines. A run narrowed with `-g`, `-f`, `.only` or
`--browser-project` updates the baselines it reaches under `-u`, removes none, and says nothing
of unused ones. As for the records, `.only` narrows only the run that holds it: under `-j 1` that
is the whole run, and with `-j 2` or more only the worker of its file, so the other files'
baselines are removed and counted as below. A run that reaches every case finds a baseline
unused in two ways only:

- The case that took it passed and no longer takes it: a screenshot it no longer asks for by
  that name, or one only a branch it no longer enters took.
- Its case is gone. The spec loaded completely and no longer declares that case, and the run ran
  the baseline's project for every kind of case (unit or browser) that could have taken it,
  since a picture does not say which.

Without `-u`, the run counts them in a warning. With `-u`, it removes them and says how many.

There is no manifest. The run spells the directory of every case the spec declares, skipped,
todo and filtered-out cases included, from the case's path the way it names a baseline, and
reads each picture in it against that case and the projects its kind ran under. A directory
that no declared case spells, but that is named the way civetan names one, belongs to a case
that is gone. Everything the run cannot put to one owner, under one project, on the platform it
runs on, is kept:

- the baselines of a case that was skipped, left as todo, blocked by its `before_all`, or
  failed, the ones it did not reach included;
- a baseline taken on another platform;
- a baseline whose project the run cannot tell from its name, or of a project it did not run,
  such as one taken out of the registration;
- the baselines of two cases with the same path, and those of a suite hook, which are all filed
  under one directory whichever hook took them;
- anything under `__screenshots__` that is not named the way civetan names a baseline: another
  file in a case's directory, a subdirectory, a directory named some other way. A directory is
  never removed with what is in it; the run removes baselines one file at a time.

The run looks at the baselines of the specs it runs when it starts. One that changes while the
run goes on, from another civetan or an editor, is neither replaced nor removed: it is left as it
is now and named in a warning, and the exit code stays as the cases make it. A baseline that
appears while the run goes on is not removed either. One that `-u` was to remove and could not,
because its directory may not be written, is left where it is and named with why in a
`snapshot-error`, and the run exits with code 2, as for a baseline that cannot be written.

## Reaching past the vocabulary

Anything Playwright can do is reachable, whether or not a word here covers it.

```coffee
it := subject ->
  visitor().does
    raw_playwright_action "resize the editor pane", (runtime) ->
      await runtime.page.mouse.move 400, 200

it should raw_playwright_expectation "keep the editor's width", (runtime) ->
  width := await runtime.page.evaluate -> document.querySelector("#editor").clientWidth
  { pass: width is 400, actual: width, expected: 400 }
```

The callback receives the page, context, reference registry, signal and deadline. It runs once
per attempt at its position in the scenario and appears as `raw` in the report, which is what
the prefix marks: past this point the guarantees above no longer hold.
URL userinfo is not removed from error messages thrown by `raw_playwright_action` or
`raw_playwright_expectation` callbacks.
Reusable TypeScript callbacks can name this boundary with `RawActionBody`,
`RawExpectationBody`, or `RawBrowserRuntime`, all exported from `civetan-dance/browser`.

That `raw` provenance is selected only by writing `raw_playwright_action` or
`raw_playwright_expectation`. Canonical observations, captured-resource matchers, and screenshot
matching appear as `expectation` steps even when civetan implements them with delegated driver
operations. The report records who chose to cross the trust boundary, not which internal
evaluation technique happened to be used. A capture or dialog handler and its trigger form one
reported action step. If that trigger contains a `raw_playwright_action`, the composite step is
therefore `raw`; the outer canonical helper does not hide the author-selected boundary.

`runtime.bind` may bind only references declared in the action's `outputs`, and that authority
ends when the callback's returned Awaitable settles. A timer or retained closure that tries to
bind later receives `browser-raw-bind-expired`; deferred resource creation therefore cannot move
the scenario's Run-complete boundary.

When a raw expectation closes over a reference or target, declare it in the optional
`resources: [...]` or `targets: [...]` metadata. Canonical captured-resource and screenshot
expectations do this automatically, allowing planning to validate every name before allocation.

An action's description is read in `When`, so it names the step: `"resize the editor pane"`. An
expectation's is read after `should`, so it completes that sentence: `"keep the editor's width"`,
not `"the editor kept its width"`.

## Reading a failure

```text
When
  ✓ visit "/dashboard"
  ✗ click button "Save"
      locator.click: Error: strict mode violation: getByRole('button', { name: 'Save' })
      resolved to 2 elements
Then
  - remaining expectations were not judged
Artifacts
  failure screenshot "primary page"  node_modules/.cache/civetan/browser/…/0-0-0-failure-page.png
```

`When` lists the actions in the order they ran. `Then` lists the observations that were armed
and the expectations that were judged. An expectation the run never reached says so rather
than reporting a failure nothing measured.

Artifacts are collected before anything closes, because a download does not survive its
context. A failed attempt keeps a screenshot, one Playwright trace for each visitor context,
and an ARIA snapshot of the primary page. The defaults are equivalent to:

```coffee
register_browser_driver create_playwright_driver(), {
  trace: "on-failure"
  aria_snapshot: "on-failure"
}
```

Failure screenshot and ARIA collection each use their allocated cleanup budget, even after the
case deadline expires. Their native Playwright calls receive the remaining cleanup time.
Collection can time out; retry and later cases require confirmation that the underlying work
has stopped. Passing a native timeout, or ending a JavaScript wait, does not provide that confirmation.

`trace` accepts `"off"`, `"on"`, or `"on-failure"`. `"on-failure"` records while the case runs
but discards successful traces; `"on"` keeps traces for successful attempts too. Trace files
remain Playwright `.zip` archives.

Traces are Playwright evidence, not redacted reports. With source and network recording they can
contain spec source, request and response headers, and bodies. Treat them as sensitive artifacts,
or use `trace: "off"` when that evidence must not be retained.

Open one without civetan-specific tooling:

```sh
npx playwright show-trace <path>
```

`aria_snapshot` accepts `"off"` or `"on-failure"`. Its default writes the primary page's
`page.ariaSnapshot()` text beside a failure. Because that text describes roles and accessible
names, it uses the same vocabulary as a strict target failure such as `button "Save"` matching
two elements, while staying much shorter than the page's complete HTML. Both settings use the
configured `artifacts` root (default `node_modules/.cache/civetan/browser`).

Each attachment may carry a semantic `role` and a matcher `name`. `expected` refers directly to
the version-controlled baseline beside the spec; civetan does not copy it. Failed comparison
evidence uses `actual` for the exact image or value judged by the matcher and `diff` for the
derived difference, both below the configured `artifacts` root. The full-page screenshot taken
after an attempt has already failed is instead `failure`: it may show a later state and is never
reported as the matcher's `actual`. Traces and ARIA snapshots normally have no role because they
are neither side of a matcher comparison.

Civetan-owned computed expectations can register such evidence through their narrow internal
runtime. For `actual`, `diff`, and `failure`, that boundary accepts bytes and writes them atomically
below the configured artifact root; it does not accept a caller-completed path. For `expected`, it
accepts the baseline path and references that file in place, refusing a supposed baseline below
the artifact root. One attempt-wide allocator gives concurrent expectations and backend-collected
artifacts distinct ordinals. Registrations from concurrent expectations are merged into the
attempt in expectation source order, before backend-collected attempt artifacts.
`raw_playwright_expectation` deliberately does not receive this attachment sink. Raw code can
inspect Playwright and return a verdict, but it cannot make an author-selected callback look like
canonical evidence with civetan-owned provenance.

An expected baseline must already be a regular file outside the artifact root and have one hard
link. Produced destinations reject symbolic-link components when reserved and again before they
are published. This portable path API is not a strong same-user sandbox: a process with permission
to replace a reserved destination's parent can redirect a backend that writes to the completed
path. Publication is then rejected, but civetan does not claim to find or remove bytes written
outside the root. Removing that boundary requires a dirfd/openat-style native helper or a backend
contract that returns bytes or a sink-owned handle instead of accepting a completed path.

Generated readable baseline components and complete artifact path components, including generated
trace filenames, follow the same secrecy rule as generated URL descriptions: URL username and
password are removed, while query text is retained. Both the readable artifact component and its
adjacent hash use the userinfo-free value.

Strings written by the user are a different boundary. Case `name`, `full`, and `path`, project
names, `match_screenshot` names, and `source.text` appear in JSON and documentation output exactly
as written. Civetan does not guess which parts of those strings are secret: changing case identity
would also change `--grep` behavior and snapshot keys. Trace contents and query tokens are likewise
not redacted. Treat user-authored names, reports, and traces as sensitive when they may be shared.

## Deadlines

### Static ownership check

`node scripts/browser-await-architecture.mjs` compiles every `src/*.civet` module to temporary
TypeScript and exits non-zero when it finds an ownership violation. The check uses TypeScript
declaration identity, not method-name spelling. Its closed canonical-driver method inventory is
tested against `BROWSER_DRIVER_AWAITABLE_METHODS`; promised Playwright methods are identified from
Playwright's declarations.

For those identified calls, the check requires the complete call to be the body of a zero-argument
producer passed directly to the matching ownership constructor. It also inspects the producer
body, all four Promise aggregators (`all`, `allSettled`, `race`, and `any`), separately started
calls, and implementations in reachable local TypeScript modules. An asynchronous or `any`-typed
call whose implementation cannot be followed is rejected.

This is a static guarantee over the compiled Civet graph, not a proof about arbitrary JavaScript at
runtime. It cannot see work hidden by reflection, `eval`, mutation after type checking, unscanned
`.mjs` code, or the internals of dependencies. A typed synchronous dependency call is trusted not
to return awaitable work. User-supplied callbacks and an internal structurally typed ownership
capsule cannot be followed to an implementation. Each such exception must use the single local
form `architecture: opaque-owned-producer <reason>`; the comment applies only to the nearby owned
producer. `node scripts/browser-await-architecture.mjs --list-waivers` lists every use. There is no
unannotated fallback for an opaque awaitable call.

Actions and expectations share the case deadline (`-t`), and a per-step timeout can only
shorten it. Put the same `within_time` combinator around either kind of step:

```coffee
within_time 500, click button "Save"
within_time 2000, show text exactly: "Saved"
within_time 2000, all_of(show(text(exactly: "Saved")), have_title("Receipt"))
```

The step is reported as `within_time 500ms, …`, making this temporal bound visibly different
from `within dialog("Settings"), button "Save"`, which selects a location. The duration must be
a positive finite number no larger than 2,147,483,647ms. A step that already has a local limit
cannot be wrapped again. If the case deadline is sooner, it remains the one deadline; civetan
creates a local timer only when the step bound is the earlier instant. An `all_of` containing `never`
cannot be wrapped: shortening even one such member would call the unmeasured rest of the scenario
window “absent”. A delegated assertion is given the remaining time and does its own waiting.

A step's N starts where that step starts to observe:

| Bounded step | N counts from |
|---|---|
| Action | The action's start |
| Event | Its observer being armed, before the scenario |
| Stream, such as `log_console` | Its observer being armed, before the scenario; freezing it after the scenario spends the same N |
| State | The start of its judgment, after the scenario |
| Computed or raw expectation | The start of its run, after the scenario |
| `all_of` | The first of its members to start, as above |

Wrapping `all_of` gives the whole compound one absolute deadline shared by every member. It starts
when its first member starts, once: members that start later share it and do not get N of their
own. Browser allocation is not part of any N, though it still spends the case deadline. A nested
`within_time` group starts with its first member too, and ends at the earliest of its own N, its
enclosing groups' deadlines, and the case deadline.

An event is armed before the scenario, so a group with an event member starts before the
scenario, and the scenario's time comes out of its N. Here the request must arrive within 2000ms
of arming, and the text must show by the same instant, however long the scenario took:

```coffee
within_time 2000, all_of(send_request(method: "POST"), show(text(exactly: "Saved")))
```

A stream member starts the group at its arm in the same way, and is frozen after the scenario on
the group's deadline. So in `within_time 2000, all_of(log_console(level: "error"), …)` a scenario
that runs past 2000ms leaves no time to freeze the stream, and that member fails as out of time.

To give the state its own 2000ms after the scenario, bound the member rather than the group:

```coffee
all_of(within_time(2000, send_request(method: "POST")), within_time(2000, show(text(exactly: "Saved"))))
```

For operations with a native timeout, the Playwright driver recalculates the remaining time
immediately before the call.
Frame resolution and both ends of a drag spend the action's budget; screenshot mask measurements,
and the wait for a strict-one mask that has not attached, spend the screenshot's budget. None of these steps starts a fresh timeout for the final operation.
An expired or aborted budget prevents new native work. Only an unlimited budget maps to
Playwright's `timeout: 0`; an expired finite budget never does.

Arming observations, captures, and dialog handlers; waiting for captures and dialogs; responding
to dialogs; and verifying dialog cardinality all spend that same step budget. The executor races
each driver await against the deadline, and the Playwright dialog adapter also bounds the native
`accept` or `dismiss` response itself.

Browser launch, context creation, and page creation spend that same deadline. A run allocation
is shared, but each case waits with its own remaining budget; one short case cannot impose its
deadline on another waiter. Playwright's independent launch timeout is disabled, so a failure is
attributed to the case clock rather than to a second competing clock. The execution capsule owns
one timer for the absolute case deadline; the runner and managed allocations observe its abort
signal instead of scheduling timers for the same instant. If an allocation answers after its
deadline, civetan closes the late resource immediately and waits for that recovery during bounded
cleanup. A retry starts only
after recovery is confirmed; if allocation or cleanup never answers, the attempt is left-running
and no retry is started beside it.

The browser driver reports whether a verdict came from its native assertion or from a canonical
comparison of one acquired value. A successful Playwright assertion is final for that observation:
Civetan does not call `textContent`, `inputValue`, or another measurement API afterwards to reconstruct
its operand. The report records `verdict_basis: backend-assertion` and `actual_evidence: unavailable`.
Failure payloads may carry diagnostic values, which do not override the native verdict. ARIA snapshot
comparison uses the single snapshot as a canonical operand. See [the JSON contract](json-reporter.md)
for the permitted basis/evidence combinations and validation rules.

An expectation that is never satisfied therefore answers exactly as the case runs out. When it
does, the case has the cleanup limit — the same two seconds `after` and `close` get — to stop and
report. What you read is the answer the backend gave, what it expected and what it found. Once
underlying work is confirmed stopped, the cases after it in the file can run. A callback that
ignores being told to stop never answers, so its case is a timeout and the rest of its file is
not run: nothing here can promise that the stray work has let go.
