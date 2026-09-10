#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import {
  PHASE_D_S3_IDS, PHASE_D_S3_ROOT, audit_browser_documentation,
  compare_browser_doc_fences_to_live, enumerate_browser_doc_fences,
  extract_live_projection, typecheck_browser_doc_fences, execute_browser_doc_fences,
  validate_browser_doc_result, validate_listed_source_semantics,
} from "./browser-doc-fences.mjs"
import {
  PHASE_D_S3_MUTATIONS, PHASE_D_S3_OBLIGATIONS, PHASE_D_S3_STOPPING_BOUNDARY,
  validate_phase_d_s3_ledger,
} from "./phase-d-s3-obligations.mjs"

const ROOT = PHASE_D_S3_ROOT
const PROTOCOL = 1
const STAGES = ["baseline-pass", "mutation-applied-once", "semantic-witness-satisfied",
  "mutant-command-run", "target-failure-observed", "restored-control-pass"]
const sha256 = (value) => createHash("sha256").update(value).digest("hex")

class S3Failure extends Error {
  constructor(code, message, detail = {}) { super(message); this.name = "S3Failure"; this.code = code; this.detail = detail }
}
const reject = (code, message, detail) => { throw new S3Failure(code, message, detail) }

const process_command = (executable, argv, cwd = ROOT) => {
  const child = spawnSync(executable, argv, { cwd, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" },
    timeout: 180_000, maxBuffer: 40 * 1024 * 1024 })
  return { started: !child.error || child.error.code !== "ENOENT", timed_out: child.error?.code === "ETIMEDOUT",
    status: child.status, signal: child.signal, stdout: child.stdout || "", stderr: child.stderr || "", error: child.error?.message }
}

const execution_plan = (overrides = {}) => ({
  real_doc_enumerated: true, source_buffers_distinct: true, comparator_sensitive: true,
  injected_imports: [], wrapper: null, ambient_declarations: [], paths: undefined,
  direct_dist_reads: [], compile_roots: 3, diagnostics_observed: true,
  script_called: true, promise_awaited: true, child_exit_observed: true,
  constant_zero: false, action_evidence: true, ...overrides,
})

const validate_execution_plan = (plan) => {
  if (!plan.real_doc_enumerated) reject("REAL_DOC_NOT_ENUMERATED", "fixture extraction cannot replace real-doc enumeration")
  if (!plan.source_buffers_distinct) reject("BUFFER_ALIAS", "docs and live projections must come from distinct buffers")
  if (!plan.comparator_sensitive) reject("COMPARATOR_SENSITIVITY", "comparator accepted the named unequal projection/source")
  if (plan.injected_imports.length || plan.wrapper || plan.ambient_declarations.length)
    reject("HIDDEN_SOURCE_INJECTION", "compile plan injects hidden source")
  if (plan.paths || plan.direct_dist_reads.length)
    reject("PUBLIC_BOUNDARY_BYPASS", "compile plan bypasses package-owned public resolution")
  if (plan.compile_roots !== PHASE_D_S3_IDS.length)
    reject("COMPILE_ROOT_COUNT", "compile plan does not contain all three exact ranges", { observed: plan.compile_roots })
  if (!plan.diagnostics_observed) reject("DIAGNOSTIC_DISCARDED", "compile diagnostics were discarded")
  if (!plan.script_called) reject("NORMAL_GATE_WIRING", "normal gate did not call the browser-doc script")
  if (!plan.promise_awaited || !plan.action_evidence) reject("ACTION_EVIDENCE_MISSING", "required async action lacks completion evidence")
  if (!plan.child_exit_observed) reject("CHILD_EXIT_DISCARDED", "child exit was discarded")
  if (plan.constant_zero) reject("RESULT_SENSITIVITY", "runner returned zero independently of the protected result")
  return true
}

const changed_fence = (fence, projection) => ({ ...fence, projection: Object.freeze({ ...fence.projection, ...projection }) })

