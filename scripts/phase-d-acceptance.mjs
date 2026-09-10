#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import {
  chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs"
import { dirname, join, relative } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"
import {
  PHASE_D_REQUIRED_STAGES, phase_d_bundle_digest, phase_d_manifest_digest, phase_d_result_digest,
  phase_d_subject_manifest_digest,
} from "./phase-d-evidence-digests.mjs"

const RUNNER_FILE = fileURLToPath(import.meta.url)
const VERIFIER_ROOT = dirname(dirname(RUNNER_FILE))
const ROOT = process.env.PHASE_D_ACCEPT_EXECUTION_ROOT
  ? realpathSync(process.env.PHASE_D_ACCEPT_EXECUTION_ROOT) : VERIFIER_ROOT
export const ACCEPTANCE_PROTOCOL_VERSION = 2
export const REQUIRED_SIX_STAGES = PHASE_D_REQUIRED_STAGES
export const ACCEPTANCE_SCHEMA = Object.freeze(JSON.parse(
  readFileSync(join(ROOT, "scripts/phase-d-acceptance-schema-v2.json"), "utf8")))
const EVENT_KEYS = Object.freeze(Object.keys(ACCEPTANCE_SCHEMA.properties).sort())
if (ACCEPTANCE_SCHEMA.properties.protocol_version?.const !== ACCEPTANCE_PROTOCOL_VERSION)
  throw new Error("acceptance schema and runner protocol versions differ")
const PROFILE_KEYS = Object.freeze({
  "phase-d-s2": new Set(["phase-d-s2-probe-v1"]),
  "phase-d-s3": new Set(["phase-d-s3-full-v1"]),
})

export class AcceptanceHarnessFailure extends Error {
  constructor(code, message, detail = {}) {
    super(message); this.name = "AcceptanceHarnessFailure"; this.code = code; this.detail = detail
  }
}
const reject = (code, message, detail) => { throw new AcceptanceHarnessFailure(code, message, detail) }
const sha256 = (value) => createHash("sha256").update(value).digest("hex")
const temporary = (prefix, fn) => {
  const root = mkdtempSync(join(tmpdir(), prefix))
  try { return fn(root) } finally { rmSync(root, { recursive: true, force: true }) }
}
const temporary_async = async (prefix, fn) => {
  const root = mkdtempSync(join(tmpdir(), prefix))
  try { return await fn(root) } finally { rmSync(root, { recursive: true, force: true }) }
}
const command = (cwd, executable, argv, options = {}) => {
  const encoding = Object.hasOwn(options, "encoding") ? options.encoding : "utf8"
  const child = spawnSync(executable, argv, { cwd, encoding,
    env: { ...process.env, NO_COLOR: "1", ...options.env }, timeout: options.timeout ?? 180_000,
    maxBuffer: 50 * 1024 * 1024 })
  return { started: !child.error || child.error.code !== "ENOENT", timed_out: child.error?.code === "ETIMEDOUT",
    status: child.status, signal: child.signal, stdout: child.stdout || (encoding === null ? Buffer.alloc(0) : ""),
    stderr: child.stderr || (encoding === null ? Buffer.alloc(0) : ""), error: child.error?.message }
}
const must_command = (result, code, label) => {
  if (!result.started || result.timed_out || result.signal || result.status !== 0)
    reject(code, `${label} failed`, { status: result.status, signal: result.signal, error: result.error,
      stdout: String(result.stdout), stderr: String(result.stderr) })
  return result
}

const adapter_module = (section) => {
  if (section === "phase-d-s2") return "scripts/phase-d-s2-acceptance.mjs"
  if (section === "phase-d-s3") return "scripts/phase-d-s3-acceptance.mjs"
  reject("UNKNOWN_SECTION", `unknown acceptance section ${section}`)
}
const load_adapter = async (root, section) => {
  const module = await import(`${pathToFileURL(join(root, adapter_module(section))).href}?adapter=${randomUUID()}`)
  const adapter = section === "phase-d-s2" ? module.phase_d_s2_adapter : module.phase_d_s3_adapter
  if (!adapter || adapter.section !== section) reject("ADAPTER_MISSING", `missing closed adapter for ${section}`)
  adapter.validate(adapter.plans)
  return adapter
}
const plan_key = (plan) => `${plan.id}@${plan.layer}`
const expected_failure = (plan) => plan.expected_failure.failure_set[0]

