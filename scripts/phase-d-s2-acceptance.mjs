#!/usr/bin/env node
import { strict as assert } from "node:assert"
import { spawnSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import {
  chmodSync, copyFileSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs"
import { dirname, join, relative } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"
import { build_input_files, build_tree_drift, content_build_state } from "./build.mjs"
import {
  BROWSER_PACKED_POLICY, browser_packed_export_targets, browser_packed_metadata_entries,
  browser_packed_readme_block, browser_packed_type_targets,
} from "./browser-packed-policy.mjs"
import { installed_package_boundary } from "./installed-package-boundary.mjs"
import { packed_diagnostic_matches } from "./packed-diagnostic.mjs"
import {
  phase_d_s2_execution_plans, validate_phase_d_s2_execution_plan, validate_phase_d_s2_registry,
} from "./phase-d-s2-obligations.mjs"

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const RESULT_PROTOCOL_VERSION = 1
const REQUIRED_STAGES = [
  "baseline-pass", "mutation-applied-once", "semantic-witness-satisfied",
  "mutant-command-run", "target-failure-observed", "restored-control-pass",
]

class ProtectedAssertionFailure extends Error {
  constructor(failure_code, message, observed = {}, expected = {}) {
    super(message)
    this.name = "ProtectedAssertionFailure"
    this.failure_code = failure_code
    this.observed = observed
    this.expected = expected
  }
}

class HarnessFailure extends Error {
  constructor(code, message, detail = {}) {
    super(message)
    this.name = "HarnessFailure"
    this.code = code
    this.detail = detail
  }
}

const sha256 = (value) => createHash("sha256").update(value).digest("hex")
const fail_assertion = (code, message, observed, expected) => {
  throw new ProtectedAssertionFailure(code, message, observed, expected)
}
const require_assertion = (condition, code, message, observed = {}, expected = {}) => {
  if (!condition) fail_assertion(code, message, observed, expected)
}
const temporary = (prefix, fn) => {
  const root = mkdtempSync(join(tmpdir(), prefix))
  try { return fn(root) } finally { rmSync(root, { recursive: true, force: true }) }
}
const file = (path, value = "same\n", mode = 0o644) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, value, { mode })
  chmodSync(path, mode)
}

const repository_copy = (source = ROOT) => {
  const holder = mkdtempSync(join(tmpdir(), "civetan-s2-repository-"))
  const copy = join(holder, "repository")
  cpSync(source, copy, {
    recursive: true,
    filter: (path) => {
      const top = relative(source, path).split("/")[0]
      return ![
        ".git", ".build", "artifacts", "coverage", "dev-docs", "node_modules", "packages",
      ].includes(top)
    },
  })
  symlinkSync(join(source, "node_modules"), join(copy, "node_modules"), "dir")
  return { holder, copy }
}

const process_command = (cwd, executable, args, options = {}) => {
  const result = spawnSync(executable, args, {
    cwd, encoding: "utf8", env: { ...process.env, NO_COLOR: "1", ...options.env },
    maxBuffer: 20 * 1024 * 1024, timeout: options.timeout ?? 120_000,
  })
  return {
    started: !result.error || result.error.code !== "ENOENT",
    timed_out: result.error?.code === "ETIMEDOUT",
    status: result.status,
    signal: result.signal,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error?.message,
  }
}

const boundary_tree = (root) => {
  const consumer = join(root, "consumer")
  const installed = join(consumer, "node_modules/civetan-dance")
  const expected_package = join(root, "expected")
  const materialized_mode = 0o644 | (0o666 & ~process.umask())
  file(join(installed, "dist/browser-public.js"), "export {}\n", materialized_mode)
  file(join(installed, "dist/browser-public.d.ts"), "export {}\n", materialized_mode)
  file(join(expected_package, "dist/browser-public.js"), "export {}\n", 0o644)
  file(join(expected_package, "dist/browser-public.d.ts"), "export {}\n", 0o644)
  return {
    consumer, installed, expected_package,
    resolved: {
      runtime: join(installed, "dist/browser-public.js"),
      declaration: join(installed, "dist/browser-public.d.ts"),
    },
  }
}

const framing_state = (at, records, witness, state = content_build_state) => {
  const out = join(at, "out")
  file(join(out, "result.js"), "built\n")
  for (const record of records) {
    if (record.kind !== "regular-file") throw new HarnessFailure("WITNESS_KIND", "F1 witness requires regular-file records")
    file(join(at, record.path), Buffer.from(record.bytes_segments.join("")), record.mode)
  }
  return state({
    root: at, inputs: records.map(({ path }) => join(at, path)), out,
    outputs: [join(out, "result.js")], salt: witness.salt,
  })
}

const probe_input_framing = (plan) => temporary("civetan-s2-f1-", (root) => {
  const witness = plan.semantic_witness
  const left = framing_state(join(root, "left"), witness.left_records, witness)
  const right = framing_state(join(root, "right"), witness.right_records, witness)
  require_assertion(left.inputs !== right.inputs, "AMBIGUOUS_FRAMING_ACCEPTED",
    "the two full record sequences produced one build-input digest",
    { left: left.inputs, right: right.inputs }, { relation: "different" })
  return { completed: true, observed: { left: left.inputs, right: right.inputs } }
})

