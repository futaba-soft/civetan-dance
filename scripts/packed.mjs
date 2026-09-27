#!/usr/bin/env node
// What a consumer gets, asked of the tarball rather than of the working tree.
//
// Every other test runs against this repository, where the package resolves to itself and
// every file is present whether or not it ships. The questions here cannot be asked that
// way: what `files` left out, what `exports` refuses, whether the declarations stand on
// their own once the sources are gone.
//
// Not part of `npm test`: packing runs the build and installing takes a couple of seconds,
// and a build that rewrote dist underneath a running test would be its own kind of wrong.
// CI runs it separately, and so can you: `npm run test:packed`.
import { execFileSync } from "node:child_process"
import {
  existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync,
} from "node:fs"
import { fileURLToPath, pathToFileURL } from "node:url"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { browser_global_names } from "../bin/browser-global-surface.mjs"
import { installed_package_boundary } from "./installed-package-boundary.mjs"
import {
  packed_diagnostic_expectations, packed_diagnostic_matches,
} from "./packed-diagnostic.mjs"

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
// `npm publish` puts its own settings in the environment, and a publish that is only
// rehearsing sets dry-run among them. The pack below would inherit it, name a tarball, and
// write nothing — and this whole check is about a tarball that exists.
const NPM_ENV = {
  ...process.env,
  npm_config_dry_run: "",
  npm_config_cache: join(tmpdir(), "civetan-npm-cache"),
}
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args,
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: NPM_ENV, ...opts })

let failures = 0
const asked = (what, fn) => {
  try {
    const said = fn()
    if (said === true) return console.log(`  \x1b[32m✓\x1b[0m ${what}`)
    console.log(`  \x1b[31m✗\x1b[0m ${what}\n      ${said}`)
  } catch (e) {
    // stderr first: a failed command puts its reason there, and e.message is only the
    // command line that produced it.
    const why = String(e.stderr || e.stdout || e.message).trim() || String(e.message)
    console.log(`  \x1b[31m✗\x1b[0m ${what}\n      ${why.split("\n").slice(0, 8).join("\n      ")}`)
  }
  failures++
}