export const validate_exact_coverage = (required, results) => {
  const expected = [...required].sort()
  const actual = results.map(({ id, layer }) => `${id}@${layer}`).sort()
  if (new Set(actual).size !== actual.length) reject("DUPLICATE_PLAN_RESULT", "result plan IDs are not unique", { actual })
  if (results.length !== expected.length || JSON.stringify(actual) !== JSON.stringify(expected))
    reject("PLAN_COVERAGE", "executed plan IDs differ from the manifest", { expected, actual })
  if (results.some(({ stages, status }) => status !== "pass" ||
      JSON.stringify(stages?.map(({ stage }) => stage)) !== JSON.stringify(REQUIRED_SIX_STAGES)))
    reject("STAGE_COVERAGE", "one or more plans lack the exact six successful stages")
  return true
}

const validate_profile = (section, plan) => {
  if (!PROFILE_KEYS[section]?.has(plan.protected_profile))
    reject("UNKNOWN_PROFILE", `${plan.id} selected unknown protected profile ${plan.protected_profile}`)
}

const subject_digest = (root, paths) => sha256(Buffer.concat(paths.slice().sort().flatMap((path) => {
  const bytes = readFileSync(join(root, path))
  return [Buffer.from(`${Buffer.byteLength(path)}:${path}:${bytes.length}:`), bytes]
})))

const runner_command = (root, section, plan, run_id, source_digest_value) => {
  validate_profile(section, plan)
  const argv = [RUNNER_FILE, "--internal-probe", "--section", section,
    "--plan", plan_key(plan)]
  const canonical_argv = ["scripts/phase-d-acceptance.mjs", "--internal-probe", "--section", section,
    "--plan", plan_key(plan)]
  const command_digest = sha256(Buffer.concat([
    readFileSync(RUNNER_FILE), Buffer.from(JSON.stringify({
      executable: "process.execPath", argv: canonical_argv, profile: plan.protected_profile,
    })),
  ]))
  return { executable: process.execPath, argv, command_digest, run_id, source_digest: source_digest_value }
}

const validate_event = (event, request, plan, section) => {
  if (!event || typeof event !== "object" || Array.isArray(event) ||
      JSON.stringify(Object.keys(event).sort()) !== JSON.stringify(EVENT_KEYS))
    reject("RESULT_SCHEMA", "protected result does not match protocol-v2 exact keys")
  if (event.protocol_version !== ACCEPTANCE_PROTOCOL_VERSION || event.run_id !== request.run_id ||
      event.section !== section || event.plan_id !== plan.id || event.layer !== plan.layer ||
      event.source_digest !== request.source_digest || event.command_digest !== request.command_digest)
    reject("RESULT_PROVENANCE", "protected result provenance differs from the issued request", event)
  if (!["pass", "fail", "error"].includes(event.status) ||
      !event.observed || typeof event.observed !== "object" || !event.expected || typeof event.expected !== "object")
    reject("RESULT_SCHEMA", "protected result discriminants are invalid")
  return event
}

const read_result = (path, request, plan, section) => {
  if (!existsSync(path)) reject("RESULT_MISSING", "protected command produced no dedicated result file")
  const lines = readFileSync(path, "utf8").split("\n").filter(Boolean)
  if (lines.length !== 1) reject("RESULT_SET", `protected command produced ${lines.length} events`)
  try { return validate_event(JSON.parse(lines[0]), request, plan, section) }
  catch (error) {
    if (error instanceof AcceptanceHarnessFailure) throw error
    reject("RESULT_PARSE", "protected command result is not JSON")
  }
}

const run_protected = (root, section, plan, phase, paths) => temporary("civetan-accept-result-", (holder) => {
  const result_file = join(holder, "result.jsonl")
  const source_digest_value = subject_digest(root, paths)
  const request = runner_command(root, section, plan, `${phase}-${randomUUID()}`, source_digest_value)
  const result = command(root, request.executable, request.argv, { env: {
    PHASE_D_ACCEPT_RESULT_FILE: result_file, PHASE_D_ACCEPT_RUN_ID: request.run_id,
    PHASE_D_ACCEPT_SOURCE_DIGEST: request.source_digest, PHASE_D_ACCEPT_COMMAND_DIGEST: request.command_digest,
  } })
  let event
  try { event = read_result(result_file, request, plan, section) }
  catch (error) { if (error.code !== "RESULT_MISSING") throw error }
  return { ...result, event, request, argv: [request.executable, ...request.argv], cwd: root,
    result_digest: event ? sha256(JSON.stringify(event)) : null }
})