const probe_input_wiring = () => {
  const { holder, copy } = repository_copy()
  try {
    const source = join(copy, "src/warnings.mjs")
    const original = readFileSync(source)
    const added = "src/warnings.mjs.z"
    const mode = lstatSync(source).mode & 0o7777
    const before = Buffer.concat([
      original, Buffer.from("\n/*"), Buffer.from([0]), Buffer.from(added), Buffer.from([0]),
      Buffer.from("regular-file"), Buffer.from([0]), Buffer.from(String(mode)), Buffer.from([0]),
      Buffer.from("*/\n"),
    ])
    writeFileSync(source, before)
    let result = process_command(copy, process.execPath, ["scripts/build.mjs", "runtime"])
    if (result.status !== 0 || result.signal || result.timed_out)
      throw new HarnessFailure("F1_INITIAL_RUNTIME", "initial runtime fixture failed", result)
    const stale = readFileSync(join(copy, "dist/warnings.js"))
    writeFileSync(source, Buffer.concat([original, Buffer.from("\n/*")]))
    file(join(copy, added), "*/\n", mode)
    result = process_command(copy, process.execPath, ["scripts/build.mjs", "runtime"])
    if (result.status !== 0 || result.signal || result.timed_out)
      throw new HarnessFailure("F1_SECOND_RUNTIME", "second runtime fixture failed", result)
    const rebuilt = readFileSync(join(copy, "dist/warnings.js"))
    require_assertion(!rebuilt.equals(stale) && rebuilt.subarray(-2).equals(Buffer.from("/*")),
      "AMBIGUOUS_FRAMING_ACCEPTED", "runtime retained output from the colliding full-record witness",
      { stale_output_retained: rebuilt.equals(stale) }, { stale_output_retained: false })
    return { completed: true, observed: { stale_output_retained: false } }
  } finally { rmSync(holder, { recursive: true, force: true }) }
}

const probe_declarations = async () => {
  const { holder, copy } = repository_copy()
  try {
    const module = await import(`${pathToFileURL(join(copy, "scripts/build.mjs")).href}?probe=${randomUUID()}`)
    const declaration = join(copy, "dist/browser-public.d.ts")
    writeFileSync(declaration, `${readFileSync(declaration, "utf8")}\nexport type WiringRegression = never\n`)
    let rejected = false
    try { await module.check() } catch (error) {
      if (error?.code !== "DECLARATION_TREE_DRIFT" || error?.assertion_id !== "stale-declaration-is-rejected")
        throw new HarnessFailure("F2_UNEXPECTED_BUILD_ERROR", "build check failed outside the target assertion", {
          code: error?.code, assertion_id: error?.assertion_id, message: error?.message,
        })
      rejected = true
    }
    require_assertion(rejected, "STALE_DECLARATION_ACCEPTED", "build check accepted a stale declaration",
      { rejected }, { rejected: true })
    return { completed: true, observed: { rejected } }
  } finally { rmSync(holder, { recursive: true, force: true }) }
}

const probe_diagnostic = () => {
  const want = {
    directive: 1, line: 88, code: 2741,
    reasons: ["Property 'identity' is missing", "required in type 'Visitor'"],
  }
  const good = [{
    line: 88, code: 2741,
    message: "Property 'identity' is missing in type '{}' but required in type 'Visitor'.",
  }]
  const wrong = [{
    line: 88, code: 2741,
    message: "Property 'identity' is missing in type '{}' but required in type '{ identity: string; }'.",
  }]
  const observed = { good: packed_diagnostic_matches(want, good), wrong: packed_diagnostic_matches(want, wrong) }
  require_assertion(observed.good && !observed.wrong, "WRONG_DIAGNOSTIC_ACCEPTED",
    "diagnostic comparator accepted the wrong reason or rejected the named reason", observed,
    { good: true, wrong: false })
  return { completed: true, observed }
}

const probe_boundary = () => {
  const observed = {}
  temporary("civetan-s2-f4-ok-", (root) => {
    const options = boundary_tree(root)
    const result = installed_package_boundary(options)
    observed.valid = result.ok === true && result.observation?.physical_installed === realpathSync(options.installed)
      && result.observation?.installed_entries === result.observation?.expected_entries
  })
  temporary("civetan-s2-f4-root-", (root) => {
    const repository = join(root, "repository")
    file(join(repository, "dist/browser-public.js"))
    const consumer = join(root, "consumer")
    mkdirSync(join(consumer, "node_modules"), { recursive: true })
    const installed = join(consumer, "node_modules/civetan-dance")
    symlinkSync(repository, installed, "dir")
    const result = installed_package_boundary({ consumer, installed, resolved: {} })
    observed.symlink_root_rejected = result.ok === false && /package root is a symlink/.test(result.reason)
  })
  temporary("civetan-s2-f4-manifest-", (root) => {
    const options = boundary_tree(root)
    file(join(options.installed, "extra.js"), "extra\n")
    const result = installed_package_boundary(options)
    observed.manifest_drift_rejected = result.ok === false && /installed files differ from tarball/.test(result.reason)
  })
  require_assertion(Object.values(observed).every(Boolean), "BOUNDARY_BYPASS_ACCEPTED",
    "installed boundary did not preserve the listed positive and negative outcomes", observed,
    { valid: true, symlink_root_rejected: true, manifest_drift_rejected: true })
  return { completed: true, observed }
}

