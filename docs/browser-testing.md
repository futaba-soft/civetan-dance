# Browser testing

Browser specs are written in the same shape as every other spec: conditions, an action, and
what should be true afterwards. Playwright drives the browser; civetan-dance owns the language
and decides when each step runs.

```coffee
import { describe, given, subject, should } from "civetan-dance"
import { browse, button, click, show, text, visit } from "civetan-dance/browser"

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

A run with `--browser` sets the file timeout to 0 unless you pass `--file-timeout` yourself.
The default 60s covers loading a file and every case in it, which suits a unit suite and kills
a working browser file.

## The words

Everything below comes from `civetan-dance/browser`. They are a separate import because
`text`, `click`, `select` and `status` are names a project is likely to have already; adding
`civetan-dance/browser/globals` to a tsconfig makes them global for specs that want that
(`npx civetan --init --browser-globals`).

### Targets

| | |
|---|---|
| `button "Save"`, `link`, `textbox`, `combobox`, `searchbox`, `checkbox`, `radio`, `dialog`, `heading` | By role and accessible name |
| `by_role "switch", name: "Dark mode"` | Any role |
| `by_label`, `by_placeholder`, `by_alt_text`, `by_title`, `by_test_id`, `by_css`, `by_xpath` | The mechanism is in the name |
| `text exactly: "Saved"`, `text containing:`, `text matching: /re/` | How the text matches is said, not defaulted |
| `within dialog("Settings"), button "Save"` | A target inside another |
| `same_element button("Subscribe"), by_title "Subscribe"` | One element satisfying both |
| `one_of button("Continue"), dialog("Security")` | Exactly one of them resolves |
| `first link "Result"`, `last link "Result"` | |
| `item_number 3, in: rows` | One-based |
| `at_index 2, in: rows` | Zero-based |

Every string matches **exactly**. Playwright's own default differs per API; inheriting that
would make one word mean something another does not.

### Actions

```coffee
visit "/dashboard"      # go_back, go_forward and reload take no argument and are written bare
click button "Next"
check checkbox "Subscribe"
hover link "Account"
fill "alice@example.com", in: textbox "Email"
select "Admin", in: combobox "Role"
press "Enter", in: searchbox "Search"
upload "avatar.png", to: by_label "Avatar"
drag from: card("A"), to: column "Done"
click target: button("Menu"), mouse_button: "right"
```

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
    capture_popup receipt, from: click link "Receipt"
    capture_response saved, method: "POST", url: "/api/save", from: click button "Confirm"

it should all_of
  have_url "/receipt", in: receipt
  have_status 200, in: saved
```

A reference is a name, not a page. What it stands for exists only while one attempt runs.

### Expectations

| | |
|---|---|
| `show target`, `remain_hidden banner, for_ms: 500` | Visibility |
| `have_url`, `have_title` | The page |
| `have_text "x", in: status`, `have_value`, `have_count 3, in: rows`, `be_checked`, `be_enabled` | An element |
| `send_request method: "POST", url: "/api/save"`, `receive_response status: 200` | One event |
| `download filename: "report.csv"`, `open_popup url: "/receipt"` | One event |
| `log_console level: "error", message: /failed/`, `have_no_page_errors` | A stream |
| `have_status`, `have_json`, `have_filename` | A captured resource |
| `match_screenshot "checkout"` | The picture, against the one recorded |

Separate `should` statements are separate cases and run the scenario separately. `all_of` runs
it once and reports every failure together:

```coffee
it should all_of
  show text exactly: "Saved"
  send_request method: "POST", url: "/api/save"
  have_no_page_errors
```

## When each thing is observed

| Observation | Window |
|---|---|
| State | From the end of the scenario until the deadline |
| Event | From before the scenario until it matches or the deadline |
| Stream | From before the scenario until the scenario ends |
| A captured event | From immediately before its trigger until the capture completes |
| `for_ms:` | From the end of the scenario, for that long |

Event observers are armed before the first action runs. An event that arrived while the
scenario was running is therefore caught, rather than missed by an observer installed after
the fact.

## `should_not`

`should_not show spinner` waits for the spinner to become hidden after the scenario. It does
**not** mean the spinner never appeared.

Negating an event is refused. "It did not happen" needs a complete window to be true in, and
an expectation has no such window; write the positive expectation for what should have
happened instead. Negating a stream is refused for the same reason, and points at the positive
form — `have_no_page_errors` is one. Continuous absence is said with an interval:
`remain_hidden banner, for_ms: 500`.

## Recorded pictures

```coffee
it should match_screenshot "checkout"
it should match_screenshot "the form", in: by_test_id "form"
```

The baseline is written beside the spec, in `__screenshots__`, named by the case, the picture,
the project and the platform — a screenshot taken on one platform is not the same picture on
another, and a baseline that silently means "whichever machine recorded it" is one nobody else
can check. Baselines belong in version control, like recorded snapshots.

The first run records and passes, unless `CI` is set in the environment, in which case it fails
and says so. `-u` replaces what is recorded.

Two pictures are taken and must agree before either is compared: one alone cannot tell a
settled page from a page still drawing. Nothing is allowed to drift by default; a spec that
needs room says how much:

```coffee
it should match_screenshot "chart", max_ratio: 0.001
it should match_screenshot "chart", per_channel: 2, max_changed: 40
```

Playwright's own `toHaveScreenshot` is not used: it belongs to the Playwright runner and reads
that runner's configuration. The picture comes from the browser; when a baseline may be
written, when it may be replaced, and what counts as different are civetan's.

## Reaching past the vocabulary

Anything Playwright can do is reachable, whether or not a word here covers it.

```coffee
it := subject ->
  visitor().does
    raw_playwright_action "resize the editor pane", (runtime) ->
      await runtime.page.mouse.move 400, 200

it should raw_playwright_expectation "the editor kept its width", (runtime) ->
  width := await runtime.page.evaluate -> document.querySelector("#editor").clientWidth
  { pass: width is 400, actual: width, expected: 400 }
```

The callback receives the page, the context, the reference registry, an `AbortSignal`, and the
remaining deadline. It runs at its position in the scenario, once per attempt. Raw steps appear
as raw in the report: the `raw_` prefix marks where the guarantees of the ordinary IR stop.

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
  screenshot  node_modules/.cache/civetan/browser/…/0-0-failure.png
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

`trace` accepts `"off"`, `"on"`, or `"on-failure"`. `"on-failure"` records while the case runs
but discards successful traces; `"on"` keeps traces for successful attempts too. Trace files
remain Playwright `.zip` archives and can be opened without civetan-specific tooling:

```sh
npx playwright show-trace <path>
```

`aria_snapshot` accepts `"off"` or `"on-failure"`. Its default writes the primary page's
`page.ariaSnapshot()` text beside a failure. Because that text describes roles and accessible
names, it uses the same vocabulary as a strict target failure such as `button "Save"` matching
two elements, while staying much shorter than the page's complete HTML. Both settings use the
configured `artifacts` root (default `node_modules/.cache/civetan/browser`).

## Deadlines

A case has one deadline, and everything inside it shares that:

```text
case deadline (-t / --timeout)
├─ action override
└─ expectation override
```

No override can exceed what the case has left. A backend assertion is delegated once with the
remaining time and does its own waiting; civetan does not poll around it.