export const assess_baseline = (plan, result) => {
  if (!result.started) reject("COMMAND_NOT_STARTED", "baseline command was not started")
  if (result.timed_out) reject("COMMAND_TIMEOUT", "baseline command timed out")
  if (result.signal) reject("COMMAND_SIGNAL", "baseline command ended by signal")
  if (result.status !== 0) reject("BASELINE_EXIT", `baseline exited ${result.status}`)
  if (!result.event) reject("RESULT_MISSING", "baseline returned no result event")
  const failure = expected_failure(plan)
  if (result.event.status !== "pass" || result.event.stage !== "protected-command" ||
      result.event.failure_code !== null || result.event.assertion_id !== failure.assertion_id)
    reject("BASELINE_EVENT", "baseline did not return the target assertion pass event")
}

export const assess_mutant = (plan, result) => {
  if (!result.started) reject("COMMAND_NOT_STARTED", "mutant command was not started")
  if (result.timed_out) reject("COMMAND_TIMEOUT", "mutant command timed out")
  if (result.signal) reject("COMMAND_SIGNAL", "mutant command ended by signal")
  if (result.status !== plan.expected_failure.process_exit)
    reject("MUTANT_EXIT", `mutant exited ${result.status}, expected ${plan.expected_failure.process_exit}`)
  if (!result.event) reject("RESULT_MISSING", "mutant returned no result event")
  if (result.event.status === "error" || result.event.stage === "harness") reject("HARNESS_EVENT", "mutant returned a harness error")
  const expected = expected_failure(plan)
  if (result.event.status !== "fail" || result.event.assertion_id !== expected.assertion_id ||
      result.event.failure_code !== expected.failure_code)
    reject("FAILURE_SET_MISMATCH", "mutant failure differs from the manifest", { event: result.event, expected })
}

const edit_specs = (recipe) => recipe.operation === "edit-set" ? recipe.edits
  : recipe.operation === "replace-once" ? [{ ...recipe, count: 1 }] : reject("MUTATION_OPERATION", `unknown operation ${recipe.operation}`)

export const apply_mutation = (root, recipe) => {
  const originals = new Map()
  const receipts = []
  for (const edit of edit_specs(recipe)) {
    const path = join(root, edit.target)
    const source = readFileSync(path, "utf8")
    if (!originals.has(path)) originals.set(path, { bytes: Buffer.from(source), mode: lstatSync(path).mode & 0o7777 })
    const count = source.split(edit.before).length - 1
    if (count !== edit.count) reject("MUTATION_COUNT", `${edit.target} matched ${count}, expected ${edit.count}`)
    const changed = source.split(edit.before).join(edit.after)
    const before_sha256 = sha256(source), after_sha256 = sha256(changed)
    if (before_sha256 === after_sha256) reject("MUTATION_NO_DELTA", `${edit.target} mutation produced no byte change`)
    writeFileSync(path, changed); chmodSync(path, originals.get(path).mode)
    receipts.push({ target: edit.target, replacements: count, mode: originals.get(path).mode, before_sha256, after_sha256 })
  }
  return { recipe_id: recipe.recipe_id, originals, receipts }
}

export const restore_mutation = (root, mutation) => {
  const restored = []
  for (const [path, original] of mutation.originals) {
    writeFileSync(path, original.bytes); chmodSync(path, original.mode)
    const digest = sha256(readFileSync(path))
    if (digest !== sha256(original.bytes)) reject("RESTORE_DIGEST", `${relative(root, path)} did not restore`)
    restored.push({ target: relative(root, path), sha256: digest, mode: lstatSync(path).mode & 0o7777 })
  }
  return restored
}

const validate_witness = (plan, witness, input_digest) => {
  if (!witness || typeof witness !== "object" || !Object.keys(witness).length)
    reject("WITNESS_EVIDENCE", `${plan.id} witness returned no boundary observation`)
  if (Object.hasOwn(witness, "forbidden_observation") || Object.values(witness).includes(plan.forbidden))
    reject("WITNESS_COPIED", `${plan.id} witness copied its expectation instead of observing bytes`)
  return { witness_id: plan.semantic_witness.witness_id, input_digest, observed: witness }
}