const probe_metadata = () => {
  const package_json = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
  const observed = {
    entries: browser_packed_metadata_entries(package_json),
    exports: browser_packed_export_targets(package_json),
    types: browser_packed_type_targets(package_json),
  }
  const expected = {
    entries: BROWSER_PACKED_POLICY.packageOwnedEntries,
    exports: BROWSER_PACKED_POLICY.packageOwnedExportTargets,
    types: BROWSER_PACKED_POLICY.packageOwnedTypeTargets,
  }
  require_assertion(JSON.stringify(observed) === JSON.stringify(expected), "PUBLIC_METADATA_DRIFT_ACCEPTED",
    "package metadata differs from the listed entry/condition/target projections", observed, expected)
  const changed = structuredClone(package_json)
  changed.exports["./browser"].development = "./dist/public.js"
  require_assertion(
    JSON.stringify(browser_packed_export_targets(changed)) !== JSON.stringify(expected.exports),
    "PUBLIC_METADATA_DRIFT_ACCEPTED", "an added runtime condition did not change the export projection")
  assert.ok(browser_packed_readme_block(readFileSync(join(ROOT, "README.md"), "utf8")).length > 0)
  return { completed: true, observed }
}

const probe_filesystem_identity = () => {
  const observed = {}
  temporary("civetan-s2-f6-mode-", (root) => {
    const fresh = join(root, "fresh")
    const shipped = join(root, "shipped")
    file(join(fresh, "a.js"), "same\n", 0o644)
    file(join(shipped, "a.js"), "same\n", 0o755)
    observed.mode_rejected = /metadata is stale/.test(build_tree_drift(fresh, shipped) || "")
  })
  temporary("civetan-s2-f6-kind-", (root) => {
    const fresh = join(root, "fresh")
    const shipped = join(root, "shipped")
    file(join(fresh, "a.js"))
    file(join(root, "target.js"))
    mkdirSync(shipped)
    symlinkSync(join(root, "target.js"), join(shipped, "a.js"))
    observed.kind_rejected = /metadata is stale/.test(build_tree_drift(fresh, shipped) || "")
  })
  temporary("civetan-s2-f6-hardlink-", (root) => {
    const options = boundary_tree(root)
    const linked = join(root, "repository-browser.js")
    copyFileSync(join(options.installed, "dist/browser-public.js"), linked)
    rmSync(join(options.installed, "dist/browser-public.js"))
    linkSync(linked, join(options.installed, "dist/browser-public.js"))
    const result = installed_package_boundary(options)
    observed.hardlink_rejected = result.ok === false && /hardlinked file/.test(result.reason)
  })
  require_assertion(Object.values(observed).every(Boolean), "FILESYSTEM_IDENTITY_DRIFT_ACCEPTED",
    "a listed filesystem identity change was accepted", observed,
    { mode_rejected: true, kind_rejected: true, hardlink_rejected: true })
  return { completed: true, observed }
}

const probe_compiler_bytes = () => {
  const inputs = build_input_files().map((path) => path.replaceAll("\\", "/"))
  const endings = [
    "/@danielx/civet/dist/civet", "/@danielx/civet/package.json",
    "/typescript/bin/tsc", "/typescript/lib/typescript.js", "/typescript/package.json",
  ]
  const missing = endings.filter((ending) => !inputs.some((path) => path.endsWith(ending)))
  require_assertion(missing.length === 0, "COMPILER_BYTES_OMITTED",
    "build input inventory omits listed compiler paths", { missing }, { missing: [] })
  return { completed: true, observed: { matched: endings.length } }
}

const EXECUTORS = Object.freeze({
  "S2-F1-INPUT-FRAMING": (plan) => plan.layer === "wiring" ? probe_input_wiring() : probe_input_framing(plan),
  "S2-F2-DECL-WIRING": probe_declarations,
  "S2-F3-DIAGNOSTIC-ORACLE": probe_diagnostic,
  "S2-F4-BOUNDARY-WIRING": probe_boundary,
  "S2-F5-PUBLIC-METADATA": probe_metadata,
  "S2-F6-FILESYSTEM-IDENTITY": probe_filesystem_identity,
  "S2-F7-COMPILER-BYTES": probe_compiler_bytes,
})

export const PHASE_D_S2_DISPATCH = Object.freeze(phase_d_s2_execution_plans())

export const execute_handler = async (plan, executors = EXECUTORS) => {
  const executor = executors[plan.handler_key]
  if (typeof executor !== "function") throw new HarnessFailure("EXECUTOR_MISSING", `missing executor ${plan.handler_key}`)
  const evidence = await executor(plan)
  if (evidence?.completed !== true || !evidence.observed || typeof evidence.observed !== "object")
    throw new HarnessFailure("ACTION_EVIDENCE_MISSING", `executor ${plan.handler_key} returned no completion evidence`)
  return evidence
}

const result_event = (plan, run_id, status, detail = {}) => ({
  protocol_version: RESULT_PROTOCOL_VERSION,
  run_id,
  obligation_id: plan.id,
  layer: plan.layer,
  assertion_id: plan.expected_failure.failure_set[0].assertion_id,
  status,
  failure_code: status === "fail" ? plan.expected_failure.failure_set[0].failure_code : null,
  stage: "protected-command",
  observed: detail.observed || {},
  expected: detail.expected || {},
})

