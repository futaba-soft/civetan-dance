#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { closeSync, mkdtempSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { dirname, isAbsolute, join } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"

export const PHASE_D_S3_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
export const PHASE_D_S3_DOCUMENT = "docs/browser-testing.md"
export const PHASE_D_S3_IDS = Object.freeze([
  "capture-download-public", "dismiss-dialog-public", "uncheck-public",
])
export const PHASE_D_S3_PROJECTION_FIELDS = Object.freeze([
  "scenario_id", "input", "public_entries", "execution_profile", "argv", "cwd", "fixture", "expected_exit",
  "expected_action", "expected_assertion", "expected_value", "expected_basis", "live_source",
])
const MARKER_FIELDS = new Set([...PHASE_D_S3_PROJECTION_FIELDS, "mode"])
const PUBLIC_ENTRIES = new Set(["civetan-dance", "civetan-dance/browser"])
const FIXED_ARGV = Object.freeze(["node", "bin/civetan.mjs", "{source}", "-j", "1", "-r", "json"])
export const PHASE_D_S3_EXECUTION_PROFILES = Object.freeze({
  "capture-download-public": Object.freeze({
    execution_profile: "browser-doc-capture-download-v1",
    input: "link trigger; ref unbound before trigger; new download report.csv",
    fixture: "embedded-data-url", expected_exit: 0, expected_action: "capture-download",
    expected_assertion: "have_filename", expected_value: "report.csv", expected_basis: "execution",
    live_source: "spec-browser/examples/capture-download-public.spec.civet",
  }),
  "dismiss-dialog-public": Object.freeze({
    execution_profile: "browser-doc-dismiss-dialog-v1",
    input: "result waiting; click provokes confirm; dismiss yields cancelled",
    fixture: "embedded-data-url", expected_exit: 0, expected_action: "dismiss-dialog",
    expected_assertion: "have_text at by_css #result", expected_value: "cancelled", expected_basis: "backend-assertion",
    live_source: "spec-browser/examples/dismiss-dialog-public.spec.civet",
  }),
  "uncheck-public": Object.freeze({
    execution_profile: "browser-doc-uncheck-v1", input: "checkbox Ready initially checked",
    fixture: "embedded-data-url", expected_exit: 0, expected_action: "uncheck",
    expected_assertion: "negative be_checked", expected_value: "false", expected_basis: "backend-assertion",
    live_source: "spec-browser/examples/uncheck-public.spec.civet",
  }),
})
export const PHASE_D_S3_INVENTORY = Object.freeze({
  canonical_response_event: Object.freeze(["method", "URL", "status"]),
  canonical_captured_response: Object.freeze(["status", "JSON body"]),
  raw_response: Object.freeze(["headers", "non-JSON text body", "non-JSON bytes body"]),
  raw_request: Object.freeze(["headers", "body"]),
  raw_popup: Object.freeze(["native opener relation"]),
  forbidden_canonical_helpers: Object.freeze([
    "have_response_headers", "have_response_text", "have_response_bytes",
  ]),
})
export const PHASE_D_S3_CONTRACTS = Object.freeze({
  popup: Object.freeze(["context page discovers", "opener popup delivers", "ordinary context.newPage excluded", "captured direct child once"]),
  mask: Object.freeze(["same live page tree", "browser-mask-owner-mismatch", "zero-match collection no-op"]),
  deadline: Object.freeze(["allocation", "action", "delegated assertion", "capture", "dialog", "artifact collection", "bounded cleanup", "unsafe suppresses retry later-case finalization"]),
  artifact: Object.freeze(["closed outcome absent saved failed timed-out", "browser-schema-2", "final attachment order", "roles expected actual diff failure"]),
})

export class BrowserDocFenceError extends Error {
  constructor(code, message, detail = {}) {
    super(message)
    this.name = "BrowserDocFenceError"
    this.code = code
    this.detail = detail
  }
}

const fail = (code, message, detail) => { throw new BrowserDocFenceError(code, message, detail) }
const exact_keys = (value, allowed, code, label) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(code, `${label} needs an object`)
  const unknown = Object.keys(value).filter((key) => !allowed.has(key))
  const missing = [...allowed].filter((key) => !(key in value))
  if (unknown.length || missing.length) fail(code, `${label} field mismatch`, { unknown, missing })
}
const nonempty_string = (value) => typeof value === "string" && value.length > 0