export const challenge_plan = async (adapter, plan, root, challenge_run_id) => {
  const stages = []
  const baseline_source = subject_digest(root, adapter.subject_paths)
  const baseline = run_protected(root, adapter.section, plan, `${challenge_run_id}:baseline`, adapter.subject_paths)
  assess_baseline(plan, baseline)
  stages.push({ stage: REQUIRED_SIX_STAGES[0], run_id: baseline.request.run_id, pid_boundary: baseline.started,
    exit: baseline.status, argv: baseline.argv, cwd: baseline.cwd, source_digest: baseline.request.source_digest,
    command_digest: baseline.request.command_digest, result_digest: baseline.result_digest })

  const mutation = apply_mutation(root, plan.mutation_recipe)
  stages.push({ stage: REQUIRED_SIX_STAGES[1], recipe_id: mutation.recipe_id, receipts: mutation.receipts })
  try {
    const mutant_source = subject_digest(root, adapter.subject_paths)
    if (mutant_source === baseline_source) reject("MUTATION_NO_DELTA", `${plan.id} did not change the subject digest`)
    const witness = validate_witness(plan, await adapter.semantic_witness(plan, root), mutant_source)
    stages.push({ stage: REQUIRED_SIX_STAGES[2], ...witness })

    const mutant = run_protected(root, adapter.section, plan, `${challenge_run_id}:mutant`, adapter.subject_paths)
    stages.push({ stage: REQUIRED_SIX_STAGES[3], run_id: mutant.request.run_id, started: mutant.started,
      exit: mutant.status, termination: mutant.signal ? "signal" : mutant.timed_out ? "timeout" : "normal-exit",
      argv: mutant.argv, cwd: mutant.cwd, source_digest: mutant.request.source_digest,
      command_digest: mutant.request.command_digest, result_digest: mutant.result_digest })
    assess_mutant(plan, mutant)
    stages.push({ stage: REQUIRED_SIX_STAGES[4], run_id: mutant.request.run_id,
      failure: { assertion_id: mutant.event.assertion_id, failure_code: mutant.event.failure_code } })
  } finally {
    const restored = restore_mutation(root, mutation)
    const restored_source = subject_digest(root, adapter.subject_paths)
    if (restored_source !== baseline_source) reject("RESTORE_SUBJECT_DIGEST", `${plan.id} subject set did not restore`)
    const control = run_protected(root, adapter.section, plan, `${challenge_run_id}:restore`, adapter.subject_paths)
    assess_baseline(plan, control)
    stages.push({ stage: REQUIRED_SIX_STAGES[5], run_id: control.request.run_id, exit: control.status,
      restored, source_digest: restored_source, command_digest: control.request.command_digest,
      result_digest: control.result_digest })
  }
  if (JSON.stringify(stages.map(({ stage }) => stage)) !== JSON.stringify(REQUIRED_SIX_STAGES))
    reject("STAGE_ORDER", `${plan.id} stages are missing or out of order`)
  return { id: plan.id, layer: plan.layer, aliases: plan.aliases || [], status: "pass", stages }
}

const git_text = (root, argv) => must_command(command(root, "git", argv, { encoding: "utf8" }),
  "GIT_COMMAND", `git ${argv[0]}`).stdout.trim()