const write_result = (event) => {
  const path = process.env.PHASE_D_S2_RESULT_FILE
  if (!path) throw new HarnessFailure("RESULT_DESTINATION_MISSING", "PHASE_D_S2_RESULT_FILE is required in probe mode")
  writeFileSync(path, `${JSON.stringify(event)}\n`, { flag: "wx" })
}

const run_probe = async (plan) => {
  const run_id = process.env.PHASE_D_S2_RUN_ID
  if (!run_id) throw new HarnessFailure("RUN_ID_MISSING", "PHASE_D_S2_RUN_ID is required in probe mode")
  try {
    const evidence = await execute_handler(plan)
    write_result(result_event(plan, run_id, "pass", evidence))
    return 0
  } catch (error) {
    if (error instanceof ProtectedAssertionFailure) {
      write_result(result_event(plan, run_id, "fail", error))
      console.error(`[${plan.id}][${plan.layer}] ${error.message}`)
      return 1
    }
    write_result({
      protocol_version: RESULT_PROTOCOL_VERSION, run_id, obligation_id: plan.id, layer: plan.layer,
      assertion_id: "harness", status: "error", failure_code: error?.code || "HARNESS_ERROR",
      stage: "harness", observed: { message: error?.message }, expected: {},
    })
    console.error(error?.stack || error)
    return 2
  }
}

const EVENT_KEYS = [
  "assertion_id", "expected", "failure_code", "layer", "obligation_id", "observed",
  "protocol_version", "run_id", "stage", "status",
].sort()
const validate_event = (event) => {
  if (!event || typeof event !== "object" || Array.isArray(event))
    throw new HarnessFailure("RESULT_SCHEMA", "result event is not an object")
  if (JSON.stringify(Object.keys(event).sort()) !== JSON.stringify(EVENT_KEYS))
    throw new HarnessFailure("RESULT_SCHEMA", "result event keys differ from protocol v1")
  if (event.protocol_version !== RESULT_PROTOCOL_VERSION || typeof event.run_id !== "string" || !event.run_id)
    throw new HarnessFailure("RESULT_SCHEMA", "result event version or run ID is invalid")
  if (!["pass", "fail", "error"].includes(event.status) || typeof event.stage !== "string")
    throw new HarnessFailure("RESULT_SCHEMA", "result event discriminants are invalid")
  if (!event.observed || typeof event.observed !== "object" || !event.expected || typeof event.expected !== "object")
    throw new HarnessFailure("RESULT_SCHEMA", "result event observations are invalid")
  return event
}

const read_events = (path) => {
  if (!existsSync(path)) throw new HarnessFailure("RESULT_MISSING", "protected command produced no result file")
  const lines = readFileSync(path, "utf8").split("\n").filter(Boolean)
  if (lines.length === 0) throw new HarnessFailure("RESULT_MISSING", "protected command result file is empty")
  return lines.map((line) => {
    try { return validate_event(JSON.parse(line)) }
    catch (error) {
      if (error instanceof HarnessFailure) throw error
      throw new HarnessFailure("RESULT_PARSE", "protected command result is not JSON")
    }
  })
}

const run_protected = (plan, cwd, phase) => temporary("civetan-s2-result-", (result_root) => {
  const run_id = `${phase}-${randomUUID()}`
  const result_file = join(result_root, "result.jsonl")
  const command = plan.protected_command
  const executable = command.executable === "node" ? process.execPath : command.executable
  const process_result = process_command(cwd, executable, command.argv, {
    env: { PHASE_D_S2_RESULT_FILE: result_file, PHASE_D_S2_RUN_ID: run_id },
  })
  let events = []
  try { events = read_events(result_file) } catch (error) {
    if (error.code !== "RESULT_MISSING") throw error
  }
  return { ...process_result, events, run_id, argv: [executable, ...command.argv], cwd }
})

const event_projection = ({ obligation_id, layer, assertion_id, failure_code }) =>
  ({ obligation_id, layer, assertion_id, failure_code })

const assess_baseline = (plan, result) => {
  if (!result.started) throw new HarnessFailure("COMMAND_NOT_STARTED", "baseline command was not started")
  if (result.timed_out) throw new HarnessFailure("COMMAND_TIMEOUT", "baseline command timed out")
  if (result.signal) throw new HarnessFailure("COMMAND_SIGNAL", "baseline command ended by signal")
  if (result.status !== 0) throw new HarnessFailure("BASELINE_EXIT", `baseline exited ${result.status}`)
  if (result.events.length !== 1) throw new HarnessFailure("RESULT_SET", "baseline must return one event")
  const event = result.events[0]
  const expected = plan.expected_failure.failure_set[0]
  if (event.run_id !== result.run_id) throw new HarnessFailure("RUN_ID_MISMATCH", "baseline result run ID differs")
  if (event.status !== "pass" || event.stage !== "protected-command" || event.failure_code !== null ||
      event.obligation_id !== plan.id || event.layer !== plan.layer || event.assertion_id !== expected.assertion_id)
    throw new HarnessFailure("BASELINE_EVENT", "baseline did not return the target assertion pass event")
}