export const normalize_phase_d_s3_projection = (record) => {
  exact_keys(record, new Set(PHASE_D_S3_PROJECTION_FIELDS), "PROJECTION_SCHEMA", "projection P")
  const strings = PHASE_D_S3_PROJECTION_FIELDS.filter((key) =>
    !["public_entries", "argv", "expected_exit"].includes(key))
  for (const key of strings)
    if (!nonempty_string(record[key])) fail("PROJECTION_SCHEMA", `projection P ${key} needs a non-empty string`)
  for (const key of ["public_entries", "argv"])
    if (!Array.isArray(record[key]) || record[key].length === 0 || !record[key].every(nonempty_string))
      fail("PROJECTION_SCHEMA", `projection P ${key} needs a non-empty ordered string array`)
  if (JSON.stringify(record.public_entries) !== JSON.stringify([...PUBLIC_ENTRIES]))
    fail("PUBLIC_IMPORT", "projection P public_entries must name only the two public package entries")
  if (!Number.isInteger(record.expected_exit))
    fail("PROJECTION_SCHEMA", "projection P expected_exit needs an integer")
  if (record.cwd !== ".") fail("PROJECTION_SCHEMA", "projection P cwd must be repository root '.'")
  if (isAbsolute(record.live_source) || record.live_source.split("/").includes("..") ||
      !/^spec-browser\/examples\/[a-z0-9-]+\.spec\.civet$/.test(record.live_source))
    fail("SOURCE_PATH", `invalid live source ${record.live_source}`)
  const profile = PHASE_D_S3_EXECUTION_PROFILES[record.scenario_id]
  if (!profile) fail("UNKNOWN_SCENARIO", `unlisted scenario ${record.scenario_id}`)
  const assertion_kinds = new Set(Object.values(PHASE_D_S3_EXECUTION_PROFILES).map(({ expected_assertion }) => expected_assertion))
  if (!assertion_kinds.has(record.expected_assertion))
    fail("UNKNOWN_ASSERTION_KIND", `unknown assertion kind ${record.expected_assertion}`)
  const authoritative = { ...profile, public_entries: [...PUBLIC_ENTRIES], argv: [...FIXED_ARGV], cwd: "." }
  for (const [key, expected] of Object.entries(authoritative))
    if (JSON.stringify(record[key]) !== JSON.stringify(expected))
      fail("EXECUTION_PROFILE", `${record.scenario_id} ${key} differs from runner-owned profile`,
        { observed: record[key], expected })
  return Object.freeze(Object.fromEntries(PHASE_D_S3_PROJECTION_FIELDS.map((key) => [
    key, Array.isArray(record[key]) ? Object.freeze([...record[key]]) : record[key],
  ])))
}

const line_records = (buffer) => {
  const lines = []
  let start = 0
  while (start < buffer.length) {
    const lf = buffer.indexOf(10, start)
    const end = lf < 0 ? buffer.length : lf
    const raw_end = end > start && buffer[end - 1] === 13 ? end - 1 : end
    lines.push({ start, after: lf < 0 ? buffer.length : lf + 1,
      text: buffer.subarray(start, raw_end).toString("utf8") })
    if (lf < 0) break
    start = lf + 1
  }
  return lines
}

const validate_public_imports = (body, id) => {
  const imports = [...body.matchAll(/^\s*import\s+[\s\S]*?\s+from\s+["']([^"']+)["']/gm)]
  if (imports.length === 0) fail("PUBLIC_IMPORT", `${id} has no public imports`)
  const entries = imports.map((match) => match[1])
  const forbidden = entries.filter((entry) => !PUBLIC_ENTRIES.has(entry))
  if (forbidden.length) fail("PUBLIC_IMPORT", `${id} imports a non-public entry`, { forbidden })
  for (const required of PUBLIC_ENTRIES)
    if (!entries.includes(required)) fail("PUBLIC_IMPORT", `${id} omits public entry ${required}`)
  for (const forbidden of ["../src/", "/src/", "../dist/", "/dist/"])
    if (body.includes(forbidden)) fail("PUBLIC_IMPORT", `${id} contains forbidden import boundary ${forbidden}`)
}