const assert_clean_tree = (root) => {
  const status = git_text(root, ["status", "--porcelain=v1", "--untracked-files=all"])
  if (status) reject("DIRTY_TREE", "revision-bound checkout is not clean", { status: status.split("\n") })
}
export const git_subject_manifest = (root, revision, paths, { compare_worktree = true } = {}) => {
  const subjects = []
  for (const path of paths.slice().sort()) {
    const listed = command(root, "git", ["ls-tree", revision, "--", path], { encoding: "utf8" })
    if (listed.status !== 0 || !listed.stdout.trim())
      reject("UNTRACKED_SUBJECT", `${path} is not tracked at ${revision}`, { path, revision })
    const match = listed.stdout.trim().match(/^(\d+) blob ([0-9a-f]{40,64})\t(.+)$/)
    if (!match || !/^100[0-7]{3}$/.test(match[1]) || match[3] !== path)
      reject("SUBJECT_MODE", `${path} is not a regular tracked blob`, { path, revision })
    const blob = must_command(command(root, "git", ["show", `${revision}:${path}`], { encoding: null }),
      "GIT_BLOB", `read ${revision}:${path}`).stdout
    if (!Buffer.isBuffer(blob)) reject("GIT_BLOB_TYPE", `${path} was not read as binary bytes`)
    if (compare_worktree) {
      const work = readFileSync(join(root, path))
      if (!work.equals(blob)) reject("SUBJECT_DIRTY", `${path} working bytes differ from ${revision}`)
    }
    subjects.push({ path, mode: match[1], blob_oid: match[2], byte_length: blob.length, sha256: sha256(blob) })
  }
  return subjects
}
export const assert_target_subjects = (root, target, paths) => {
  const revision = git_text(root, ["rev-parse", `${target}^{commit}`])
  try { git_subject_manifest(root, revision, paths, { compare_worktree: false }) }
  catch (error) {
    if (error?.code === "UNTRACKED_SUBJECT" || error?.code === "SUBJECT_MODE")
      reject("TARGET_SUBJECT_MISSING",
        `target revision ${revision} does not contain required regular subject ${error.detail?.path || "unknown"}`,
        { target, revision, subject: error.detail?.path, cause: error.code })
    throw error
  }
  return revision
}
const revision_receipt = (root, target, paths) => {
  assert_clean_tree(root)
  const revision = git_text(root, ["rev-parse", `${target}^{commit}`])
  const head = git_text(root, ["rev-parse", "HEAD"])
  if (head !== revision) reject("REVISION_MISMATCH", `prepared HEAD ${head} differs from target ${revision}`)
  const tree_oid = git_text(root, ["rev-parse", `${revision}^{tree}`])
  const subjects = git_subject_manifest(root, revision, paths)
  return { revision, tree_oid, subjects, subject_manifest_digest: phase_d_subject_manifest_digest(subjects) }
}

const run_challenge_prepared = async ({ adapter, root, mode, target, output }) => {
  const started = performance.now()
  const challenge_run_id = `accept-v2-${randomUUID()}`
  const before = mode === "revision" ? revision_receipt(root, target, adapter.subject_paths)
    : { base_revision: process.env.PHASE_D_ACCEPT_BASE_REVISION || "unavailable", dirty: true,
      snapshot_digest: subject_digest(root, adapter.subject_paths) }
  const required = adapter.required_plan_ids.map((id) => id.includes("@") ? id : `${id}@challenge`).sort()
  const manifest_digest = phase_d_manifest_digest(adapter.plans)
  const results = []
  for (const plan of adapter.plans) {
    const at = performance.now()
    try {
      const result = await challenge_plan(adapter, plan, root, challenge_run_id)
      results.push(result)
      console.log(`[${plan.id}][${plan.layer}] RED ${expected_failure(plan).failure_code} six-stages ${Math.round(performance.now() - at)}ms`)
    } catch (error) {
      results.push({ id: plan.id, layer: plan.layer, status: "fail", stages: [], error: { code: error?.code, message: error?.message } })
      console.error(`[${plan.id}][${plan.layer}] HARNESS-FAIL ${error?.stack || error}`)
    }
  }
  validate_exact_coverage(required, results)
  const after = mode === "revision" ? revision_receipt(root, target, adapter.subject_paths)
    : { snapshot_digest: subject_digest(root, adapter.subject_paths) }
  if (mode === "revision" && JSON.stringify(before) !== JSON.stringify(after))
    reject("REVISION_DRIFT", "revision/tree/subject receipt changed during execution", { before, after })
  if (mode === "snapshot" && before.snapshot_digest !== after.snapshot_digest)
    reject("SNAPSHOT_DRIFT", "snapshot subjects changed during execution", { before, after })
  const command_digests = [...new Set(results.flatMap(({ stages }) => stages
    .map(({ command_digest }) => command_digest).filter(Boolean)))].sort()
  const result_digest = phase_d_result_digest(results)
  const evidence = { protocol_version: ACCEPTANCE_PROTOCOL_VERSION, schema: "phase-d-acceptance-v2",
    section: adapter.section, challenge_run_id, status: mode === "revision" ? "author-verified" : "provisional",
    evidence_mode: mode, generated_at: new Date().toISOString(), trust_base: ["common runner", "Git", "Node.js",
      "fixed CLI/reporter", "section adapters", "OS/process/filesystem"], before, after, manifest_digest,
    environment: { node: process.version, platform: process.platform, arch: process.arch },
    required_plan_ids: required, executed_plan_ids: results.map(plan_key).sort(), command_digests, result_digest,
    results, elapsed_ms: Math.round(performance.now() - started) }
  evidence.bundle_digest = phase_d_bundle_digest(evidence)
  mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, `${JSON.stringify(evidence, null, 2)}\n`)
  console.log(`phase-d-acceptance section=${adapter.section} protocol=2 plans=${results.length} failed=0 mode=${mode} elapsed_ms=${evidence.elapsed_ms} evidence=${output}`)
  return evidence
}