const assess_mutant = (plan, result) => {
  if (!result.started) throw new HarnessFailure("COMMAND_NOT_STARTED", "mutant command was not started")
  if (result.timed_out) throw new HarnessFailure("COMMAND_TIMEOUT", "mutant command timed out")
  if (result.signal) throw new HarnessFailure("COMMAND_SIGNAL", "mutant command ended by signal")
  if (result.status !== plan.expected_failure.process_exit)
    throw new HarnessFailure("MUTANT_EXIT", `mutant exited ${result.status}, expected ${plan.expected_failure.process_exit}`)
  if (result.events.length === 0) throw new HarnessFailure("RESULT_MISSING", "mutant returned no result event")
  if (result.events.some((event) => event.status === "error" || event.stage === "harness"))
    throw new HarnessFailure("HARNESS_EVENT", "mutant returned a harness error")
  if (result.events.some((event) => event.run_id !== result.run_id))
    throw new HarnessFailure("RUN_ID_MISMATCH", "mutant result run ID differs")
  if (result.events.length !== plan.expected_failure.failure_set.length)
    throw new HarnessFailure("FAILURE_SET_MISMATCH", "mutant result event count differs from the ledger")
  const actual = result.events.filter((event) => event.status === "fail").map(event_projection)
  const expected = plan.expected_failure.failure_set.map(event_projection)
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new HarnessFailure("FAILURE_SET_MISMATCH", "mutant failure set differs from the ledger", { actual, expected })
}

const apply_mutation = (copy, recipe) => {
  if (recipe.operation !== "replace-once") throw new HarnessFailure("MUTATION_OPERATION", `unknown mutation operation ${recipe.operation}`)
  const path = join(copy, recipe.target)
  const source = readFileSync(path, "utf8")
  const occurrences = source.split(recipe.before).length - 1
  if (occurrences !== 1) throw new HarnessFailure("MUTATION_COUNT", `mutation matched ${occurrences} sites`, { target: recipe.target })
  const changed = source.replace(recipe.before, recipe.after)
  const before_sha256 = sha256(source)
  const after_sha256 = sha256(changed)
  if (before_sha256 === after_sha256) throw new HarnessFailure("MUTATION_NO_DELTA", "mutation produced no byte change")
  writeFileSync(path, changed)
  return { path, source, occurrences, before_sha256, after_sha256 }
}

const restore_mutation = (receipt) => {
  writeFileSync(receipt.path, receipt.source)
  const restored_sha256 = sha256(readFileSync(receipt.path))
  if (restored_sha256 !== receipt.before_sha256)
    throw new HarnessFailure("RESTORE_DIGEST", "restored mutation target differs from baseline")
  return restored_sha256
}

const record_stream = (witness, records, framed) => {
  const chunks = []
  const add = (value) => {
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(String(value))
    if (framed) {
      const length = Buffer.alloc(8)
      length.writeBigUInt64BE(BigInt(bytes.length))
      chunks.push(length, bytes)
    } else chunks.push(bytes, Buffer.from([0]))
  }
  add(witness.salt)
  for (const record of records) {
    add(record.path); add(record.kind); add(record.mode); add(Buffer.from(record.bytes_segments.join("")))
  }
  return Buffer.concat(chunks)
}

const imported = (copy, path) => import(`${pathToFileURL(join(copy, path)).href}?witness=${randomUUID()}`)