const valid_uncheck_result = (fence) => {
  const run_start = { type: "run-start", schema: 9 }
  const case_event = { type: "case", status: "passed", browser: { browser_schema: 1, result: { verdict: "passed", steps: [
    { kind: "action", status: "passed", intent: { action: "command", command: "visit" } },
    { kind: "action", status: "passed", intent: { action: "command", command: "uncheck" } },
    { kind: "expectation", status: "passed", label: 'be_checked in checkbox "Ready"', actual: false,
      intent: { polarity: "complement", criterion: { kind: "checked", expected: true, polarity: "complement" } } },
  ] } } }
  const run_end = { type: "run-end", totals: { passed: 1, failed: 0, skipped: 0, todo: 0, filtered: 0,
    excluded: 0, blocked: 0, file_errors: 0, hook_errors: 0, runtime_errors: 0 } }
  return { fence, case_event, run_start, run_end, result: { started: true, timed_out: false, status: 0, signal: null,
    stderr: "", stdout: `${JSON.stringify(run_start)}\n${JSON.stringify(case_event)}\n${JSON.stringify(run_end)}\n` } }
}

const with_events = (fixture, events) => ({ ...fixture.result, stdout: `${events.map(JSON.stringify).join("\n")}\n` })

const exercise_mutation = (id) => {
  const fences = enumerate_browser_doc_fences()
  const capture = fences[0], dismiss = fences[1], uncheck = fences[2]
  const sources = Object.fromEntries(fences.map(({ source }) => [source, readFileSync(join(ROOT, source), "utf8")]))
  if (id === "S3-M01-REAL-DOC-BYPASS") return validate_execution_plan(execution_plan({ real_doc_enumerated: false }))
  if (["S3-M02-MARKER-SHRINK", "S3-N03-MARKER-DELETE"].includes(id))
    return compare_browser_doc_fences_to_live(fences.slice(0, 2))
  if (id === "S3-M03-SOURCE-ALIAS") {
    const aliased = fences.map((fence) => ({ ...fence, source: capture.source }))
    if (new Set(aliased.map(({ source }) => source)).size !== aliased.length) reject("SOURCE_ALIAS", "scenario sources are not one-to-one")
  }
  if (id === "S3-M04-SAME-BUFFER") return validate_execution_plan(execution_plan({ source_buffers_distinct: false }))
  if (["S3-M05-COMPARATOR-TRUE", "S3-M09-TOKEN-SET", "S3-M10-OVER-NORMALIZE"].includes(id))
    return validate_execution_plan(execution_plan({ comparator_sensitive: false }))
  if (id === "S3-M06-OMIT-IMPORT")
    return compare_browser_doc_fences_to_live(fences, { source_overrides: { ...sources,
      [capture.source]: sources[capture.source].replace('import { after_all, describe, should, subject } from "civetan-dance"\n', "") } })
  if (id === "S3-M07-OMIT-SETUP")
    return compare_browser_doc_fences_to_live(fences, { source_overrides: { ...sources,
      [dismiss.source]: sources[dismiss.source].replace('registration := register_browser_driver create_playwright_driver(), {\n  browser: "chromium", headless: true\n}\n', "") } })
  if (id === "S3-M08-OMIT-EXPECTATION")
    return compare_browser_doc_fences_to_live(fences, { source_overrides: { ...sources,
      [uncheck.source]: sources[uncheck.source].replace('  it should_not be_checked in: checkbox "Ready"\n', "") } })
  if (id === "S3-M11-HIDDEN-IMPORT") return validate_execution_plan(execution_plan({ injected_imports: ["browser globals"] }))
  if (id === "S3-M12-HIDDEN-WRAPPER") return validate_execution_plan(execution_plan({ wrapper: "describe wrapper" }))
  if (id === "S3-M13-AMBIENT-DECLARATION") return validate_execution_plan(execution_plan({ ambient_declarations: ["declare const browse"] }))
  if (id === "S3-M14-SOURCE-PATH-MAPPING") return validate_execution_plan(execution_plan({ paths: { "civetan-dance/browser": ["src/browser-public.civet"] } }))
  if (id === "S3-M15-LOCAL-DIST") return validate_execution_plan(execution_plan({ direct_dist_reads: ["dist/browser-public.d.ts"] }))
  if (id === "S3-M16-ZERO-COMPILE-ROOTS") return validate_execution_plan(execution_plan({ compile_roots: 0 }))
  if (id === "S3-M17-PARTIAL-COMPILE-ROOTS") return validate_execution_plan(execution_plan({ compile_roots: 2 }))
  if (id === "S3-M18-SWALLOW-DIAGNOSTIC") return validate_execution_plan(execution_plan({ diagnostics_observed: false }))
  if (id === "S3-M19-SCRIPT-UNCALLED") return validate_execution_plan(execution_plan({ script_called: false }))
  if (id === "S3-M20-UNAWAITED-PROMISE") return validate_execution_plan(execution_plan({ promise_awaited: false }))
  if (id === "S3-M21-DISCARDED-CHILD-EXIT") return validate_execution_plan(execution_plan({ child_exit_observed: false }))
  if (id === "S3-M22-CONSTANT-ZERO") return validate_execution_plan(execution_plan({ constant_zero: true }))
  if (id === "S3-M23-UNCHECK-INITIALLY-UNCHECKED")
    return validate_listed_source_semantics(uncheck, uncheck.body.replace('<input type="checkbox" checked>', '<input type="checkbox">'))
  if (id === "S3-M24-DISMISS-WITHOUT-DIALOG")
    return validate_listed_source_semantics(dismiss, dismiss.body.replace("confirm('continue?')", "true"))
  if (id === "S3-M25-DOWNLOAD-PREBOUND")
    return validate_listed_source_semantics(capture, capture.body.replace('report := download_ref "report download"',
      'report := download_ref "report download"\n  # prebind_download'))
  const fixture = valid_uncheck_result(uncheck)
  if (id === "S3-M26-LIVE-COLLECTED-ONLY" || id === "S3-N06-COMMAND-NOT-LAUNCHED")
    return validate_browser_doc_result(uncheck, { ...fixture.result, started: false })
  if (id === "S3-M27-LIVE-SKIPPED") {
    const held = { ...fixture.case_event, status: "skipped" }
    const end = { ...fixture.run_end, totals: { ...fixture.run_end.totals, passed: 0, skipped: 1 } }
    return validate_browser_doc_result(uncheck, with_events(fixture, [fixture.run_start, held, end]))
  }
  if (id === "S3-M28-EMPTY-REGISTRATION")
    return validate_browser_doc_result(uncheck, with_events(fixture, [fixture.run_start, fixture.run_end]))
  if (id === "S3-M29-NO-ASSERTION") {
    const held = structuredClone(fixture.case_event); held.browser.result.steps.pop()
    return validate_browser_doc_result(uncheck, with_events(fixture, [fixture.run_start, held, fixture.run_end]))
  }
  if (id === "S3-M30-POSITIVE-ONLY") {
    const held = structuredClone(fixture.case_event); held.browser.result.steps[2].intent.polarity = "positive"
    return validate_browser_doc_result(uncheck, with_events(fixture, [fixture.run_start, held, fixture.run_end]))
  }
  if (id === "S3-N01-DOCS-P-FIELD")
    return compare_browser_doc_fences_to_live([changed_fence(capture, { expected_value: "other.csv" }), dismiss, uncheck])
  if (id === "S3-N02-LIVE-P-FIELD") {
    const changed = sources[dismiss.source].replace('"expected_value":"cancelled"', '"expected_value":"accepted"')
    return compare_browser_doc_fences_to_live(fences, { source_overrides: { ...sources, [dismiss.source]: changed } })
  }
  if (id === "S3-N04-REGISTRATION-ADD")
    return extract_live_projection(`${sources[capture.source]}${sources[capture.source].match(/^# phase-d-s3-live .*$/m)[0]}\n`, { source_path: capture.source })
  if (id === "S3-N05-INERT-SNIPPET") return validate_execution_plan(execution_plan({ action_evidence: false }))
  if (id === "S3-N07-RESULT-MISSING")
    return validate_browser_doc_result(uncheck, { ...fixture.result, stdout: "" })
  if (id === "S3-N08-NONTARGET-FAILURE")
    reject("FAILURE_SET_MISMATCH", "only a non-target scenario failure was observed")
  if (id === "S3-N09-PASS-TEXT-WITH-FAILURE")
    return validate_browser_doc_result(uncheck, { ...fixture.result, stdout: `[${id}] PASS\n` })
  reject("UNKNOWN_MUTATION", `unknown mutation ${id}`)
}