const copy_snapshot = (source, holder) => {
  const root = join(holder, "repository")
  cpSync(source, root, { recursive: true, filter: (path) => {
    const top = relative(source, path).split("/")[0]
    return ![".git", ".build", "artifacts", "coverage", "dev-docs", "node_modules", "packages"].includes(top)
  } })
  symlinkSync(join(source, "node_modules"), join(root, "node_modules"), "dir")
  return root
}

export const prepare_checkout = (source, target, holder) => {
  const root = join(holder, "repository")
  must_command(command(holder, "git", ["clone", "--shared", "--no-checkout", source, root], { timeout: 120_000 }),
    "REVISION_CLONE", "clone target revision")
  must_command(command(root, "git", ["checkout", "--detach", target]), "REVISION_CHECKOUT", "checkout target revision")
  assert_clean_tree(root)
  return root
}

const prepare_revision = async (source, target, holder, section) => {
  const root = prepare_checkout(source, target, holder)
  must_command(command(root, "npm", ["ci", "--ignore-scripts"], { timeout: 600_000 }), "DEPENDENCY_INSTALL", "install locked dependencies")
  const adapter = await load_adapter(root, section)
  assert_target_subjects(root, target, adapter.subject_paths)
  must_command(command(root, process.execPath, ["scripts/build.mjs"], { timeout: 600_000 }), "REVISION_BUILD", "build target revision")
  assert_clean_tree(root)
  return root
}

export const run_prepared_child = (root, argv, output, extra_env = {}) => must_command(command(root, process.execPath,
  [join(root, "scripts/phase-d-acceptance.mjs"), ...argv], { env: {
    ...(output ? { PHASE_D_ACCEPT_EVIDENCE_OUTPUT: output } : {}),
    PHASE_D_ACCEPT_BASE_REVISION: git_text(VERIFIER_ROOT, ["rev-parse", "HEAD"]),
    PHASE_D_ACCEPT_EXECUTION_ROOT: root,
    ...extra_env,
  }, timeout: 1_800_000 }),
"PREPARED_RUN", "prepared common acceptance run")

export const run_common_acceptance = async ({ section, layer, challenge = false, snapshot = false,
  target = "HEAD", root = ROOT } = {}) => {
  if (!challenge) {
    const adapter = await load_adapter(root, section)
    const result = adapter.run_layer ? await adapter.run_layer(layer, root) : undefined
    console.log(`phase-d-acceptance section=${section} layer=${layer} protocol=2 PASS ${JSON.stringify(result)}`)
    return result
  }
  const output = join(ROOT, `.build/${section}-challenge-v2.json`)
  return temporary_async("civetan-accept-prepared-", async (holder) => {
    const revision = snapshot ? "HEAD" : git_text(root, ["rev-parse", `${target}^{commit}`])
    const prepared = snapshot ? copy_snapshot(root, holder) : await prepare_revision(root, revision, holder, section)
    const mode = snapshot ? "snapshot" : "revision"
    const child = run_prepared_child(prepared, ["--section", section, "--challenge", "--prepared", mode,
      "--target", revision], output)
    process.stdout.write(child.stdout); process.stderr.write(child.stderr)
    return JSON.parse(readFileSync(output, "utf8"))
  })
}

export const run_common_target_check = async ({ section, target = "HEAD", root = ROOT } = {}) => {
  const revision = git_text(root, ["rev-parse", `${target}^{commit}`])
  return temporary_async("civetan-accept-target-check-", async (holder) => {
    const prepared = prepare_checkout(root, revision, holder)
    const adapter = await load_adapter(prepared, section)
    assert_target_subjects(prepared, revision, adapter.subject_paths)
    const receipt = revision_receipt(prepared, revision, adapter.subject_paths)
    console.log(`phase-d-acceptance target-check section=${section} revision=${receipt.revision} subjects=${receipt.subjects.length} failed=0`)
    return revision
  })
}