export const verify_semantic_witness = async (plan, copy) => {
  const witness = plan.semantic_witness
  if (witness.kind === "record-framing-collision") {
    for (const record of [...witness.left_records, ...witness.right_records])
      for (const key of ["path", "kind", "mode", "bytes_segments"])
        if (record[key] === undefined) throw new HarnessFailure("WITNESS_SCHEMA", `F1 witness record lacks ${key}`)
    const delimiter_left = record_stream(witness, witness.left_records, false)
    const delimiter_right = record_stream(witness, witness.right_records, false)
    const framed_left = record_stream(witness, witness.left_records, true)
    const framed_right = record_stream(witness, witness.right_records, true)
    if (!delimiter_left.equals(delimiter_right) || framed_left.equals(framed_right))
      throw new HarnessFailure("WITNESS_RELATION", "F1 witness does not have the declared stream relations")
    const module = await imported(copy, "scripts/build.mjs")
    const states = temporary("civetan-s2-w1-", (root) => [
      framing_state(join(root, "left"), witness.left_records, witness, module.content_build_state),
      framing_state(join(root, "right"), witness.right_records, witness, module.content_build_state),
    ])
    if (states[0].inputs !== states[1].inputs)
      throw new HarnessFailure("WITNESS_NOT_SATISFIED", "mutated framing did not exhibit the declared collision")
    return { satisfied: true, witness_id: witness.witness_id, delimiter_sha256: sha256(delimiter_left),
      framed_left_sha256: sha256(framed_left), framed_right_sha256: sha256(framed_right) }
  }
  if (witness.kind === "stale-declaration") {
    const nested = repository_copy(copy)
    try {
      const module = await imported(nested.copy, "scripts/build.mjs")
      const declaration = join(nested.copy, "dist/browser-public.d.ts")
      writeFileSync(declaration, `${readFileSync(declaration, "utf8")}\nexport type WitnessDrift = never\n`)
      try { await module.check() } catch (error) {
        throw new HarnessFailure("WITNESS_NOT_SATISFIED", "mutated check rejected the stale declaration", { code: error?.code })
      }
      return { satisfied: true, witness_id: witness.witness_id, stale_declaration_accepted: true }
    } finally { rmSync(nested.holder, { recursive: true, force: true }) }
  }
  if (witness.kind === "wrong-diagnostic") {
    const module = await imported(copy, "scripts/packed-diagnostic.mjs")
    const accepted = module.packed_diagnostic_matches(
      { line: 88, code: 2741, reasons: ["required in type 'Visitor'"] },
      [{ line: 88, code: 2741, message: "required in type '{ identity: string; }'" }])
    if (!accepted) throw new HarnessFailure("WITNESS_NOT_SATISFIED", "mutated comparator rejected the wrong diagnostic")
    return { satisfied: true, witness_id: witness.witness_id, wrong_reason_accepted: true }
  }
  if (witness.kind === "symlink-package-root") {
    const module = await imported(copy, "scripts/installed-package-boundary.mjs")
    return temporary("civetan-s2-w4-", (root) => {
      const repository = join(root, "repository")
      file(join(repository, "dist/browser-public.js"))
      const consumer = join(root, "consumer")
      mkdirSync(join(consumer, "node_modules"), { recursive: true })
      const installed = join(consumer, "node_modules/civetan-dance")
      symlinkSync(repository, installed, "dir")
      const result = module.installed_package_boundary({ consumer, installed, resolved: {} })
      if (result.ok !== true) throw new HarnessFailure("WITNESS_NOT_SATISFIED", "mutated boundary rejected the symlink root")
      return { satisfied: true, witness_id: witness.witness_id, symlink_root_accepted: true }
    })
  }
  if (witness.kind === "extra-export-condition") {
    const package_json = JSON.parse(readFileSync(join(copy, "package.json"), "utf8"))
    const observed = package_json.exports?.["./browser"]?.development
    if (observed !== witness.input.target)
      throw new HarnessFailure("WITNESS_NOT_SATISFIED", "mutated package lacks the added runtime condition")
    return { satisfied: true, witness_id: witness.witness_id, condition: witness.input.condition, target: observed }
  }
  if (witness.kind === "same-bytes-different-mode") {
    const module = await imported(copy, "scripts/build.mjs")
    return temporary("civetan-s2-w6-", (root) => {
      const fresh = join(root, "fresh"), shipped = join(root, "shipped")
      file(join(fresh, witness.input.path), witness.input.bytes, witness.input.fresh_mode)
      file(join(shipped, witness.input.path), witness.input.bytes, witness.input.shipped_mode)
      const drift = module.build_tree_drift(fresh, shipped)
      if (drift !== undefined) throw new HarnessFailure("WITNESS_NOT_SATISFIED", "mutated comparator rejected mode drift", { drift })
      return { satisfied: true, witness_id: witness.witness_id, mode_drift_accepted: true }
    })
  }
  if (witness.kind === "compiler-implementation-omitted") {
    const module = await imported(copy, "scripts/build.mjs")
    const inputs = module.build_input_files().map((path) => path.replaceAll("\\", "/"))
    const present = witness.input.filter((ending) => inputs.some((path) => path.endsWith(ending)))
    if (present.length) throw new HarnessFailure("WITNESS_NOT_SATISFIED", "mutated compiler inventory retained named implementation paths", { present })
    return { satisfied: true, witness_id: witness.witness_id, omitted: witness.input }
  }
  throw new HarnessFailure("WITNESS_KIND", `unknown witness kind ${witness.kind}`)
}

const challenge_plan = async (plan, challenge_run_id = `challenge-${randomUUID()}`) => {
  const stages = []
  const baseline = run_protected(plan, ROOT, `${challenge_run_id}:baseline`)
  assess_baseline(plan, baseline)
  stages.push({ stage: "baseline-pass", challenge_run_id, run_id: baseline.run_id, exit: baseline.status,
    argv: baseline.argv, cwd: baseline.cwd, event_sha256: sha256(JSON.stringify(baseline.events)) })

  const { holder, copy } = repository_copy()
  try {
    const mutation = apply_mutation(copy, plan.mutation_recipe)
    stages.push({ stage: "mutation-applied-once", challenge_run_id, recipe_id: plan.forbidden_variant_id,
      occurrences: mutation.occurrences, before_sha256: mutation.before_sha256, after_sha256: mutation.after_sha256 })

    const witness = await verify_semantic_witness(plan, copy)
    if (witness.satisfied !== true) throw new HarnessFailure("WITNESS_EVIDENCE", "semantic witness returned no satisfaction evidence")
    stages.push({ stage: "semantic-witness-satisfied", challenge_run_id, ...witness })

    const mutant = run_protected(plan, copy, `${challenge_run_id}:mutant`)
    stages.push({ stage: "mutant-command-run", challenge_run_id, run_id: mutant.run_id, exit: mutant.status,
      argv: mutant.argv, cwd: mutant.cwd, event_sha256: sha256(JSON.stringify(mutant.events)),
      termination: mutant.signal ? "signal" : mutant.timed_out ? "timeout" : "normal-exit" })
    assess_mutant(plan, mutant)
    stages.push({ stage: "target-failure-observed", challenge_run_id, run_id: mutant.run_id,
      failures: mutant.events.filter(({ status }) => status === "fail").map(event_projection) })

    const restored_sha256 = restore_mutation(mutation)
    const control = run_protected(plan, copy, `${challenge_run_id}:control`)
    assess_baseline(plan, control)
    stages.push({ stage: "restored-control-pass", challenge_run_id, run_id: control.run_id, exit: control.status,
      restored_sha256, event_sha256: sha256(JSON.stringify(control.events)) })
  } finally { rmSync(holder, { recursive: true, force: true }) }
  if (JSON.stringify(stages.map(({ stage }) => stage)) !== JSON.stringify(REQUIRED_STAGES))
    throw new HarnessFailure("STAGE_ORDER", "challenge stages are missing or out of order")
  return { challenge_run_id, forbidden_variant_id: plan.forbidden_variant_id, stages }
}