export const extract_browser_doc_fences = (markdown, { document_path = "<memory>" } = {}) => {
  const buffer = Buffer.isBuffer(markdown) ? markdown : Buffer.from(markdown)
  const lines = line_records(buffer)
  const fences = []
  const ids = new Set()
  for (let index = 0; index < lines.length; index++) {
    const marker = lines[index].text.match(/^<!-- phase-d-s3 (\{.*\}) -->$/)
    if (!marker) continue
    let record
    try { record = JSON.parse(marker[1]) }
    catch (error) { fail("MARKER_JSON", `${document_path}:${index + 1} has invalid marker JSON`, { cause: error.message }) }
    exact_keys(record, MARKER_FIELDS, "MARKER_SCHEMA", `${document_path}:${index + 1} marker`)
    if (record.mode !== "complete") fail("UNKNOWN_MODE", `${record.scenario_id || "unknown"} mode must be complete`)
    if (ids.has(record.scenario_id)) fail("DUPLICATE_ID", `duplicate browser fence id ${record.scenario_id}`)
    const opening = lines[index + 1]
    if (!opening || opening.text !== "```coffee")
      fail("MISSING_FENCE", `${record.scenario_id || "unknown"} marker is not followed by a coffee fence`)
    let closing_index = index + 2
    while (closing_index < lines.length && lines[closing_index].text !== "```") closing_index++
    if (closing_index === lines.length) fail("MISSING_FENCE", `${record.scenario_id} has no closing fence`)
    const byte_start = opening.after
    const byte_end = lines[closing_index].start
    const body_bytes = buffer.subarray(byte_start, byte_end)
    if (body_bytes.length === 0 || /^\s*$/.test(body_bytes.toString("utf8")))
      fail("EMPTY_FENCE", `${record.scenario_id} has an empty runnable fence`)
    const projection_record = Object.fromEntries(PHASE_D_S3_PROJECTION_FIELDS.map((key) => [key, record[key]]))
    const projection = normalize_phase_d_s3_projection(projection_record)
    const body = body_bytes.toString("utf8")
    validate_public_imports(body, projection.scenario_id)
    ids.add(projection.scenario_id)
    fences.push(Object.freeze({ scenario_id: projection.scenario_id, mode: record.mode,
      source: projection.live_source, body, body_bytes: Buffer.from(body_bytes), byte_start, byte_end,
      projection }))
    index = closing_index
  }
  return Object.freeze(fences)
}

const exact_array = (observed, expected, code, label) => {
  if (JSON.stringify(observed) !== JSON.stringify(expected)) fail(code, `${label} mismatch`, { observed, expected })
}

export const enumerate_browser_doc_fences = ({ root = PHASE_D_S3_ROOT } = {}) => {
  const fences = extract_browser_doc_fences(readFileSync(join(root, PHASE_D_S3_DOCUMENT)),
    { document_path: PHASE_D_S3_DOCUMENT })
  exact_array(fences.map(({ scenario_id }) => scenario_id), PHASE_D_S3_IDS, "MARKER_SET", "real docs marker set")
  return fences
}