const expect_rejection = async (id, fn, code) => {
  try { await fn(); throw new Error(`${id} was not rejected`) }
  catch (error) {
    if (error.message === `${id} was not rejected`) throw error
    if (code && error.code !== code) throw new Error(`${id} rejected by ${error.code}, expected ${code}`)
    return { id, rejected_by: error.code || error.message }
  }
}

export const run_common_negative_controls = async () => {
  const adapter = await load_adapter(ROOT, "phase-d-s3")
  const plan = adapter.plans[0], failure = expected_failure(plan)
  const event = { protocol_version: 2, run_id: "n", section: adapter.section, plan_id: plan.id, layer: plan.layer,
    assertion_id: failure.assertion_id, status: "fail", failure_code: failure.failure_code,
    stage: "protected-command", observed: {}, expected: {}, source_digest: "0".repeat(64), command_digest: "1".repeat(64) }
  const base = { started: true, timed_out: false, status: 1, signal: null, event }
  const good_stages = REQUIRED_SIX_STAGES.map((stage) => ({ stage }))
  const result = { id: plan.id, layer: plan.layer, status: "pass", stages: good_stages }
  const required = adapter.required_plan_ids.map((id) => `${id}@challenge`)
  const controls = []
  controls.push(await expect_rejection("ACCEPT-N01-PLAN-SKIPPED", () => validate_exact_coverage(required, [result]), "PLAN_COVERAGE"))
  controls.push(await expect_rejection("ACCEPT-N02-DUPLICATE-ID", () => validate_exact_coverage(
    [plan_key(plan), plan_key(plan)], [result, result]), "DUPLICATE_PLAN_RESULT"))
  controls.push(await expect_rejection("ACCEPT-N03-STAGE-OMITTED", () => validate_exact_coverage(
    [plan_key(plan)], [{ ...result, stages: good_stages.slice(0, 5) }]), "STAGE_COVERAGE"))
  controls.push(await expect_rejection("ACCEPT-N04-MUTATION-NOOP", () => temporary("accept-noop-", (root) => {
    writeFileSync(join(root, "target"), "same"); apply_mutation(root,
      { recipe_id: "noop", operation: "replace-once", target: "target", before: "same", after: "same" })
  }), "MUTATION_NO_DELTA"))
  controls.push(await expect_rejection("ACCEPT-N05-WITNESS-COPIED", () =>
    validate_witness(plan, { forbidden_observation: plan.forbidden }, "0".repeat(64)), "WITNESS_COPIED"))
  controls.push(await expect_rejection("ACCEPT-N06-COMMAND-NOT-LAUNCHED", () =>
    assess_mutant(plan, { ...base, started: false }), "COMMAND_NOT_STARTED"))
  controls.push(await expect_rejection("ACCEPT-N07-RESULT-MISSING", () =>
    assess_mutant(plan, { ...base, event: undefined }), "RESULT_MISSING"))
  controls.push(await expect_rejection("ACCEPT-N08-WRONG-FAILURE", () =>
    assess_mutant(plan, { ...base, event: { ...event, failure_code: "OTHER" } }), "FAILURE_SET_MISMATCH"))
  controls.push(await expect_rejection("ACCEPT-N09-SIGNAL", () =>
    assess_mutant(plan, { ...base, status: null, signal: "SIGTERM" }), "COMMAND_SIGNAL"))
  controls.push(await expect_rejection("ACCEPT-N10-TIMEOUT", () =>
    assess_mutant(plan, { ...base, status: null, timed_out: true }), "COMMAND_TIMEOUT"))
  controls.push(await expect_rejection("ACCEPT-N11-RESTORE-OMITTED", () => validate_exact_coverage(
    [plan_key(plan)], [{ ...result, stages: good_stages.slice(0, 5) }]), "STAGE_COVERAGE"))
  controls.push(await expect_rejection("ACCEPT-N12-DIRTY-TREE", () => temporary("accept-dirty-", (holder) => {
    const clone = join(holder, "repository")
    must_command(command(holder, "git", ["clone", "--shared", "--no-checkout", ROOT, clone]), "CLONE", "clone")
    must_command(command(clone, "git", ["checkout", "--detach", "HEAD"]), "CHECKOUT", "checkout")
    writeFileSync(join(clone, "package.json"), `${readFileSync(join(clone, "package.json"), "utf8")}\n`)
    assert_clean_tree(clone)
  }), "DIRTY_TREE"))
  controls.push(await expect_rejection("ACCEPT-N13-COMMAND-OVERRIDE", () =>
    validate_profile(adapter.section, { ...plan, protected_profile: "/tmp/fake-runner.mjs" }), "UNKNOWN_PROFILE"))
  return controls
}

