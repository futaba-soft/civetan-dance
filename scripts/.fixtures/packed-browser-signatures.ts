import {
  browse,
  all_of,
  button,
  click,
  create_playwright_driver,
  have_title,
  register_browser_driver,
  show,
  type BrowserDriverRegistrationHandle,
  type Expectation,
  type PlaywrightConfiguration,
  type RawBrowserRuntime,
  type Scenario,
  type Visitor,
} from "civetan-dance/browser"
import type { Page } from "playwright"
// @ts-expect-error TS2305: no exported member 'BrowserDriver'
import type { BrowserDriver } from "civetan-dance/browser"

void browse

const exactConfiguration = {
  project: "packed-consumer",
  browser: "chromium",
  headless: true,
  base_url: "https://example.test",
  launch_options: { channel: "chromium", args: ["--disable-gpu"] },
  context_options: { viewport: { width: 1280, height: 720 }, locale: "ja-JP" },
  artifacts: "artifacts",
  trace: "on-failure",
  aria_snapshot: "on-failure",
} satisfies PlaywrightConfiguration

void exactConfiguration

const handle: BrowserDriverRegistrationHandle =
  register_browser_driver(create_playwright_driver())
const configuredRegistration: BrowserDriverRegistrationHandle =
  register_browser_driver(create_playwright_driver(), exactConfiguration)

handle.cancel()
configuredRegistration.cancel()

declare const runtime: RawBrowserRuntime
const nativePage: Page = runtime.page
void nativePage

const expectations: Expectation[] = [
  show(button("Save")),
  have_title("Packed consumer"),
  all_of(show(button("Save")), all_of(have_title("Packed consumer"))),
]
void expectations

const acceptVisitor = (visitor: Visitor): Visitor => visitor
const acceptScenario = (scenario: Scenario): Scenario => scenario
const packedVisitor = acceptVisitor(browse())
const packedScenario = acceptScenario(packedVisitor.does())
void packedScenario

// @ts-expect-error TS2561: 'brower' does not exist in type 'PlaywrightConfiguration'
const misspelledConfiguration: PlaywrightConfiguration = { brower: "chromium" }
void misspelledConfiguration

// @ts-expect-error TS2322: Type 'string' is not assignable to type 'boolean | undefined'
const stringHeadless: PlaywrightConfiguration = { headless: "yes" }
const nestedHeadless: PlaywrightConfiguration = {
  // @ts-expect-error TS2322: Type 'false' is not assignable to type 'undefined'
  launch_options: { headless: false },
}
void stringHeadless
void nestedHeadless

// @ts-expect-error TS2345: Argument of type 'number' is not assignable to parameter of type 'Expectation'
all_of(1)
// @ts-expect-error TS2345: Target<"strict-one">' is not assignable to parameter of type 'Expectation'
all_of(button("Save"))
// @ts-expect-error TS2345: ClickAction' is not assignable to parameter of type 'Expectation'
all_of(click(button("Save")))

const expectationFactory = (): Expectation => show(button("Save"))
// @ts-expect-error TS2345: () => Expectation' is not assignable to parameter of type 'Expectation'
all_of(expectationFactory)

const visitorForCloning = browse()
// @ts-expect-error TS2741: Property 'identity' is missing | required in type 'Visitor'
const literalVisitor: Visitor = { family: "visitor", does: visitorForCloning.does }
// @ts-expect-error TS2741: Property 'identity' is missing | required in type 'Visitor'
const spreadVisitor: Visitor = { ...visitorForCloning }
// @ts-expect-error TS2741: Property 'identity' is missing | required in type 'Visitor'
const assignedVisitor: Visitor = Object.assign({}, {
  family: visitorForCloning.family,
  does: visitorForCloning.does,
})
void literalVisitor
void spreadVisitor
void assignedVisitor

// @ts-expect-error TS2741: Property 'identity' is missing | required in type 'Scenario'
const literalScenario: Scenario = { ...packedScenario, description: "forged scenario" }
// @ts-expect-error TS2741: Property 'identity' is missing | required in type 'Scenario'
const spreadScenario: Scenario = { ...packedScenario }
// @ts-expect-error TS2739: missing the following properties from type 'Scenario'
const assignedScenario: Scenario = Object.assign({}, {
  family: packedScenario.family,
  description: packedScenario.description,
  source: packedScenario.source,
})
void literalScenario
void spreadScenario
void assignedScenario

const factoryToken = create_playwright_driver()
// @ts-expect-error TS2353: 'contract_version' does not exist in type 'PlaywrightDriverIdentity'
register_browser_driver({ contract_version: 5 })
// @ts-expect-error TS2345: Property 'identity' is missing in type '{}'
register_browser_driver({ ...factoryToken })
class DriverImpostor {}
// @ts-expect-error TS2345: Property 'identity' is missing in type 'DriverImpostor'
register_browser_driver(new DriverImpostor())

// @ts-expect-error TS2339: Property 'start_run' does not exist on type 'PlaywrightDriverToken'
factoryToken.start_run
