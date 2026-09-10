import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { basename, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import {
  PHASE_D_REQUIRED_STAGES, phase_d_bundle_digest, phase_d_manifest_digest,
  phase_d_result_digest, phase_d_subject_manifest_digest,
} from "./phase-d-evidence-digests.mjs"

const DEFAULT_REPOSITORY_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const RUNNER_PATH = "scripts/phase-d-acceptance.mjs"
const COMMAND_STAGE_INDEXES = Object.freeze([0, 3, 5])
const ARGV_STAGE_INDEXES = Object.freeze([0, 3])
const VERIFIED_SCOPE = Object.freeze([
  "target revision, tree, and subject bytes match the Git object database",
  "command digests match the target-revision runner bytes and canonical argv/profile",
  "baseline, mutated, and restored source digests match bytes derived from the target revision and mutation recipe",
])
const UNVERIFIED_SCOPE = Object.freeze([
  "execution-occurrence: whether the declared commands actually ran is not measured by this local verifier; exact-SHA CI with retained artifacts is required",
  "runtime-observation-authenticity: run IDs, timestamps, elapsed time, cwd, exit/pid observations, and per-stage result digests remain self-reported",
])

const freeze = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

const provisional = ({ evidence_path, section, target_revision, resolved_revision = null,
  resolved_tree_oid = null, reasons, evidence_mode = null, evidence_revision = null,
  failed = null }) => freeze({
  status: "provisional",
  acceptance: "blocked-until-revision-bound-evidence",
  status_ceiling: "author-verified",
  section,
  target_revision,
  resolved_revision,
  resolved_tree_oid,
  evidence_path,
  evidence_mode,
  evidence_revision,
  failed,
  reasons,
  verified_scope: [],
  unverified_scope: UNVERIFIED_SCOPE,
})

const git = (root, argv, encoding = "utf8") => {
  const child = spawnSync("git", argv, { cwd: root, encoding, maxBuffer: 50 * 1024 * 1024 })
  if (child.error || child.status !== 0 || child.signal) return null
  return child.stdout
}

const git_text = (root, argv) => git(root, argv)?.trim() || null
const sha256 = (value) => createHash("sha256").update(value).digest("hex")
const exact_set = (actual, expected) => Array.isArray(actual) &&
  actual.every((entry) => typeof entry === "string") &&
  new Set(actual).size === actual.length && actual.length === expected.length &&
  JSON.stringify(actual.slice().sort()) === JSON.stringify(expected.slice().sort())
const result_key = ({ id, layer } = {}) => `${id}@${layer}`

const git_blob = (root, revision, path) => {
  const listed = git(root, ["ls-tree", "-z", "--full-tree", revision, "--", path])
  const match = listed?.match(/^(\d+) blob ([0-9a-f]{40,64})\t([^\0]+)\0$/)
  if (!match || match[3] !== path) return null
  const bytes = git(root, ["cat-file", "blob", match[2]], null)
  return Buffer.isBuffer(bytes) ? { mode: match[1], oid: match[2], bytes } : null
}

const source_digest = (paths, blobs) => sha256(Buffer.concat(paths.slice().sort().flatMap((path) => {
  const bytes = blobs.get(path)
  return [Buffer.from(`${Buffer.byteLength(path)}:${path}:${bytes.length}:`), bytes]
})))

const edit_specs = (recipe) => recipe?.operation === "edit-set" ? recipe.edits
  : recipe?.operation === "replace-once" ? [{ ...recipe, count: 1 }] : null

const mutated_source_digest = (paths, base_blobs, recipe) => {
  const edits = edit_specs(recipe)
  if (!Array.isArray(edits)) return null
  const blobs = new Map([...base_blobs].map(([path, bytes]) => [path, Buffer.from(bytes)]))
  for (const edit of edits) {
    if (!edit || typeof edit.target !== "string" || typeof edit.before !== "string" ||
        typeof edit.after !== "string" || !Number.isInteger(edit.count) || !blobs.has(edit.target)) return null
    const source = blobs.get(edit.target).toString("utf8")
    if (source.split(edit.before).length - 1 !== edit.count) return null
    blobs.set(edit.target, Buffer.from(source.split(edit.before).join(edit.after)))
  }
  return source_digest(paths, blobs)
}

const canonical_command = (runner_bytes, section, plan) => {
  const key = result_key(plan)
  const argv = [RUNNER_PATH, "--internal-probe", "--section", section, "--plan", key]
  const digest = sha256(Buffer.concat([runner_bytes, Buffer.from(JSON.stringify({
    executable: "process.execPath", argv, profile: plan.protected_profile,
  }))]))
  return { argv, digest }
}

const argv_matches = (actual, canonical) => Array.isArray(actual) && actual.length === canonical.length + 1 &&
  typeof actual[0] === "string" && /^node(?:\.exe)?$/i.test(basename(actual[0])) &&
  typeof actual[1] === "string" && actual[1].replaceAll("\\", "/").endsWith(`/${canonical[0]}`) &&
  JSON.stringify(actual.slice(2)) === JSON.stringify(canonical.slice(1))

const verify_provenance = ({ evidence, results, section, revision, repository_root,
  expected_manifest, expected_subject_paths, reasons }) => {
  const plans = new Map(expected_manifest.map((plan) => [result_key(plan), plan]))
  if (plans.size !== expected_manifest.length || [...plans.values()].some((plan) =>
    !plan || typeof plan.protected_profile !== "string" || !plan.mutation_recipe)) {
    reasons.add("verifier-contract-invalid")
    return
  }
  const runner = git_blob(repository_root, revision, RUNNER_PATH)
  const subject_blobs = new Map()
  for (const path of expected_subject_paths) {
    const blob = git_blob(repository_root, revision, path)
    if (blob) subject_blobs.set(path, blob.bytes)
  }
  if (!runner) reasons.add("command-source-unavailable")
  if (subject_blobs.size !== expected_subject_paths.length) reasons.add("source-digest-unverifiable")
  if (!runner || subject_blobs.size !== expected_subject_paths.length) return

  const baseline_digest = source_digest(expected_subject_paths, subject_blobs)
  const expected_command_digests = []
  for (const result of results) {
    const plan = plans.get(result_key(result))
    if (!plan || !Array.isArray(result.stages)) continue
    const expected_command = canonical_command(runner.bytes, section, plan)
    expected_command_digests.push(expected_command.digest)
    for (const index of COMMAND_STAGE_INDEXES) {
      const stage = result.stages[index]
      if (stage?.command_digest !== expected_command.digest) reasons.add("command-digest-mismatch")
    }
    for (const index of ARGV_STAGE_INDEXES)
      if (!argv_matches(result.stages[index]?.argv, expected_command.argv)) reasons.add("command-argv-mismatch")

    const mutant_digest = mutated_source_digest(expected_subject_paths, subject_blobs, plan.mutation_recipe)
    if (!mutant_digest) {
      reasons.add("source-digest-unverifiable")
      continue
    }
    if (result.stages[0]?.source_digest !== baseline_digest ||
        result.stages[2]?.input_digest !== mutant_digest ||
        result.stages[3]?.source_digest !== mutant_digest ||
        result.stages[5]?.source_digest !== baseline_digest)
      reasons.add("source-digest-mismatch")
  }
  if (!exact_set(evidence.command_digests, [...new Set(expected_command_digests)]))
    reasons.add("command-digest-mismatch")
}

const verify_subjects = ({ receipt, label, revision, repository_root, expected_subject_paths, reasons }) => {
  const subjects = receipt?.subjects
  const paths = Array.isArray(subjects) ? subjects.map(({ path } = {}) => path) : []
  if (!Array.isArray(subjects) || !exact_set(paths, expected_subject_paths)) {
    reasons.add("subject-evidence-invalid")
    reasons.add(`${label}-subject-set-mismatch`)
  }
  if (!Array.isArray(subjects) || receipt?.subject_manifest_digest !== phase_d_subject_manifest_digest(subjects))
    reasons.add("subject-manifest-digest-mismatch")
  if (!Array.isArray(subjects)) return

  for (const subject of subjects) {
    if (!subject || typeof subject.path !== "string") {
      reasons.add(`${label}-subject-mismatch`)
      continue
    }
    const listed = git(repository_root, ["ls-tree", "-z", "--full-tree", revision, "--", subject.path])
    const match = listed?.match(/^(\d+) blob ([0-9a-f]{40,64})\t([^\0]+)\0$/)
    if (!match || match[3] !== subject.path) {
      reasons.add(`${label}-subject-mismatch`)
      continue
    }
    const blob = git(repository_root, ["cat-file", "blob", match[2]], null)
    if (!Buffer.isBuffer(blob) || subject.mode !== match[1] || subject.blob_oid !== match[2] ||
        subject.byte_length !== blob.length || subject.sha256 !== sha256(blob))
      reasons.add(`${label}-subject-mismatch`)
  }
}

export const assess_phase_d_revision_evidence = ({
  evidence_path, section, target_revision, expected_plan_ids, expected_manifest,
  expected_subject_paths, repository_root = DEFAULT_REPOSITORY_ROOT,
}) => {
  const resolved_revision = typeof target_revision === "string" ? git_text(repository_root,
    ["rev-parse", "--verify", "--end-of-options", `${target_revision}^{commit}`]) : null
  const resolved_tree_oid = resolved_revision ? git_text(repository_root,
    ["rev-parse", "--verify", `${resolved_revision}^{tree}`]) : null
  let evidence
  try {
    evidence = JSON.parse(readFileSync(evidence_path, "utf8"))
  } catch (error) {
    return provisional({ evidence_path, section, target_revision, resolved_revision, resolved_tree_oid,
      reasons: [
        ...(!resolved_revision || !resolved_tree_oid ? ["target-revision-not-found"] : []),
        error?.code === "ENOENT" ? "evidence-missing" : "evidence-unreadable",
      ] })
  }
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence))
    return provisional({ evidence_path, section, target_revision, resolved_revision, resolved_tree_oid,
      reasons: [...(!resolved_revision || !resolved_tree_oid ? ["target-revision-not-found"] : []),
        "evidence-invalid"] })

  const reasons = new Set()
  const results = Array.isArray(evidence.results) ? evidence.results : []
  const result_failures = results.filter(({ status } = {}) => status !== "pass").length
  const declared_failures = Number.isInteger(evidence.failed) && evidence.failed >= 0 ? evidence.failed : 0
  const failed = Math.max(result_failures, declared_failures)
  const evidence_revision = evidence.before?.revision ?? null

  if (!resolved_revision || !resolved_tree_oid) reasons.add("target-revision-not-found")

  if (evidence.protocol_version !== 2 || evidence.schema !== "phase-d-acceptance-v2")
    reasons.add("protocol-mismatch")
  if (evidence.section !== section) reasons.add("section-mismatch")
  if (evidence.evidence_mode !== "revision") reasons.add("evidence-mode-not-revision")
  if (failed !== 0) reasons.add("failed-results")
  if (!resolved_revision || evidence_revision !== resolved_revision || evidence.after?.revision !== resolved_revision)
    reasons.add("revision-mismatch")
  if (!resolved_tree_oid || evidence.before?.tree_oid !== resolved_tree_oid ||
      evidence.after?.tree_oid !== resolved_tree_oid)
    reasons.add("tree-oid-mismatch")

  const verifier_contract_valid = Array.isArray(expected_plan_ids) && Array.isArray(expected_manifest) &&
    Array.isArray(expected_subject_paths) && exact_set(expected_plan_ids, expected_plan_ids) &&
    exact_set(expected_subject_paths, expected_subject_paths)
  if (!verifier_contract_valid) reasons.add("verifier-contract-invalid")

  if (resolved_revision && verifier_contract_valid) {
    verify_subjects({ receipt: evidence.before, label: "before", revision: resolved_revision,
      repository_root, expected_subject_paths, reasons })
    verify_subjects({ receipt: evidence.after, label: "after", revision: resolved_revision,
      repository_root, expected_subject_paths, reasons })
    verify_provenance({ evidence, results, section, revision: resolved_revision, repository_root,
      expected_manifest, expected_subject_paths, reasons })
  } else if (!Array.isArray(evidence.before?.subjects) || !Array.isArray(evidence.after?.subjects)) {
    reasons.add("subject-evidence-invalid")
  }

  if (!verifier_contract_valid || !exact_set(evidence.required_plan_ids, expected_plan_ids))
    reasons.add("required-plan-ids-mismatch")
  if (!Array.isArray(evidence.required_plan_ids) ||
      !exact_set(evidence.executed_plan_ids, evidence.required_plan_ids))
    reasons.add("executed-plan-ids-mismatch")
  if (!Array.isArray(evidence.required_plan_ids) ||
      !exact_set(results.map(result_key), evidence.required_plan_ids))
    reasons.add("result-plan-ids-mismatch")
  if (!Array.isArray(evidence.results) || results.some(({ stages } = {}) =>
    !Array.isArray(stages) || JSON.stringify(stages.map(({ stage } = {}) => stage)) !==
      JSON.stringify(PHASE_D_REQUIRED_STAGES)))
    reasons.add("stage-sequence-mismatch")

  if (!verifier_contract_valid || evidence.manifest_digest !== phase_d_manifest_digest(expected_manifest))
    reasons.add("manifest-digest-mismatch")
  if (evidence.result_digest !== phase_d_result_digest(results)) reasons.add("result-digest-mismatch")
  if (evidence.bundle_digest !== phase_d_bundle_digest(evidence)) reasons.add("bundle-digest-mismatch")

  const reason_list = [...reasons]
  if (reason_list.length) return provisional({
    evidence_path, section, target_revision, resolved_revision, resolved_tree_oid,
    reasons: reason_list, evidence_mode: evidence.evidence_mode ?? null, evidence_revision, failed,
  })
  return freeze({
    status: "author-verified",
    acceptance: "revision-bound-evidence-satisfied",
    status_ceiling: "author-verified",
    section,
    target_revision,
    resolved_revision,
    resolved_tree_oid,
    evidence_path,
    evidence_mode: evidence.evidence_mode,
    evidence_revision,
    failed,
    reasons: [],
    verified_scope: VERIFIED_SCOPE,
    unverified_scope: UNVERIFIED_SCOPE,
  })
}