const option = (name) => { const at = process.argv.indexOf(name); return at < 0 ? undefined : process.argv[at + 1] }
const internal_probe = async (section, key) => {
  const adapter = await load_adapter(ROOT, section)
  const plan = adapter.plans.find((candidate) => plan_key(candidate) === key)
  if (!plan) reject("PLAN_SELECTION", `internal probe needs one plan ${key}`)
  validate_profile(section, plan)
  const result_file = process.env.PHASE_D_ACCEPT_RESULT_FILE
  const run_id = process.env.PHASE_D_ACCEPT_RUN_ID
  const source_digest_value = process.env.PHASE_D_ACCEPT_SOURCE_DIGEST
  const command_digest = process.env.PHASE_D_ACCEPT_COMMAND_DIGEST
  if (![result_file, run_id, source_digest_value, command_digest].every(Boolean))
    reject("RESULT_DESTINATION_MISSING", "internal probe requires the issued result channel and digests")
  const failure = expected_failure(plan)
  let event, exit = 0
  try {
    const observed = await adapter.execute_protected(plan, ROOT)
    event = { protocol_version: 2, run_id, section, plan_id: plan.id, layer: plan.layer,
      assertion_id: failure.assertion_id, status: "pass", failure_code: null, stage: "protected-command",
      observed: observed || {}, expected: {}, source_digest: source_digest_value, command_digest }
  } catch (error) {
    const failure_code = error?.code || error?.failure_code
    const harness = !failure_code
    event = { protocol_version: 2, run_id, section, plan_id: plan.id, layer: plan.layer,
      assertion_id: harness ? "harness" : failure.assertion_id, status: harness ? "error" : "fail",
      failure_code: failure_code || "HARNESS_ERROR", stage: harness ? "harness" : "protected-command",
      observed: { message: error?.message, detail: error?.detail || error?.observed || {} },
      expected: error?.expected || {},
      source_digest: source_digest_value, command_digest }
    exit = harness ? 2 : 1
  }
  writeFileSync(result_file, `${JSON.stringify(event)}\n`, { flag: "wx" })
  process.exitCode = exit
}

const main = async () => {
  const section = option("--section")
  if (process.argv.includes("--internal-probe")) await internal_probe(section, option("--plan"))
  else if (process.argv.includes("--negative-controls")) {
    const controls = await run_common_negative_controls()
    for (const control of controls) console.log(`[${control.id}] REJECTED ${control.rejected_by}`)
    console.log(`phase-d-acceptance negative-controls=${controls.length} failed=0`)
  } else if (process.argv.includes("--check-target")) {
    if (process.argv.includes("--prepared")) {
      const adapter = await load_adapter(ROOT, section)
      const target = option("--target") || "HEAD"
      assert_target_subjects(ROOT, target, adapter.subject_paths)
      const receipt = revision_receipt(ROOT, target, adapter.subject_paths)
      console.log(`phase-d-acceptance target-check section=${section} revision=${receipt.revision} subjects=${receipt.subjects.length} failed=0`)
    } else await run_common_target_check({ section, target: option("--target") || "HEAD" })
  } else if (process.argv.includes("--prepared")) {
    const adapter = await load_adapter(ROOT, section)
    if (option("--prepared") === "revision")
      assert_target_subjects(ROOT, option("--target") || "HEAD", adapter.subject_paths)
    const output = process.env.PHASE_D_ACCEPT_EVIDENCE_OUTPUT || join(ROOT, `.build/${section}-challenge-v2.json`)
    await run_challenge_prepared({ adapter, root: ROOT, mode: option("--prepared"), target: option("--target") || "HEAD", output })
  } else await run_common_acceptance({ section, layer: option("--layer") || "normal",
    challenge: process.argv.includes("--challenge"), snapshot: process.argv.includes("--snapshot"), target: option("--target") || "HEAD" })
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(RUNNER_FILE)) {
  try { await main() }
  catch (error) {
    if (!(error instanceof AcceptanceHarnessFailure)) throw error
    process.stderr.write(`[${error.code}] ${error.message}\n`)
    if (error.detail && Object.keys(error.detail).length)
      process.stderr.write(`${JSON.stringify(error.detail, null, 2)}\n`)
    process.exitCode = 2
  }
}