const expect_rejection = async (id, fn, expected_code) => {
  try {
    await fn()
    throw new Error(`${id} control was not rejected`)
  } catch (error) {
    if (error?.message === `${id} control was not rejected`) throw error
    if (expected_code && error?.code !== expected_code)
      throw new Error(`${id} rejected with ${error?.code}, expected ${expected_code}`)
    return { id, rejected_by: error?.code || error?.message }
  }
}

export const run_phase_d_s2_negative_controls = async () => {
  const plan = PHASE_D_S2_DISPATCH[0]
  const run_id = "negative-run"
  const pass = result_event(plan, run_id, "pass", { observed: {} })
  const fail = result_event(plan, run_id, "fail", { observed: {} })
  const wrong = { ...fail, obligation_id: "S2-F2-DECL-WIRING", layer: "wiring",
    assertion_id: "stale-declaration-is-rejected", failure_code: "STALE_DECLARATION_ACCEPTED" }
  const base_result = { started: true, timed_out: false, status: 1, signal: null, events: [fail], run_id }
  const controls = []
  controls.push(await expect_rejection("S2-N1-ROUND1-DELIMITER-WITNESS", () => {
    const weak = structuredClone(plan.semantic_witness)
    delete weak.left_records[0].kind
    for (const record of [...weak.left_records, ...weak.right_records])
      for (const key of ["path", "kind", "mode", "bytes_segments"])
        if (record[key] === undefined) throw new HarnessFailure("WITNESS_SCHEMA", `weak witness lacks ${key}`)
  }, "WITNESS_SCHEMA"))
  controls.push(await expect_rejection("S2-N2-ROUND1-OUTPUT-SUBSTRING", () =>
    assess_mutant(plan, { ...base_result, stdout: `[${plan.id}] PASS`, events: [wrong] }), "FAILURE_SET_MISMATCH"))
  controls.push(await expect_rejection("S2-N3-ROUND1-ALL-EXECUTORS-NOOP", () =>
    execute_handler(plan, Object.fromEntries(Object.keys(EXECUTORS).map((key) => [key, () => undefined]))), "ACTION_EVIDENCE_MISSING"))
  controls.push(await expect_rejection("S2-N4-COMMAND-NOT-STARTED", () =>
    assess_mutant(plan, { ...base_result, started: false }), "COMMAND_NOT_STARTED"))
  controls.push(await expect_rejection("S2-N5-RESULT-MISSING", () =>
    assess_mutant(plan, { ...base_result, events: [] }), "RESULT_MISSING"))
  controls.push(await expect_rejection("S2-N6-WRONG-ASSERTION", () =>
    assess_mutant(plan, { ...base_result, events: [wrong] }), "FAILURE_SET_MISMATCH"))
  controls.push(await expect_rejection("S2-N7-SIGNAL-TERMINATION", () =>
    assess_mutant(plan, { ...base_result, status: null, signal: "SIGTERM" }), "COMMAND_SIGNAL"))
  controls.push(await expect_rejection("S2-N8-TIMEOUT", () =>
    assess_mutant(plan, { ...base_result, status: null, timed_out: true }), "COMMAND_TIMEOUT"))
  controls.push(await expect_rejection("S2-N9-MUTATION-NOT-APPLIED", () => temporary("civetan-s2-n9-", (root) => {
    file(join(root, "target"), "unrelated")
    apply_mutation(root, { operation: "replace-once", target: "target", before: "absent", after: "changed" })
  }), "MUTATION_COUNT"))
  controls.push(await expect_rejection("S2-N10-RESULT-SCHEMA", () => validate_event({ ...pass, extra: true }), "RESULT_SCHEMA"))
  controls.push(await expect_rejection("S2-N11-RUN-ID-MISMATCH", () =>
    assess_mutant(plan, { ...base_result, events: [{ ...fail, run_id: "other-run" }] }), "RUN_ID_MISMATCH"))
  controls.push(await expect_rejection("S2-N12-EXTRA-FAILURE", () =>
    assess_mutant(plan, { ...base_result, events: [fail, wrong] }), "FAILURE_SET_MISMATCH"))
  controls.push(await expect_rejection("S2-N13-LEDGER-COMMAND-MISSING", () => {
    const held = structuredClone(plan); held.protected_command = {}
    validate_phase_d_s2_execution_plan(held)
  }))
  controls.push(await expect_rejection("S2-N14-LEDGER-EXPECTED-MISSING", () => {
    const held = structuredClone(plan); held.expected_failure = {}
    validate_phase_d_s2_execution_plan(held)
  }))
  controls.push(await expect_rejection("S2-N15-HANDLER-KEY-MISMATCH", () =>
    validate_phase_d_s2_registry(PHASE_D_S2_DISPATCH, Object.keys(EXECUTORS).slice(1))))
  controls.push(await expect_rejection("S2-N16-EMPTY-LAYERS", () =>
    validate_phase_d_s2_registry([])))
  return controls
}