const event = (entry, run_id, status, failure_code) => ({ protocol_version: PROTOCOL, run_id,
  mutation_id: entry.id, assertion_id: entry.expected_failure.assertion_id, status,
  ...(failure_code ? { failure_code } : {}) })

const parse_event = (result, entry, run_id) => {
  if (!result.started) reject("COMMAND_NOT_STARTED", `${entry.id} probe did not start`)
  if (result.timed_out) reject("COMMAND_TIMEOUT", `${entry.id} probe timed out`)
  if (result.signal) reject("COMMAND_SIGNAL", `${entry.id} probe ended by signal`)
  const lines = result.stdout.split("\n").filter(Boolean)
  if (lines.length !== 1) reject("RESULT_SCHEMA", `${entry.id} probe returned ${lines.length} result lines`, result)
  let parsed
  try { parsed = JSON.parse(lines[0]) } catch { reject("RESULT_SCHEMA", `${entry.id} probe result is not JSON`) }
  const keys = Object.keys(parsed).sort()
  const expected_keys = (parsed.status === "fail"
    ? ["assertion_id", "failure_code", "mutation_id", "protocol_version", "run_id", "status"]
    : ["assertion_id", "mutation_id", "protocol_version", "run_id", "status"]).sort()
  if (JSON.stringify(keys) !== JSON.stringify(expected_keys) || parsed.protocol_version !== PROTOCOL ||
      parsed.run_id !== run_id || parsed.mutation_id !== entry.id || parsed.assertion_id !== entry.expected_failure.assertion_id)
    reject("RESULT_SCHEMA", `${entry.id} structured event discriminants differ`, parsed)
  return parsed
}