// A bundle describing `revision` exactly as this verifier expects to find it, built from the
// repository and nothing else. The Section 3 counterexamples start from one of these, so they need
// no file outside the clone: `.build/` holds build products and a reader who clones does not have
// it. Reading a bundle from there made the suite pass on the machine that had run the challenge
// and fail everywhere else.
//
// What a bundle from here settles: that the repository was read correctly, so a bundle that
// deviates from it is refused and the reason is named. What it does not settle: that any command
// ran. Deriving a command digest from the runner's bytes is arithmetic on a file, not a witness to
// an execution. That an actual challenge run produces an acceptable bundle is measured by
// `test:phase-d-s2-challenge` and `test:phase-d-s3-challenge`, and is not claimed here.
export const phase_d_reference_evidence = ({ section, revision, expected_manifest,
  expected_subject_paths, repository_root = DEFAULT_REPOSITORY_ROOT }) => {
  const resolved = git_text(repository_root,
    ["rev-parse", "--verify", "--end-of-options", `${revision}^{commit}`])
  const tree_oid = resolved &&
    git_text(repository_root, ["rev-parse", "--verify", `${resolved}^{tree}`])
  const runner = resolved && git_blob(repository_root, resolved, RUNNER_PATH)
  if (!resolved || !tree_oid || !runner) return null

  const blobs = new Map()
  const subjects = []
  for (const path of [...expected_subject_paths].sort()) {
    const blob = git_blob(repository_root, resolved, path)
    if (!blob) return null
    blobs.set(path, blob.bytes)
    subjects.push({ path, mode: blob.mode, blob_oid: blob.oid,
      byte_length: blob.bytes.length, sha256: sha256(blob.bytes) })
  }
  const receipt = () => ({ revision: resolved, tree_oid, subjects,
    subject_manifest_digest: phase_d_subject_manifest_digest(subjects) })

  const baseline = source_digest(expected_subject_paths, blobs)
  const command_digests = []
  const results = expected_manifest.map((plan) => {
    const command = canonical_command(runner.bytes, section, plan)
    const mutant = mutated_source_digest(expected_subject_paths, blobs, plan.mutation_recipe)
    command_digests.push(command.digest)
    const argv = [process.execPath, `${repository_root}/${command.argv[0]}`,
      ...command.argv.slice(1)]
    const stages = PHASE_D_REQUIRED_STAGES.map((stage) => ({ stage }))
    for (const index of COMMAND_STAGE_INDEXES) stages[index].command_digest = command.digest
    for (const index of ARGV_STAGE_INDEXES) stages[index].argv = argv
    stages[0].source_digest = baseline
    stages[2].input_digest = mutant
    stages[3].source_digest = mutant
    stages[5].source_digest = baseline
    return { id: plan.id, layer: plan.layer, status: "pass", stages }
  })

  const plan_ids = results.map(result_key).sort()
  const evidence = {
    protocol_version: 2,
    schema: "phase-d-acceptance-v2",
    section,
    evidence_mode: "revision",
    before: receipt(),
    after: receipt(),
    manifest_digest: phase_d_manifest_digest(expected_manifest),
    required_plan_ids: plan_ids,
    executed_plan_ids: plan_ids,
    command_digests: [...new Set(command_digests)],
    result_digest: phase_d_result_digest(results),
    results,
  }
  evidence.bundle_digest = phase_d_bundle_digest(evidence)
  return evidence
}