export const run_phase_d_s2_acceptance = async ({ layer, id, challenge = false } = {}) => {
  validate_phase_d_s2_registry(PHASE_D_S2_DISPATCH, Object.keys(EXECUTORS))
  const selected = PHASE_D_S2_DISPATCH.filter((entry) =>
    (!layer || entry.layer === layer) && (!id || entry.id === id))
  if (selected.length === 0) throw new Error("phase D Section 2 acceptance runner dispatched 0 obligations")
  let failed = 0
  const challenge_run_id = challenge ? `challenge-${randomUUID()}` : undefined
  const results = []
  for (const entry of selected) {
    const started = performance.now()
    try {
      const evidence = challenge ? await challenge_plan(entry, challenge_run_id) : await execute_handler(entry)
      results.push({ id: entry.id, layer: entry.layer, status: "pass", evidence })
      console.log(`[${entry.id}][${entry.layer}] PASS ${Math.round(performance.now() - started)}ms ${JSON.stringify(evidence)}`)
    } catch (error) {
      failed++
      results.push({ id: entry.id, layer: entry.layer, status: "fail",
        error: { code: error?.code, message: error?.message } })
      console.error(`[${entry.id}][${entry.layer}] FAIL ${error?.stack || error}`)
    }
  }
  if (challenge) {
    const git = process_command(ROOT, "git", ["rev-parse", "HEAD"], { timeout: 10_000 })
    const output = join(ROOT, selected[0].evidence.output)
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, `${JSON.stringify({
      protocol_version: RESULT_PROTOCOL_VERSION,
      challenge_run_id,
      generated_at: new Date().toISOString(),
      revision: git.status === 0 ? git.stdout.trim() : "unavailable",
      working_tree: "includes-uncommitted-changes",
      command_digest: sha256(JSON.stringify(PHASE_D_S2_DISPATCH.map((entry) => ({
        id: entry.id, layer: entry.layer, protected_command: entry.protected_command,
        expected_failure: entry.expected_failure, mutation_recipe: entry.mutation_recipe,
        semantic_witness: entry.semantic_witness,
      })))),
      selected: selected.map(({ id, layer }) => ({ id, layer })),
      failed,
      results,
    }, null, 2)}\n`)
    console.log(`phase-d-s2 evidence=${relative(ROOT, output)} challenge_run_id=${challenge_run_id}`)
  }
  console.log(`phase-d-s2 dispatched=${selected.length} failed=${failed}`)
  if (failed) process.exitCode = 1
  return { dispatched: selected.length, failed }
}

const option = (name) => {
  const index = process.argv.indexOf(name)
  return index < 0 ? undefined : process.argv[index + 1]
}

const s2_run_layer = async (layer) => {
  validate_phase_d_s2_registry(PHASE_D_S2_DISPATCH, Object.keys(EXECUTORS))
  const selected = PHASE_D_S2_DISPATCH.filter((plan) => plan.layer === layer)
  if (!selected.length) throw new HarnessFailure("PLAN_SELECTION", `Section 2 layer ${layer} selected no plans`)
  const results = []
  for (const plan of selected) results.push({ id: plan.id, layer: plan.layer, evidence: await execute_handler(plan) })
  return { dispatched: results.length, results }
}

export const phase_d_s2_adapter = Object.freeze({
  section: "phase-d-s2", plans: PHASE_D_S2_DISPATCH,
  required_plan_ids: Object.freeze(PHASE_D_S2_DISPATCH.map(({ id, layer }) => `${id}@${layer}`).sort()),
  validate: (plans) => validate_phase_d_s2_registry(plans, Object.keys(EXECUTORS)),
  execute_protected: (plan) => {
    if (plan.protected_profile !== "phase-d-s2-probe-v1")
      throw new HarnessFailure("UNKNOWN_PROFILE", `unknown Section 2 protected profile ${plan.protected_profile}`)
    return execute_handler(plan)
  },
  semantic_witness: (plan, root) => verify_semantic_witness(plan, root),
  run_layer: s2_run_layer,
  subject_paths: Object.freeze([
    "scripts/phase-d-acceptance.mjs", "scripts/phase-d-acceptance-schema-v2.json",
    "scripts/phase-d-s2-acceptance.mjs", "scripts/phase-d-s2-obligations.mjs", "scripts/build.mjs",
    "scripts/packed-diagnostic.mjs", "scripts/installed-package-boundary.mjs",
    "scripts/browser-packed-policy.mjs", "package.json", "package-lock.json", "README.md",
  ]),
})

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.stderr.write("Section-specific acceptance entry points are disabled; use scripts/phase-d-acceptance.mjs --section phase-d-s2\n")
  process.exitCode = 2
}