const work = mkdtempSync(join(tmpdir(), "civetan-packed-"))
try {
  // Built first and packed without scripts, so nothing rewrites dist while this runs.
  run(process.execPath, [join(ROOT, "scripts/build.mjs")], { cwd: ROOT })
  // --json rather than the last line of the output: inside a publish, npm writes more
  // than the filename there, and the last line is then something else entirely.
  const named = JSON.parse(run("npm",
    ["pack", "--ignore-scripts", "--json", "--pack-destination", work], { cwd: ROOT }))[0].filename
  const tarball = join(work, named)
  const extracted = join(work, "tarball")
  mkdirSync(extracted)
  run("tar", ["xzf", tarball, "-C", extracted])
  const expectedPackage = join(extracted, "package")

  const dryRun = JSON.parse(run("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"],
    { cwd: ROOT }))[0].files.map((entry) => `package/${entry.path}`).sort()

  const consumer = join(work, "consumer")
  mkdirSync(join(consumer, "spec"), { recursive: true })
  const put = (path, text) => writeFileSync(join(consumer, path), text)
  put("package.json", '{ "name": "consumer", "private": true, "type": "module" }\n')
  run("npm", ["install", "--no-audit", "--no-fund", "--no-package-lock", tarball], { cwd: consumer })
  const installed = join(consumer, "node_modules/civetan-dance")
  const civetan = join(consumer, "node_modules/.bin/civetan")

  console.log("\n  what ships")
  const listed = run("tar", ["tzf", tarball]).split("\n").filter(Boolean)
  asked("npm pack --dry-run names the exact tarball contents", () => {
    const packed = listed.filter((entry) => entry !== "package/").sort()
    return packed.join("\n") === dryRun.join("\n")
      || `dry-run-only: ${dryRun.filter((entry) => !packed.includes(entry))}; tar-only: ${packed.filter((entry) => !dryRun.includes(entry))}`
  })
  asked("the README's linked guides ship", () => {
    const guides = ["docs/cli.md", "docs/execution.md", "docs/writing-specs.md"]
    const missing = guides.filter((f) => !listed.includes(`package/${f}`))
    return missing.length === 0 || `missing: ${missing}`
  })
  // Redistributing someone else's file carries their terms with it, and dropping the file
  // that holds them is the kind of mistake only the tarball can show.
  asked("the notices for what dist/vendor holds ship", () =>
    listed.includes("package/THIRD_PARTY_NOTICES.md") || "THIRD_PARTY_NOTICES.md is missing")
  asked("the notice names every shipped vendored implementation", () => {
    const vendored = listed.filter((entry) => entry.startsWith("package/dist/vendor/"))
      .map((entry) => entry.slice("package/".length))
    const notice = readFileSync(join(installed, "THIRD_PARTY_NOTICES.md"), "utf8")
    const unnamed = vendored.filter((entry) => !notice.includes(entry))
    return unnamed.length === 0 || `not named: ${unnamed}`
  })
  asked("no Civet source", () =>
    listed.every((f) => !f.endsWith(".civet")) || `shipped: ${listed.filter((f) => f.endsWith(".civet"))}`)
  asked("no src directory", () =>
    listed.every((f) => !f.startsWith("package/src/"))
      || `shipped: ${listed.filter((f) => f.startsWith("package/src/"))}`)
  asked("no source maps", () => {
    const mapped = walk(join(installed, "dist"))
      .filter((f) => readFileSync(f, "utf8").includes("//# sourceMappingURL="))
    return mapped.length === 0 || `mapped: ${mapped}`
  })
  asked("nothing names the machine it was built on", () => {
    const leaked = walk(installed).filter((f) => readFileSync(f, "utf8").includes(ROOT))
    return leaked.length === 0 || `leaked: ${leaked}`
  })

  console.log("\n  what a consumer reaches")
  // Against what this repository builds, not against a list kept here: which names belong in
  // public.civet is spec/public-api.spec.civet's question. This one is whether `files` and
  // `exports` deliver them.
  const ours = Object.keys(await import(pathToFileURL(join(ROOT, "dist/public.js")).href)).sort()
  const browserOurs = Object.keys(
    await import(pathToFileURL(join(ROOT, "dist/browser-public.js")).href)
  ).sort()
  asked("the root export is what this repository built", () => {
    const names = JSON.parse(node(consumer,
      'const m = await import("civetan-dance"); console.log(JSON.stringify(Object.keys(m).sort()))'))
    const missing = ours.filter((n) => !names.includes(n))
    const extra = names.filter((n) => !ours.includes(n))
    return (!missing.length && !extra.length) || `missing ${missing} / extra ${extra}`
  })
  asked("the browser export is what this repository built", () => {
    const names = JSON.parse(node(consumer,
      'const m = await import("civetan-dance/browser"); console.log(JSON.stringify(Object.keys(m).sort()))'))
    const missing = browserOurs.filter((n) => !names.includes(n))
    const extra = names.filter((n) => !browserOurs.includes(n))
    return (!missing.length && !extra.length) || `missing ${missing} / extra ${extra}`
  })
  for (const deep of ["civetan-dance/dist/index.js", "civetan-dance/src/index.civet"]) {
    asked(`${deep} is refused`, () =>
      node(consumer, `await import("${deep}").then(() => console.log("resolved"),
        (e) => console.log(e.code))`).trim() === "ERR_PACKAGE_PATH_NOT_EXPORTED"
        || "it resolved")
  }

  console.log("\n  running specs")
  put("civetconfig.json",
    '{ "parseOptions": { "coffeeComment": true, "operators": ["should", "should_not"] } }\n')
  put("spec/a.spec.civet",
    'import { describe, subject, should, eq, include } from "civetan-dance"\n\n'
    + 'describe "consumer", ->\n  it := subject -> [1, 2, 3]\n  it should include 2\n  it should eq [1, 2, 3]\n')
  asked("the CLI runs a spec", () =>
    run(civetan, ["spec"], { cwd: consumer }).includes("2 passed") || "it did not pass")

  put("civetconfig.json",
    '{ "parseOptions": { "coffeeComment": true, "operators": ["should", "should_not"] },\n'
    + '  "civetan": { "globals": true } }\n')
  put("spec/a.spec.civet",
    'describe "no imports", ->\n  it := subject -> 1 + 1\n  it should eq 2\n')
  asked("globals let a spec drop its imports", () =>
    run(civetan, ["spec"], { cwd: consumer }).includes("1 passed") || "it did not pass")

  put("civetconfig.json",
    '{ "parseOptions": { "coffeeComment": true, "operators": ["should", "should_not"] },\n'
    + '  "civetan": { "globals": true, "browserGlobals": true } }\n')
  put("spec/a.spec.civet",
    'describe "browser globals", ->\n  it := subject -> [button("Save").description, "status" in globalThis]\n'
    + '  it should eq [\'button "Save"\', false]\n')
  asked("browser globals install the collision-free surface", () =>
    run(civetan, ["spec"], { cwd: consumer }).includes("1 passed") || "it did not pass")

  asked("packed registration rejects an arbitrary structural backend", () => {
    const message = node(consumer,
      'const { register_browser_driver } = await import("civetan-dance/browser")\n'
      + 'try { register_browser_driver({ contract_version: 5 }) }\n'
      + 'catch (error) { console.log(error.message) }')
    return message.trim() === "register_browser_driver needs a factory-created Playwright driver"
      || `unexpected rejection: ${message.trim() || "registration did not reject"}`
  })
  asked("packed registration rejects an unknown top-level configuration key", () => {
    const message = node(consumer,
      'const { create_playwright_driver, register_browser_driver } = await import("civetan-dance/browser")\n'
      + 'try { register_browser_driver(create_playwright_driver(), { brower: "chromium" }) }\n'
      + 'catch (error) { console.log(error.message) }').trim()
    return message === "Playwright configuration has unknown key brower"
      || `unexpected rejection: ${message || "registration did not reject"}`
  })
  asked("packed registration rejects an invalid owned configuration value", () => {
    const message = node(consumer,
      'const { create_playwright_driver, register_browser_driver } = await import("civetan-dance/browser")\n'
      + 'try { register_browser_driver(create_playwright_driver(), { headless: "yes" }) }\n'
      + 'catch (error) { console.log(error.message) }').trim()
    return message === "Playwright configuration headless needs a boolean"
      || `unexpected rejection: ${message || "registration did not reject"}`
  })

  console.log("\n  types")
  // The version this repository typechecks against, so the answer does not change with
  // whatever npm hands out today.
  const { devDependencies } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
  run("npm", ["install", "--no-audit", "--no-fund", "--no-package-lock", "-D",
    `typescript@${devDependencies.typescript}`, `@types/node@${devDependencies["@types/node"]}`],
    { cwd: consumer })
  const packedBrowserFixture = join(ROOT, "scripts/.fixtures/packed-browser-signatures.ts")
  const packedBrowserSource = existsSync(packedBrowserFixture)
    ? readFileSync(packedBrowserFixture, "utf8") : ""
  asked("the packed browser signature fixture resolves only the installed browser entry", () => {
    if (!packedBrowserSource) return "packed browser signature fixture is missing"
    const imports = [...packedBrowserSource.matchAll(/from\s+["']([^"']+)["']/g)]
      .map((match) => match[1])
    const browserImport = imports.find((specifier) =>
      specifier === "civetan-dance/browser" || specifier.includes("browser-public"))
    if (!browserImport) return "fixture has no browser entry import to resolve"
    put("packed-browser-signatures.ts", packedBrowserSource)
    const resolved = JSON.parse(node(consumer,
      'import { createRequire } from "node:module"\n'
      + 'import { pathToFileURL } from "node:url"\n'
      + 'import ts from "typescript"\n'
      + 'const fixture = process.cwd() + "/packed-browser-signatures.ts"\n'
      + 'const specifier = process.argv[1]\n'
      + 'const runtime = createRequire(pathToFileURL(fixture)).resolve(specifier)\n'
      + 'const declaration = ts.resolveModuleName(specifier, fixture, { moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext }, ts.sys).resolvedModule?.resolvedFileName\n'
      + 'console.log(JSON.stringify({ runtime, declaration }))', browserImport))
    if (Object.values(resolved).some((path) => !path))
      return `installed entry did not resolve: ${JSON.stringify(resolved)}`
    const boundary_options = {
      consumer, installed, resolved, expected_package: expectedPackage,
    }
    const boundary = installed_package_boundary(boundary_options)
    if (!boundary.ok) return boundary.reason
    const observed = boundary.observation
    if (!observed)
      return "[S2-F4-BOUNDARY-WIRING] installed boundary returned no observation receipt"
    return observed.physical_installed === realpathSync(installed) &&
      observed.physical_consumer === realpathSync(consumer) &&
      observed.installed_entries > 0 && observed.installed_entries === observed.expected_entries &&
      Object.keys(observed.resolved).sort().join() === Object.keys(resolved).sort().join()
      || "[S2-F4-BOUNDARY-WIRING] installed boundary returned no matching observation receipt"
  })
  put("root-only.ts",
    'import { subject, should, eq, type Subject } from "civetan-dance"\n'
    + 'const value: Subject<number> = subject(() => 2)\nshould(value, eq(2))\n')
  put("tsconfig.root-only.json", JSON.stringify({
    compilerOptions: {
      strict: true, target: "ES2023", module: "preserve", moduleResolution: "bundler",
      noEmit: true, skipLibCheck: false, lib: ["ES2023"], types: ["node"],
    },
    files: ["root-only.ts"],
  }, null, 2) + "\n")
  asked("the root entry typechecks without playwright installed", () => {
    if (existsSync(join(consumer, "node_modules/playwright"))) return "npm installed the optional peer"
    run(join(consumer, "node_modules/.bin/tsc"), ["-p", "tsconfig.root-only.json"], { cwd: consumer })
    return true
  })
  run("npm", ["install", "--no-audit", "--no-fund", "--no-package-lock", "-D",
    `playwright@${devDependencies.playwright}`], { cwd: consumer })
  put("tsconfig.packed-browser-signatures.json", JSON.stringify({
    compilerOptions: {
      strict: true, target: "ES2023", module: "preserve", moduleResolution: "bundler",
      noEmit: true, skipLibCheck: false, lib: ["ES2023", "DOM"], types: ["node"],
    },
    files: ["packed-browser-signatures.ts"],
  }, null, 2) + "\n")
  asked("the packed browser signature fixture typechecks", () => {
    const listed = run(join(consumer, "node_modules/.bin/tsc"),
      ["-p", "tsconfig.packed-browser-signatures.json", "--listFiles"], { cwd: consumer })
      .split("\n").filter(Boolean).map((path) => realpathSync(path))
    const fixture = realpathSync(join(consumer, "packed-browser-signatures.ts"))
    return listed.includes(fixture) || "packed browser signature fixture was not compiled"
  })
  asked("[S2-F3-DIAGNOSTIC-ORACLE] each packed @ts-expect-error consumes its named diagnostic", () => {
    const lines = packedBrowserSource.split("\n")
    const expected = packed_diagnostic_expectations(packedBrowserSource)
    const known_bad = [{
      line: 2, code: 2741,
      message: "Property 'identity' is missing in type '{}' but required in type '{ identity: string; }'.",
    }]
    if (packed_diagnostic_matches({
      directive: 1, line: 2, code: 2741,
      reasons: ["Property 'identity' is missing", "required in type 'Visitor'"],
    }, known_bad))
      return "[S2-F3-DIAGNOSTIC-ORACLE] comparator accepted the same code, line, and fragment for another reason"
    put("packed-browser-diagnostic-controls.mjs",
      'import { readFileSync } from "node:fs"\n'
      + 'import { resolve } from "node:path"\n'
      + 'import ts from "typescript"\n'
      + 'const file = resolve("packed-browser-signatures.ts")\n'
      + 'const lines = readFileSync(file, "utf8").split("\\n")\n'
      + 'const expected = lines.flatMap((line, index) => {\n'
      + '  const match = line.match(/@ts-expect-error\\s+(TS\\d+):\\s+(.+)$/)\n'
      + '  return match ? [{ directive: index + 1 }] : []\n'
      + '})\n'
      + 'const options = { strict: true, target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.Preserve, moduleResolution: ts.ModuleResolutionKind.Bundler, noEmit: true, skipLibCheck: false, lib: ["lib.es2023.d.ts", "lib.dom.d.ts"], types: ["node"] }\n'
      + 'const results = expected.map(want => {\n'
      + '  const changed = [...lines]\n'
      + '  changed[want.directive - 1] = changed[want.directive - 1].replace("@ts-expect-error", " ts-expect-error")\n'
      + '  const host = ts.createCompilerHost(options)\n'
      + '  const read = host.readFile\n'
      + '  host.readFile = path => resolve(path) === file ? changed.join("\\n") : read(path)\n'
      + '  const program = ts.createProgram([file], options, host)\n'
      + '  const actual = ts.getPreEmitDiagnostics(program).filter(d => d.file && resolve(d.file.fileName) === file).map(d => ({ line: d.file.getLineAndCharacterOfPosition(d.start).line + 1, code: d.code, message: ts.flattenDiagnosticMessageText(d.messageText, " ") }))\n'
      + '  return { directive: want.directive, actual }\n'
      + '})\n'
      + 'console.log(JSON.stringify(results))\n')
    const controls = JSON.parse(run(process.execPath,
      ["packed-browser-diagnostic-controls.mjs"], { cwd: consumer }))
    if (controls.length !== expected.length)
      return `[S2-F3-DIAGNOSTIC-ORACLE] dispatched ${controls.length} of ${expected.length} diagnostic controls`
    const mismatches = controls.map((control, index) => ({
      want: expected[index], actual: control.actual,
    })).filter(({ want, actual }) => !packed_diagnostic_matches(want, actual))
    return mismatches.length === 0 || mismatches.map(({ want, actual }) =>
      `directive line ${want.directive} expected exactly [line ${want.line} TS${want.code}: ${want.reasons.join(" AND ")}], actual ${JSON.stringify(actual)}`).join("; ")
  })
  put("tsconfig.json", JSON.stringify({
    compilerOptions: {
      strict: true, target: "ES2023", module: "preserve", moduleResolution: "bundler",
      // Not skipped: the point is whether the shipped declarations stand up on their own.
      noEmit: true, skipLibCheck: false, lib: ["ES2023", "DOM"],
      types: ["node", "civetan-dance/globals", "civetan-dance/browser/globals"],
    },
    files: ["use.ts", "browser.ts"],
  }, null, 2) + "\n")
  put("use.ts",
    'import { subject, should, eq, type Subject, type Spy, type Awaitable } from "civetan-dance"\n'
    + 'const s: Subject<number> = subject(() => 1)\nshould(s, eq(1))\n'
    + 'declare const spied: Spy<[number], string>\ndeclare const later: Awaitable<number>\n'
    + 'void spied; void later\n'
    // From "types", not from an import: this is the globals entry doing its job.
    + 'describe("global", () => { const it = subject(() => 1); should(it, eq(1)) })\n')
  put("browser.ts",
    'import { browse, create_playwright_driver, page_ref, request_ref, raw_playwright_action,\n'
    + '  register_browser_driver, visitor_context, websocket_ref, worker_ref,\n'
    + '  type BrowserDriverRegistrationHandle, type ContextRef, type DownloadRef,\n'
    + '  type FrameRef, type PageRef, type PlaywrightConfiguration, type RawActionBody,\n'
    + '  type RawBrowserRuntime, type RawExpectationBody, type RequestRef, type ResourceRef,\n'
    + '  type ResponseRef, type WebSocketRef, type WorkerRef } from "civetan-dance/browser"\n'
    + 'import type { Browser, BrowserContext, Page, Request, WebSocket, Worker } from "playwright"\n'
    + 'const visitor = browse()\nconst context: ContextRef = visitor_context(visitor)\nbutton("Save")\n'
    + '// @ts-expect-error Visitor does not expose its execution plan\nvisitor.plan\n'
    + 'const page: PageRef = page_ref("typed page")\n'
    + 'const request: RequestRef = request_ref("typed request")\n'
    + 'const socket: WebSocketRef = websocket_ref("typed socket")\n'
    + 'const worker: WorkerRef = worker_ref("typed worker")\n'
    + 'const generic: ResourceRef<Page, "page"> = page\n'
    + 'declare const nativeRequest: Request; declare const nativeSocket: WebSocket\n'
    + 'declare const nativeWorker: Worker\n'
    + 'const action: RawActionBody = (runtime: RawBrowserRuntime) => {\n'
    + '  const browser: Browser = runtime.browser; const primaryContext: BrowserContext = runtime.context\n'
    + '  const primaryPage: Page = runtime.page\n'
    + '  runtime.bind(request, nativeRequest); runtime.bind(socket, nativeSocket)\n'
    + '  runtime.bind(worker, nativeWorker)\n'
    + '  const native: Page = runtime.get(page); const readRequest: Request = runtime.get(request)\n'
    + '  const readSocket: WebSocket = runtime.get(socket); const readWorker: Worker = runtime.get(worker)\n'
    + '  void browser; void primaryContext; void primaryPage\n'
    + '  void native; void readRequest; void readSocket; void readWorker\n}\n'
    + 'raw_playwright_action("read typed refs", action, { outputs: [page, request, socket, worker] })\n'
    + 'const expectation: RawExpectationBody = async (_runtime, polarity) => ({ pass: polarity === "positive" })\n'
    + 'void expectation\n'
    + 'const driver: ReturnType<typeof create_playwright_driver> = create_playwright_driver()\n'
    + 'const handle: BrowserDriverRegistrationHandle = register_browser_driver(driver, {})\n'
    + 'handle.cancel()\n'
    + 'void generic; void context\n'
    + 'declare const frame: FrameRef; declare const response: ResponseRef; declare const download: DownloadRef\n'
    + 'void frame; void response; void download\n')
  asked("the declarations and the globals entry typecheck", () => {
    run(join(consumer, "node_modules/.bin/tsc"), ["-p", "tsconfig.json"], { cwd: consumer })
    return true
  })
  // Values and types are two surfaces, and narrowing one does not narrow the other. The
  // values come from the built runtime, as above; only the type-only names are written
  // here, and they are the ones `src/public.civet` exports with `export type`.
  const TYPES = ["Awaitable", "Spy", "Subject"]
  asked("the declarations expose those values and only the three named types", () => {
    const named = JSON.parse(node(consumer,
      // typescript is CommonJS; which half of the namespace carries the API depends on
      // the version and on how node wrapped it.
      'const held = await import("typescript")\n'
      + 'const ts = held.ModuleKind ? held : held.default\n'
      + 'const file = "node_modules/civetan-dance/dist/public.d.ts"\n'
      + 'const program = ts.createProgram([file], { module: ts.ModuleKind.ESNext,\n'
      + '  moduleResolution: ts.ModuleResolutionKind.Bundler })\n'
      + 'const at = checker => checker.getSymbolAtLocation(program.getSourceFile(file))\n'
      + 'const checker = program.getTypeChecker()\n'
      + 'console.log(JSON.stringify(checker.getExportsOfModule(at(checker))\n'
      + '  .map((s) => s.getName()).sort()))'))
    const want = [...ours, ...TYPES].sort()
    const missing = want.filter((n) => !named.includes(n))
    const extra = named.filter((n) => !want.includes(n))
    return (!missing.length && !extra.length) || `missing ${missing} / extra ${extra}`
  })
  const BROWSER_TYPES = [
    "Action", "BrowserDriverRegistrationHandle", "BrowserName", "ContextRef", "DownloadRef",
    "Expectation", "FrameRef", "PageRef", "PlaywrightConfiguration", "RawActionBody",
    "RawBrowserRuntime", "RawExpectationBody", "RequestRef", "ResourceRef", "ResponseRef",
    "Scenario", "ScreenshotOptions", "Target", "Visitor", "WebSocketRef", "WorkerRef",
  ]
  asked("the browser declarations expose only the selected values and types", () => {
    const named = JSON.parse(node(consumer,
      'const held = await import("typescript")\n'
      + 'const ts = held.ModuleKind ? held : held.default\n'
      + 'const file = "node_modules/civetan-dance/dist/browser-public.d.ts"\n'
      + 'const program = ts.createProgram([file], { module: ts.ModuleKind.ESNext,\n'
      + '  moduleResolution: ts.ModuleResolutionKind.Bundler })\n'
      + 'const checker = program.getTypeChecker()\n'
      + 'const symbol = checker.getSymbolAtLocation(program.getSourceFile(file))\n'
      + 'console.log(JSON.stringify(checker.getExportsOfModule(symbol)\n'
      + '  .map((s) => s.getName()).sort()))'))
    const want = [...browserOurs, ...BROWSER_TYPES].sort()
    const missing = want.filter((n) => !named.includes(n))
    const extra = named.filter((n) => !want.includes(n))
    return (!missing.length && !extra.length) || `missing ${missing} / extra ${extra}`
  })
  // The names are generated from the public entry rather than kept by hand, so this only
  // has to catch them drifting apart.
  asked("the globals entry declares exactly what the package exports", () => {
    const text = readFileSync(join(installed, "dist/globals.d.ts"), "utf8")
    const named = [...text.matchAll(/^  const (\w+):/gm)].map((m) => m[1]).sort()
    return named.join() === ours.join() || `globals: ${named}`
  })
  asked("the browser globals entry declares exactly the collision-free browser surface", () => {
    const text = readFileSync(join(installed, "dist/browser-globals.d.ts"), "utf8")
    const named = [...text.matchAll(/^  const (\w+):/gm)].map((m) => m[1]).sort()
    const wanted = browser_global_names(Object.fromEntries(browserOurs.map((name) => [name, true])))
    return named.join() === wanted.join() || `browser globals: ${named}`
  })

  console.log("\n  civetan --init")
  const bare = join(work, "bare")
  mkdirSync(bare, { recursive: true })
  asked("it writes a config where there is none", () => {
    run(civetan, ["--init"], { cwd: bare })
    return JSON.parse(readFileSync(join(bare, "civetconfig.json"), "utf8"))
      .parseOptions.operators.includes("should") || "the operators are not in it"
  })
  // Type setup uses the consumer project's compiler, even before sources exist.
  mkdirSync(join(bare, "node_modules"))
  symlinkSync(join(consumer, "node_modules/typescript"), join(bare, "node_modules/typescript"), "dir")
  writeFileSync(join(bare, "tsconfig.json"),
    '{ "compilerOptions": { "types": ["node"], "strict": true } }\n')
  asked("--init --globals updates runtime and types settings", () => {
    run(civetan, ["--init", "--globals"], { cwd: bare })
    const civet = JSON.parse(readFileSync(join(bare, "civetconfig.json"), "utf8"))
    const ts = JSON.parse(readFileSync(join(bare, "tsconfig.json"), "utf8"))
    return civet.civetan?.globals === true
      && ts.compilerOptions.strict === true
      && ts.compilerOptions.types.join() === "node,civetan-dance/globals"
      || "globals or existing TypeScript settings were not preserved"
  })
} finally {
  rmSync(work, { recursive: true, force: true })
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name))
    : /\.(js|d\.ts|json|mjs)$/.test(e.name) ? [join(dir, e.name)] : [])
}
function node(cwd, source, ...args) {
  return run(process.execPath, ["--input-type=module", "-e", source, ...args], { cwd })
}

console.log(failures ? `\n  ${failures} failed\n` : "\n  all good\n")
process.exit(failures ? 1 : 0)