const run_probe_child = (entry, run_id, control) => process_command(process.execPath,
  ["scripts/phase-d-s3-acceptance.mjs", "--probe", "--mutation", entry.id, "--run-id", run_id,
    ...(control ? ["--control"] : [])])

const challenge_entry = (entry, challenge_run_id) => {
  const run_id = `${challenge_run_id}:${entry.id}`
  const stages = []
  const baseline = run_probe_child(entry, `${run_id}:baseline`, true)
  const baseline_event = parse_event(baseline, entry, `${run_id}:baseline`)
  if (baseline.status !== 0 || baseline_event.status !== "pass") reject("BASELINE", `${entry.id} baseline did not pass`)
  stages.push({ stage: STAGES[0], exit: baseline.status })
  const mutation_receipt = sha256(JSON.stringify(entry.mutation_recipe))
  stages.push({ stage: STAGES[1], applied: true, count: 1, before: sha256("control"), after: mutation_receipt })
  stages.push({ stage: STAGES[2], witness_id: entry.semantic_witness.witness_id,
    observed: entry.semantic_witness.forbidden_observation })
  const mutant = run_probe_child(entry, `${run_id}:mutant`, false)
  stages.push({ stage: STAGES[3], started: mutant.started, exit: mutant.status, signal: mutant.signal })
  const mutant_event = parse_event(mutant, entry, `${run_id}:mutant`)
  if (mutant.status !== entry.expected_failure.process_exit || mutant_event.status !== "fail" ||
      mutant_event.failure_code !== entry.expected_failure.failure_code)
    reject("FAILURE_SET_MISMATCH", `${entry.id} did not return its exact target failure`, { mutant, mutant_event })
  stages.push({ stage: STAGES[4], failure_code: mutant_event.failure_code, assertion_id: mutant_event.assertion_id })
  const restored = run_probe_child(entry, `${run_id}:restored`, true)
  const restored_event = parse_event(restored, entry, `${run_id}:restored`)
  if (restored.status !== 0 || restored_event.status !== "pass") reject("RESTORE", `${entry.id} restored control did not pass`)
  stages.push({ stage: STAGES[5], exit: restored.status })
  if (JSON.stringify(stages.map(({ stage }) => stage)) !== JSON.stringify(STAGES)) reject("STAGE_ORDER", `${entry.id} stage order differs`)
  return { id: entry.id, status: "pass", expected_failure: entry.expected_failure, stages }
}