export const extract_live_projection = (source, { source_path = "<memory>" } = {}) => {
  const records = [...source.matchAll(/^# phase-d-s3-live (\{.*\})$/gm)]
  if (records.length !== 1) fail("LIVE_REGISTRATION", `${source_path} needs exactly one live projection record`, { count: records.length })
  let parsed
  try { parsed = JSON.parse(records[0][1]) }
  catch (error) { fail("LIVE_PROJECTION_JSON", `${source_path} has invalid live projection JSON`, { cause: error.message }) }
  return normalize_phase_d_s3_projection(parsed)
}

export const normalize_complete_source = (value) => value.replaceAll("\r\n", "\n").replace(/\n*$/, "\n")

export const validate_listed_source_semantics = (fence, source = fence.body) => {
  const ordered = (...parts) => {
    let at = -1
    return parts.every((part) => {
      const next = source.indexOf(part, at + 1)
      if (next < 0) return false
      at = next
      return true
    })
  }
  if (fence.scenario_id === "capture-download-public") {
    if (!ordered('download_ref "report download"', 'capture_download report, from: click link "Download"',
      'have_filename "report.csv", in: report') || /prebind_download|runtime\.bind/.test(source))
      fail("DOWNLOAD_PRECONDITION", "capture-download-public must bind only the new triggered download")
  } else if (fence.scenario_id === "dismiss-dialog-public") {
    if (!source.includes("<p id=\"result\">waiting</p>") || !source.includes("confirm('continue?')") ||
        !ordered('dismiss_dialog from: click button "Ask"', 'have_text "cancelled", in: by_css "#result"'))
      fail("DIALOG_PRECONDITION", "dismiss-dialog-public must provoke and dismiss a dialog from waiting state")
  } else if (fence.scenario_id === "uncheck-public") {
    if (!source.includes('<input type="checkbox" checked>') ||
        !ordered('uncheck checkbox "Ready"', 'should_not be_checked in: checkbox "Ready"'))
      fail("UNCHECK_PRECONDITION", "uncheck-public must clear an initially checked control")
  } else fail("UNKNOWN_SCENARIO", `unlisted scenario ${fence.scenario_id}`)
  return true
}

const one_json_comment = (source, name, code) => {
  const expression = new RegExp(`^<!-- ${name} (\\{.*\\}) -->$`, "gm")
  const records = [...source.matchAll(expression)]
  if (records.length !== 1) fail(code, `${name} needs exactly one record`, { count: records.length })
  try { return JSON.parse(records[0][1]) }
  catch (error) { fail(code, `${name} has invalid JSON`, { cause: error.message }) }
}

export const audit_phase_d_s3_content = ({ root = PHASE_D_S3_ROOT } = {}) => {
  const docs = readFileSync(join(root, PHASE_D_S3_DOCUMENT), "utf8")
  const inventory = one_json_comment(docs, "phase-d-s3-inventory", "INVENTORY_SCHEMA")
  if (JSON.stringify(inventory) !== JSON.stringify(PHASE_D_S3_INVENTORY))
    fail("INVENTORY_MISMATCH", "response and raw boundary inventory differs", { inventory, expected: PHASE_D_S3_INVENTORY })
  const contracts = one_json_comment(docs, "phase-d-s3-contracts", "DOCUMENTED_CONTRACT_SCHEMA")
  if (JSON.stringify(contracts) !== JSON.stringify(PHASE_D_S3_CONTRACTS))
    fail("DOCUMENTED_CONTRACT_MISMATCH", "popup/mask/deadline/artifact contract inventory differs",
      { contracts, expected: PHASE_D_S3_CONTRACTS })
  for (const helper of PHASE_D_S3_INVENTORY.forbidden_canonical_helpers)
    if (new RegExp(`\\b${helper}\\b`).test(docs.replace(/^<!-- phase-d-s3-inventory .*$/m, "")))
      fail("INVENTED_HELPER", `documentation advertises invented helper ${helper}`)
  const compact_docs = docs.replace(/\s+/g, " ")
  const validity = [
    '`show by_css("input:valid")`', '`show by_css("input:invalid")`',
    "`validationMessage` strings", "individual `ValidityState` properties", "explicit raw boundary",
  ]
  const missing_validity = validity.filter((entry) => !compact_docs.includes(entry))
  if (missing_validity.length) fail("VALIDITY_BOUNDARY", "native validity boundary is incomplete", { missing_validity })
  for (const forbidden of ["`the_page`", "import `BrowserDriver`", "reusable custom driver and"])
    if (docs.includes(forbidden)) fail("PUBLIC_API_OVERCLAIM", `documentation advertises ${forbidden}`)
  const s9b = readFileSync(join(root, "spec-browser/s9b.spec.civet"), "utf8")
  const built = "node bin/civetan.mjs spec-browser/s9b.spec.civet -j 1"
  const clean = `npm run build && ${built}`
  if (!s9b.includes(built) || !s9b.includes(clean) || s9b.includes("npm run test:browser --"))
    fail("S9B_COMMAND", "S9b does not show only the direct one-file CLI commands")
  const package_json = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  if (package_json.scripts?.["typecheck:browser-docs"] !==
      "node --disable-warning=ExperimentalWarning scripts/browser-doc-fences.mjs" ||
      !package_json.scripts?.typecheck?.includes("npm run typecheck:browser-docs"))
    fail("NORMAL_GATE_WIRING", "browser documentation typecheck is not connected to normal typecheck")
  return Object.freeze({ inventory, contracts, validity_entries: validity.length, s9b: { built, clean } })
}

export const compare_browser_doc_fences_to_live = (fences, { root = PHASE_D_S3_ROOT, source_overrides = {} } = {}) => {
  exact_array(fences.map(({ scenario_id }) => scenario_id), PHASE_D_S3_IDS, "MARKER_SET", "docs marker set")
  const results = []
  for (const fence of fences) {
    const source_path = fence.source
    const live = source_overrides[source_path] ?? readFileSync(join(root, source_path), "utf8")
    const live_projection = extract_live_projection(live, { source_path })
    validate_listed_source_semantics(fence, fence.body)
    validate_listed_source_semantics(fence, live)
    if (JSON.stringify(fence.projection) !== JSON.stringify(live_projection))
      fail("PROJECTION_MISMATCH", `${fence.scenario_id} listed executable scenario differs on projection P`,
        { docs: fence.projection, live: live_projection })
    if (normalize_complete_source(fence.body) !== normalize_complete_source(live))
      fail("SOURCE_MISMATCH", `${fence.scenario_id} complete source differs`,
        { source: source_path, docs_bytes: Buffer.byteLength(fence.body), live_bytes: Buffer.byteLength(live) })
    results.push(Object.freeze({ scenario_id: fence.scenario_id, source: source_path, projection: fence.projection }))
  }
  return Object.freeze(results)
}

const process_result = (executable, argv, cwd, { result_file } = {}) => {
  let result_fd
  if (result_file) result_fd = openSync(result_file, "wx")
  let child
  try {
    child = spawnSync(executable, argv, { cwd, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" },
      stdio: result_file ? ["ignore", result_fd, "pipe"] : ["ignore", "pipe", "pipe"],
      timeout: 120_000, maxBuffer: 20 * 1024 * 1024 })
  } finally { if (result_fd !== undefined) closeSync(result_fd) }
  return { started: !child.error || child.error.code !== "ENOENT", status: child.status, signal: child.signal,
    timed_out: child.error?.code === "ETIMEDOUT",
    stdout: result_file && readFileSync(result_file, "utf8") || child.stdout || "", stderr: child.stderr || "",
    error: child.error?.message }
}

const temporary_consumer = (root, callback) => {
  const holder = mkdtempSync(join(tmpdir(), "civetan-browser-docs-"))
  try {
    const modules = join(holder, "node_modules")
    mkdirSync(modules)
    symlinkSync(root, join(modules, "civetan-dance"), "dir")
    symlinkSync(join(root, "node_modules/@types"), join(modules, "@types"), "dir")
    symlinkSync(join(root, "civetconfig.json"), join(holder, "civetconfig.json"))
    writeFileSync(join(holder, "tsconfig.json"), `${JSON.stringify({ compilerOptions: {
      strict: true, skipLibCheck: true, target: "ES2023", module: "preserve",
      moduleResolution: "bundler", noEmit: true, types: ["node"], lib: ["ES2023"],
    } }, null, 2)}\n`)
    return callback(holder)
  } finally { rmSync(holder, { recursive: true, force: true }) }
}

export const typecheck_browser_doc_fences = (fences = enumerate_browser_doc_fences(), { root = PHASE_D_S3_ROOT } = {}) =>
  temporary_consumer(root, (consumer) => {
    const roots = []
    for (const [index, fence] of fences.entries()) {
      const path = join(consumer, `${index + 1}-${fence.scenario_id}.spec.civet`)
      writeFileSync(path, fence.body_bytes)
      if (!readFileSync(path).equals(fence.body_bytes)) fail("BYTE_RANGE_WRITE", `${fence.scenario_id} changed while writing compile root`)
      roots.push(path)
    }
    if (roots.length !== PHASE_D_S3_IDS.length)
      fail("COMPILE_ROOT_COUNT", "compile root count mismatch", { observed: roots.length, expected: PHASE_D_S3_IDS.length })
    const result = process_result(join(root, "node_modules/.bin/civet"),
      ["--config", join(root, "civetconfig.json"), "--typecheck", "--max-errors", "0",
        "-c", ...roots, "-o", "/dev/null"], consumer)
    if (!result.started) fail("TYPECHECK_NOT_STARTED", "browser docs typecheck did not start", result)
    if (result.timed_out) fail("TYPECHECK_TIMEOUT", "browser docs typecheck timed out", result)
    if (result.signal) fail("TYPECHECK_SIGNAL", "browser docs typecheck ended by signal", result)
    if (result.status !== 0) fail("TYPECHECK_DIAGNOSTIC", "browser docs typecheck failed", result)
    return Object.freeze({ compile_roots: roots.length, exit: result.status })
  })

const json_events = (stdout, id) => stdout.split("\n").filter(Boolean).map((line, index) => {
  try { return JSON.parse(line) }
  catch (error) { fail("RESULT_PROTOCOL", `${id} stdout line ${index + 1} is not a JSON event`, { line, cause: error.message }) }
})

export const validate_browser_doc_result = (fence, result) => {
  if (!result.started) fail("EXECUTION_NOT_STARTED", `${fence.scenario_id} command did not start`, result)
  if (result.timed_out) fail("EXECUTION_TIMEOUT", `${fence.scenario_id} command timed out`, result)
  if (result.signal) fail("EXECUTION_SIGNAL", `${fence.scenario_id} command ended by signal`, result)
  if (result.status !== fence.projection.expected_exit)
    fail("EXPECTED_EXIT", `${fence.scenario_id} exit differs`, { observed: result.status, expected: fence.projection.expected_exit,
      stdout: result.stdout, stderr: result.stderr })
  const events = json_events(result.stdout, fence.scenario_id)
  const starts = events.filter(({ type }) => type === "run-start")
  const ends = events.filter(({ type }) => type === "run-end")
  const cases = events.filter(({ type }) => type === "case")
  if (starts.length !== 1 || starts[0].schema !== 9 || ends.length !== 1 || cases.length !== 1)
    fail("RESULT_STRUCTURE", `${fence.scenario_id} needs one schema-9 run and one case`,
      { starts: starts.length, ends: ends.length, cases: cases.length })
  const totals = ends[0].totals || {}
  const expected_totals = { passed: 1, failed: 0, skipped: 0, todo: 0, filtered: 0,
    excluded: 0, blocked: 0, file_errors: 0, hook_errors: 0, runtime_errors: 0, snapshot_errors: 0 }
  if (JSON.stringify(totals) !== JSON.stringify(expected_totals) || cases[0].status !== "passed")
    fail("RESULT_TOTALS", `${fence.scenario_id} did not execute exactly one positive case`, { totals, case_status: cases[0].status })
  const browser = cases[0].browser
  if (browser?.browser_schema !== 2 || browser.result?.verdict !== "passed")
    fail("BROWSER_RESULT", `${fence.scenario_id} lacks a passed browser-schema-2 result`)
  const steps = browser.result.steps || []
  const passed_actions = steps.filter(({ kind, status }) => kind === "action" && status === "passed")
  const passed_expectations = steps.filter(({ kind, status }) => kind === "expectation" && status === "passed")
  if (passed_actions.length < 2 || passed_expectations.length !== 1)
    fail("ASSERTION_REGISTRATION", `${fence.scenario_id} needs executed actions and exactly one passed assertion`,
      { actions: passed_actions.length, expectations: passed_expectations.length })
  const action = passed_actions[1]
  const assertion = passed_expectations[0]
  const profile = PHASE_D_S3_EXECUTION_PROFILES[fence.scenario_id]
  if (!profile || fence.projection.execution_profile !== profile.execution_profile)
    fail("EXECUTION_PROFILE", `${fence.scenario_id} did not resolve to its closed execution profile`)
  const action_ok = profile.expected_action === "capture-download"
    ? action.intent?.action === "capture" && action.intent?.capture?.kind === "download" &&
      action.intent?.trigger?.command === "click"
    : action.intent?.command === profile.expected_action
  if (!action_ok) fail("EXPECTED_ACTION_EVENT", `${fence.scenario_id} lacks its exact action event`, { action: action.intent })
  const basis = assertion.verdict_basis
  const evidence = assertion.actual_evidence
  const basis_ok = basis?.kind === profile.expected_basis && (basis.kind === "execution"
    ? basis.outcome === "passed"
    : basis.matches === true && basis.backend === "playwright" && basis.contract_version === 5 &&
      basis.assertion === assertion.intent?.criterion?.kind && evidence?.kind === "unavailable" &&
      !Object.hasOwn(assertion, "actual"))
  if (!basis_ok) fail("EXPECTED_ASSERTION_EVENT", `${fence.scenario_id} lacks its exact verdict authority`, { assertion })
  let assertion_ok
  if (profile.expected_assertion === "have_filename")
    assertion_ok = assertion.label === `have_filename "${profile.expected_value}" in report download`
  else if (profile.expected_assertion === "have_text at by_css #result")
    assertion_ok = assertion.intent?.criterion?.kind === "text" &&
      assertion.intent?.criterion?.expected?.value === profile.expected_value &&
      assertion.intent?.criterion?.polarity === "positive" && assertion.intent?.polarity === "positive"
  else if (profile.expected_assertion === "negative be_checked")
    assertion_ok = assertion.intent?.criterion?.kind === "checked" && assertion.intent?.polarity === "complement" &&
      assertion.intent?.criterion?.expected === true && assertion.intent?.criterion?.polarity === "complement" &&
      profile.expected_value === "false"
  else fail("UNKNOWN_ASSERTION_KIND", `unknown assertion kind ${profile.expected_assertion}`)
  if (!assertion_ok)
    fail("EXPECTED_ASSERTION_EVENT", `${fence.scenario_id} lacks its exact structured assertion/value`, { assertion })
  return Object.freeze({ scenario_id: fence.scenario_id, exit: result.status,
    assertion_status: assertion.status, action_status: action.status })
}

export const execute_browser_doc_fences = (fences = enumerate_browser_doc_fences(), { root = PHASE_D_S3_ROOT } = {}) =>
  (() => {
    mkdirSync(join(root, ".build"), { recursive: true })
    const consumer = mkdtempSync(join(root, ".build/phase-d-s3-run-"))
    try {
    const results = []
    for (const [index, fence] of fences.entries()) {
      const source = join(consumer, `${index + 1}-${fence.scenario_id}.spec.civet`)
      writeFileSync(source, fence.body_bytes)
      const materialized = readFileSync(source)
      if (!materialized.equals(fence.body_bytes)) fail("BYTE_RANGE_WRITE", `${fence.scenario_id} materialized bytes differ`)
      const argv = [join(root, "bin/civetan.mjs"), source, "-j", "1", "-r", "json"]
      const result_file = join(consumer, `${index + 1}-${fence.scenario_id}.result.jsonl`)
      const command_sha256 = createHash("sha256").update(JSON.stringify([process.execPath, ...argv])).digest("hex")
      const result = validate_browser_doc_result(fence, process_result(process.execPath, argv, root, { result_file }))
      results.push(Object.freeze({ ...result,
        source_sha256: createHash("sha256").update(materialized).digest("hex"), command_sha256,
        result_sha256: createHash("sha256").update(readFileSync(result_file)).digest("hex") }))
    }
    return Object.freeze(results)
    } finally { rmSync(consumer, { recursive: true, force: true }) }
  })()

export const audit_browser_documentation = ({ root = PHASE_D_S3_ROOT } = {}) => {
  const fences = enumerate_browser_doc_fences({ root })
  const compared = compare_browser_doc_fences_to_live(fences, { root })
  const content = audit_phase_d_s3_content({ root })
  return Object.freeze({ document: PHASE_D_S3_DOCUMENT, fences: fences.length, compared: compared.length, content })
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const fences = enumerate_browser_doc_fences()
  compare_browser_doc_fences_to_live(fences)
  audit_phase_d_s3_content()
  const result = typecheck_browser_doc_fences(fences)
  process.stdout.write(`browser docs fences: ${fences.length} listed / ${result.compile_roots} byte ranges typechecked\n`)
}