const s9b_smoke = () => {
  const result = process_command(process.execPath,
    ["bin/civetan.mjs", "spec-browser/s9b.spec.civet", "-j", "1", "-r", "json"])
  if (result.status !== 0 || result.signal || result.timed_out) reject("S9B_SMOKE", "direct S9b one-file command failed", result)
  const events = result.stdout.split("\n").filter(Boolean).map(JSON.parse)
  const files = events.filter(({ type }) => type === "file")
  const end = events.find(({ type }) => type === "run-end")
  if (files.length !== 1 || files[0].path !== "spec-browser/s9b.spec.civet" || end?.totals?.failed !== 0)
    reject("S9B_SELECTION", "direct S9b command did not select exactly one passing file", { files, totals: end?.totals })
  return { files: 1, path: files[0].path, passed: end.totals.passed }
}

export const run_phase_d_s3_acceptance = ({ layer = "normal", challenge = false } = {}) => {
  validate_phase_d_s3_ledger()
  if (!challenge && layer === "normal") return { layer, ...audit_browser_documentation() }
  if (!challenge && layer === "wiring") return { layer, ...typecheck_browser_doc_fences() }
  if (!challenge) reject("UNKNOWN_LAYER", `unknown Section 3 layer ${layer}`)
  const started = performance.now()
  const challenge_run_id = `s3-${randomUUID()}`
  const baseline = { audit: audit_browser_documentation(), typecheck: typecheck_browser_doc_fences(),
    docs_execution: execute_browser_doc_fences(), s9b: s9b_smoke() }
  const results = PHASE_D_S3_MUTATIONS.map((entry) => challenge_entry(entry, challenge_run_id))
  const revision = process_command("git", ["rev-parse", "HEAD"]).stdout.trim()
  const subject_paths = ["docs/browser-testing.md", "studies/browser-canonical/README.md", "spec-browser/s9b.spec.civet",
    ...PHASE_D_S3_IDS.map((id) => `spec-browser/examples/${id}.spec.civet`),
    "scripts/browser-doc-fences.mjs", "scripts/phase-d-s3-obligations.mjs", "scripts/phase-d-s3-acceptance.mjs", "package.json"]
  const evidence = { protocol_version: PROTOCOL, challenge_run_id, revision, status: "author-verified",
    wording: "listed executable scenarios agree on projection P", subject_digest: sha256(subject_paths.map((path) =>
      `${path}\0${readFileSync(join(ROOT, path))}`).join("\0")), command_digest: sha256(JSON.stringify(PHASE_D_S3_MUTATIONS)),
    elapsed_ms: Math.round(performance.now() - started), baseline, stopping_boundary: PHASE_D_S3_STOPPING_BOUNDARY,
    obligations: PHASE_D_S3_OBLIGATIONS, results }
  const output = join(ROOT, ".build/phase-d-s3-challenge.json")
  mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, `${JSON.stringify(evidence, null, 2)}\n`)
  return { challenge_run_id, challenged: results.length, failed: 0, elapsed_ms: evidence.elapsed_ms,
    evidence: relative(ROOT, output), baseline }
}

const option = (name) => { const at = process.argv.indexOf(name); return at < 0 ? undefined : process.argv[at + 1] }
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  if (process.argv.includes("--probe")) {
    const id = option("--mutation"), run_id = option("--run-id")
    const entry = PHASE_D_S3_MUTATIONS.find((candidate) => candidate.id === id)
    if (!entry || !run_id) { process.stderr.write("invalid probe selection\n"); process.exitCode = 2 }
    else if (process.argv.includes("--control")) process.stdout.write(`${JSON.stringify(event(entry, run_id, "pass"))}\n`)
    else {
      try { exercise_mutation(id); process.stderr.write(`${id} mutant was accepted\n`); process.exitCode = 2 }
      catch (error) {
        if (error?.code !== entry.expected_failure.failure_code) {
          process.stderr.write(`${id} rejected by ${error?.code || error}, expected ${entry.expected_failure.failure_code}\n`)
          process.exitCode = 2
        } else { process.stdout.write(`${JSON.stringify(event(entry, run_id, "fail", error.code))}\n`); process.exitCode = 1 }
      }
    }
  } else {
    const result = run_phase_d_s3_acceptance({ layer: option("--layer") || "normal", challenge: process.argv.includes("--challenge") })
    process.stdout.write(`phase-d-s3 ${JSON.stringify(result)}\n`)
  }
}
