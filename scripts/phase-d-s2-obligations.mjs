import { fileURLToPath } from "node:url"
import { assess_phase_d_revision_evidence } from "./phase-d-evidence-status.mjs"

const freeze = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const held of Object.values(value)) freeze(held)
    Object.freeze(value)
  }
  return value
}

export const PHASE_D_S2_UNVERIFIED_SCOPE = freeze([
  "execution-occurrence: whether the declared commands actually ran is not measured by this local verifier; exact-SHA CI with retained artifacts is required",
  "runtime-observation-authenticity: run IDs, timestamps, elapsed time, cwd, exit/pid observations, and per-stage result digests remain self-reported",
  "counterexample catalog coverage and unknown failure modes",
  "correctness of the declared trust base",
  "evidence invalidation after revision or command-digest changes",
  "independent falsification evidence for this working tree",
  "S2-R6-RECEIPT-AUTHORITY: plain observation receipts can be fabricated",
  "platform matrix, performance, cryptographic hash collisions, and bind-mount provenance",
])

const mutations = freeze({
  "S2-M1-DELIMITER-FRAMING": {
    recipe_id: "S2-M1-DELIMITER-FRAMING",
    target: "scripts/build.mjs",
    operation: "replace-once",
    before: `const framed = (hash, bytes) => {
  const value = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  const length = Buffer.alloc(8)
  length.writeBigUInt64BE(BigInt(value.length))
  hash.update(length)
  hash.update(value)
}`,
    after: `const framed = (hash, bytes) => {
  const value = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  hash.update(value)
  hash.update(Buffer.from([0]))
}`,
  },
  "S2-M2-DIST-SELF-COMPARISON": {
    recipe_id: "S2-M2-DIST-SELF-COMPARISON",
    target: "scripts/build.mjs",
    operation: "replace-once",
    before: "const drift = build_tree_drift(work, DIST)",
    after: "const drift = build_tree_drift(DIST, DIST)",
  },
  "S2-M3-CONSTANT-DIAGNOSTIC": {
    recipe_id: "S2-M3-CONSTANT-DIAGNOSTIC",
    target: "scripts/packed-diagnostic.mjs",
    operation: "replace-once",
    before: `export const packed_diagnostic_matches = (want, actual) =>
  actual.length === 1 &&`,
    after: `export const packed_diagnostic_matches = (_want, _actual) =>
  true ||`,
  },
  "S2-M4-BOUNDARY-ALWAYS-OK": {
    recipe_id: "S2-M4-BOUNDARY-ALWAYS-OK",
    target: "scripts/installed-package-boundary.mjs",
    operation: "replace-once",
    before: "export const installed_package_boundary = ({ consumer, installed, resolved, expected_package }) => {\n  try {",
    after: `export const installed_package_boundary = ({ consumer, installed, resolved, expected_package }) => {
  return { ok: true, observation: {
    physical_consumer: realpathSync(consumer), physical_installed: realpathSync(installed),
    resolved, installed_entries: 1, expected_entries: 1,
  } }
  try {`,
  },
  "S2-M5-EXTRA-EXPORT-CONDITION": {
    recipe_id: "S2-M5-EXTRA-EXPORT-CONDITION",
    target: "package.json",
    operation: "replace-once",
    before: `"./browser": {
      "types": "./dist/browser-public.d.ts",
      "default": "./dist/browser-public.js"
    }`,
    after: `"./browser": {
      "types": "./dist/browser-public.d.ts",
      "development": "./dist/public.js",
      "default": "./dist/browser-public.js"
    }`,
  },
  "S2-M6-BYTES-ONLY-DRIFT": {
    recipe_id: "S2-M6-BYTES-ONLY-DRIFT",
    target: "scripts/build.mjs",
    operation: "replace-once",
    before: `  const metadata = fresh_entries.filter((entry, index) =>
    entry.kind !== shipped_entries[index].kind || entry.mode !== shipped_entries[index].mode)
    .map(({ path }) => path)`,
    after: `  const metadata = fresh_entries.filter((_entry, _index) => false)
    .map(({ path }) => path)`,
  },
  "S2-M7-MANIFEST-ONLY-COMPILERS": {
    recipe_id: "S2-M7-MANIFEST-ONLY-COMPILERS",
    target: "scripts/build.mjs",
    operation: "replace-once",
    before: `  ...walk(CIVET_PACKAGE),
  ...walk(TYPESCRIPT_PACKAGE),`,
    after: `  join(CIVET_PACKAGE, "package.json"),
  join(TYPESCRIPT_PACKAGE, "package.json"),`,
  },
})

const witnesses = freeze({
  "S2-W1-FULL-RECORD-COLLISION": {
    witness_id: "S2-W1-FULL-RECORD-COLLISION",
    kind: "record-framing-collision",
    salt: "framing-regression",
    left_records: [{
      path: "a", kind: "regular-file", mode: 420,
      bytes_segments: ["prefix", "\u0000", "src/z", "\u0000", "regular-file", "\u0000", "420", "\u0000", "suffix"],
    }],
    right_records: [
      { path: "a", kind: "regular-file", mode: 420, bytes_segments: ["prefix"] },
      { path: "src/z", kind: "regular-file", mode: 420, bytes_segments: ["suffix"] },
    ],
    forbidden_observation: "mutated content_build_state input digests are equal",
    control_observation: "length-prefixed record streams are different",
  },
  "S2-W2-STALE-DECLARATION": {
    witness_id: "S2-W2-STALE-DECLARATION", kind: "stale-declaration",
    input: "append a declaration to dist/browser-public.d.ts",
    forbidden_observation: "mutated build check exits zero",
  },
  "S2-W3-WRONG-DIAGNOSTIC": {
    witness_id: "S2-W3-WRONG-DIAGNOSTIC", kind: "wrong-diagnostic",
    input: { line: 88, code: 2741, actual_reason: "required in an anonymous structural type" },
    forbidden_observation: "mutated comparator returns true",
  },
  "S2-W4-SYMLINK-ROOT": {
    witness_id: "S2-W4-SYMLINK-ROOT", kind: "symlink-package-root",
    input: "installed package root is a symlink to a repository tree",
    forbidden_observation: "mutated boundary returns ok=true",
  },
  "S2-W5-RUNTIME-CONDITION": {
    witness_id: "S2-W5-RUNTIME-CONDITION", kind: "extra-export-condition",
    input: { entry: "civetan-dance/browser", condition: "development", target: "./dist/public.js" },
    forbidden_observation: "the unlisted runtime condition is present in package metadata",
  },
  "S2-W6-MODE-DRIFT": {
    witness_id: "S2-W6-MODE-DRIFT", kind: "same-bytes-different-mode",
    input: { path: "a.js", bytes: "same\\n", fresh_mode: 420, shipped_mode: 493 },
    forbidden_observation: "mutated drift comparator returns no drift",
  },
  "S2-W7-COMPILER-IMPLEMENTATION": {
    witness_id: "S2-W7-COMPILER-IMPLEMENTATION", kind: "compiler-implementation-omitted",
    input: ["@danielx/civet/dist/civet", "typescript/bin/tsc", "typescript/lib/typescript.js"],
    forbidden_observation: "mutated inventory omits all named implementation paths",
  },
})

const failures = freeze({
  F1: { assertion_id: "input-record-framing-distinguishes-witness", failure_code: "AMBIGUOUS_FRAMING_ACCEPTED" },
  F2: { assertion_id: "stale-declaration-is-rejected", failure_code: "STALE_DECLARATION_ACCEPTED" },
  F3: { assertion_id: "diagnostic-reason-identity-is-checked", failure_code: "WRONG_DIAGNOSTIC_ACCEPTED" },
  F4: { assertion_id: "installed-boundary-rejections-propagate", failure_code: "BOUNDARY_BYPASS_ACCEPTED" },
  F5: { assertion_id: "export-condition-target-set-is-listed", failure_code: "PUBLIC_METADATA_DRIFT_ACCEPTED" },
  F6: { assertion_id: "filesystem-mode-drift-is-rejected", failure_code: "FILESYSTEM_IDENTITY_DRIFT_ACCEPTED" },
  F7: { assertion_id: "compiler-implementation-bytes-are-inventory-inputs", failure_code: "COMPILER_BYTES_OMITTED" },
})

const execution = (id, layer, forbidden_variant_id, semantic_witness, expected) => freeze({
  acceptance_protocol_version: 2,
  forbidden_variant_id,
  mutation_recipe: mutations[forbidden_variant_id],
  semantic_witness: witnesses[semantic_witness],
  protected_profile: "phase-d-s2-probe-v1",
  expected_failure: {
    process_exit: 1,
    failure_set: [{ obligation_id: id, layer, ...expected }],
  },
  evidence: {
    status: "regenerate-for-revision",
    output: ".build/phase-d-s2-challenge.json",
    required_stages: [
      "baseline-pass", "mutation-applied-once", "semantic-witness-satisfied",
      "mutant-command-run", "target-failure-observed", "restored-control-pass",
    ],
  },
  handler_key: id,
})

const obligation = (entry) => freeze(entry)
const phase_d_s2_obligation_definitions = [
  obligation({
    id: "S2-F1-INPUT-FRAMING",
    claim: "the listed path/kind/mode/bytes witness has distinct length-prefixed build-input encodings",
    counterimplementations: ["S2-M1-DELIMITER-FRAMING"],
    setup: "the ledger's two full record sequences",
    stimulus: "encode both sequences through content_build_state",
    observation: "the two input digests",
    oracle: "the digests differ",
    layers: ["normal", "wiring"],
    execution: {
      normal: execution("S2-F1-INPUT-FRAMING", "normal", "S2-M1-DELIMITER-FRAMING", "S2-W1-FULL-RECORD-COLLISION", failures.F1),
      wiring: execution("S2-F1-INPUT-FRAMING", "wiring", "S2-M1-DELIMITER-FRAMING", "S2-W1-FULL-RECORD-COLLISION", failures.F1),
    },
  }),
  obligation({
    id: "S2-F2-DECL-WIRING",
    claim: "the listed stale declaration is rejected by the build-check path",
    counterimplementations: ["S2-M2-DIST-SELF-COMPARISON"],
    setup: "an isolated copy with one appended declaration",
    stimulus: "run the build-check path",
    observation: "normal process termination and exit status",
    oracle: "the stale declaration produces a nonzero exit",
    layers: ["wiring", "challenge"],
    execution: {
      wiring: execution("S2-F2-DECL-WIRING", "wiring", "S2-M2-DIST-SELF-COMPARISON", "S2-W2-STALE-DECLARATION", failures.F2),
      challenge: execution("S2-F2-DECL-WIRING", "challenge", "S2-M2-DIST-SELF-COMPARISON", "S2-W2-STALE-DECLARATION", failures.F2),
    },
  }),
  obligation({
    id: "S2-F3-DIAGNOSTIC-ORACLE",
    claim: "the listed wrong diagnostic reason is rejected when line and code are unchanged",
    counterimplementations: ["S2-M3-CONSTANT-DIAGNOSTIC"],
    setup: "one matching and one wrong-reason diagnostic",
    stimulus: "run packed_diagnostic_matches",
    observation: "boolean comparator results",
    oracle: "matching is true and wrong-reason is false",
    layers: ["normal", "challenge"],
    execution: {
      normal: execution("S2-F3-DIAGNOSTIC-ORACLE", "normal", "S2-M3-CONSTANT-DIAGNOSTIC", "S2-W3-WRONG-DIAGNOSTIC", failures.F3),
      challenge: execution("S2-F3-DIAGNOSTIC-ORACLE", "challenge", "S2-M3-CONSTANT-DIAGNOSTIC", "S2-W3-WRONG-DIAGNOSTIC", failures.F3),
    },
  }),
  obligation({
    id: "S2-F4-BOUNDARY-WIRING",
    claim: "the listed installed-root and manifest violations are rejected by the boundary call",
    counterimplementations: ["S2-M4-BOUNDARY-ALWAYS-OK"],
    setup: "valid installed tree plus symlink-root and manifest-drift trees",
    stimulus: "call installed_package_boundary",
    observation: "ok, reason, and observation receipt fields",
    oracle: "valid input returns a receipt and both named violations return ok=false",
    layers: ["normal", "challenge"],
    execution: {
      normal: execution("S2-F4-BOUNDARY-WIRING", "normal", "S2-M4-BOUNDARY-ALWAYS-OK", "S2-W4-SYMLINK-ROOT", failures.F4),
      challenge: execution("S2-F4-BOUNDARY-WIRING", "challenge", "S2-M4-BOUNDARY-ALWAYS-OK", "S2-W4-SYMLINK-ROOT", failures.F4),
    },
    residual_risk: "the receipt is a plain object and can be fabricated by a caller that knows the checked fields",
    tracking: "S2-R6-RECEIPT-AUTHORITY",
  }),
  obligation({
    id: "S2-F5-PUBLIC-METADATA",
    claim: "the listed export entries, conditions, runtime targets, type targets, and typesVersions mappings match package metadata",
    counterimplementations: ["S2-M5-EXTRA-EXPORT-CONDITION"],
    setup: "current package metadata plus one development runtime condition",
    stimulus: "project package-owned metadata",
    observation: "entry, export-condition target, and type-target arrays",
    oracle: "the added condition changes the export-condition target array",
    layers: ["normal", "challenge"],
    execution: {
      normal: execution("S2-F5-PUBLIC-METADATA", "normal", "S2-M5-EXTRA-EXPORT-CONDITION", "S2-W5-RUNTIME-CONDITION", failures.F5),
      challenge: execution("S2-F5-PUBLIC-METADATA", "challenge", "S2-M5-EXTRA-EXPORT-CONDITION", "S2-W5-RUNTIME-CONDITION", failures.F5),
    },
  }),
  obligation({
    id: "S2-F6-FILESYSTEM-IDENTITY",
    claim: "the listed same-byte mode drift and installed hardlink are rejected",
    counterimplementations: ["S2-M6-BYTES-ONLY-DRIFT"],
    setup: "same bytes at modes 0644 and 0755 plus a hardlinked installed file",
    stimulus: "run build-tree and installed-boundary comparisons",
    observation: "named drift or boundary rejection",
    oracle: "each listed altered identity is rejected",
    layers: ["normal"],
    execution: { normal: execution("S2-F6-FILESYSTEM-IDENTITY", "normal", "S2-M6-BYTES-ONLY-DRIFT", "S2-W6-MODE-DRIFT", failures.F6) },
    decision: "mode, file kind, and hardlinks are in scope; bind-mount provenance is outside the current portable threat model",
    residual_risk: "a privileged bind mount can present the same logical path, bytes, kind, and mode from another backing tree",
    tracking: "S2-F6-BIND-MOUNT-PROVENANCE",
  }),
  obligation({
    id: "S2-F7-COMPILER-BYTES",
    claim: "the listed Civet and TypeScript CLI and implementation paths occur in build_input_files",
    counterimplementations: ["S2-M7-MANIFEST-ONLY-COMPILERS"],
    setup: "the resolved build-input inventory",
    stimulus: "enumerate compiler package inputs",
    observation: "presence of three listed implementation paths",
    oracle: "all three paths are present",
    layers: ["normal"],
    execution: { normal: execution("S2-F7-COMPILER-BYTES", "normal", "S2-M7-MANIFEST-ONLY-COMPILERS", "S2-W7-COMPILER-IMPLEMENTATION", failures.F7) },
    decision: "include compiler package bytes rather than only package manifests",
    residual_risk: "Node built-ins and OS behavior are represented by Node version rather than hashed executable or kernel bytes",
    tracking: "S2-F7-RUNTIME-PLATFORM-IDENTITY",
  }),
]

export const PHASE_D_S2_SUBJECT_PATHS = freeze([
  "scripts/phase-d-acceptance.mjs", "scripts/phase-d-acceptance-schema-v2.json",
  "scripts/phase-d-s2-acceptance.mjs", "scripts/phase-d-s2-obligations.mjs", "scripts/build.mjs",
  "scripts/packed-diagnostic.mjs", "scripts/installed-package-boundary.mjs",
  "scripts/browser-packed-policy.mjs", "package.json", "package-lock.json", "README.md",
])

const phase_d_s2_manifest = phase_d_s2_obligation_definitions.flatMap((entry) =>
  entry.layers.map((layer) => ({ id: entry.id, layer, ...entry.execution[layer] })))
const command_option = (name) => {
  const index = process.argv.indexOf(name)
  return index < 0 ? undefined : process.argv[index + 1]
}
export const phase_d_s2_evidence_status = (target_revision, options = {}) =>
  assess_phase_d_revision_evidence({
    evidence_path: options.evidence_path || fileURLToPath(
      new URL("../.build/phase-d-s2-challenge-v2.json", import.meta.url)),
    section: "phase-d-s2", target_revision,
    expected_plan_ids: phase_d_s2_manifest.map(({ id, layer }) => `${id}@${layer}`).sort(),
    expected_manifest: phase_d_s2_manifest,
    expected_subject_paths: PHASE_D_S2_SUBJECT_PATHS,
    repository_root: options.repository_root,
  })
const phase_d_s2_status = phase_d_s2_evidence_status(
  command_option("--target") || process.env.PHASE_D_STATUS_TARGET || "HEAD")

export const PHASE_D_S2_OBLIGATIONS = freeze(phase_d_s2_obligation_definitions.map((entry) => ({
  ...entry, status: phase_d_s2_status.status,
})))

export const PHASE_D_S2_STOPPING_BOUNDARY = freeze({
  revision: "protocol-v2 revision mode requires a clean detached target and tracked Git subjects",
  C: PHASE_D_S2_OBLIGATIONS.map(({ id, claim, layers }) => ({ id, claim, layers })),
  T: [
    "host OS filesystem and process semantics",
    "Node.js runtime and standard library",
    "installed civetan harness and its dependencies",
    "common phase-d acceptance runner, protocol-v2 schema, and mutation interpreter",
    "git object database and revision reporting",
  ],
  M: Object.values(mutations).map(({ recipe_id, target, operation }) => ({ recipe_id, target, operation })),
  N: [
    "S2-N1-ROUND1-DELIMITER-WITNESS",
    "S2-N2-ROUND1-OUTPUT-SUBSTRING",
    "S2-N3-ROUND1-ALL-EXECUTORS-NOOP",
    "S2-N4-COMMAND-NOT-STARTED",
    "S2-N5-RESULT-MISSING",
    "S2-N6-WRONG-ASSERTION",
    "S2-N7-SIGNAL-TERMINATION",
    "S2-N8-TIMEOUT",
    "S2-N9-MUTATION-NOT-APPLIED",
    "S2-N10-RESULT-SCHEMA",
    "S2-N11-RUN-ID-MISMATCH",
    "S2-N12-EXTRA-FAILURE",
    "S2-N13-LEDGER-COMMAND-MISSING",
    "S2-N14-LEDGER-EXPECTED-MISSING",
    "S2-N15-HANDLER-KEY-MISMATCH",
    "S2-N16-EMPTY-LAYERS",
  ],
  O: PHASE_D_S2_UNVERIFIED_SCOPE,
})

export const PHASE_D_S2_STATUS_RECORD = freeze({
  ...phase_d_s2_status,
  unverified_scope: PHASE_D_S2_UNVERIFIED_SCOPE,
})

export const PHASE_D_S2_DEFERRED_RISKS = freeze([
  {
    id: "S2-F6-BIND-MOUNT-PROVENANCE",
    decision: "guarantee-out",
    risk: "portable file APIs cannot distinguish a privileged bind-mounted tree from the same logical installed paths",
    tracking: "revisit if the package threat model expands to privileged mount manipulation",
  },
])

export const phase_d_s2_execution_plans = (obligations = PHASE_D_S2_OBLIGATIONS) => obligations.flatMap((entry) =>
  entry.layers.map((layer) => ({ id: entry.id, layer, ...entry.execution[layer] })))

export const phase_d_s2_required_dispatches = (obligations = PHASE_D_S2_OBLIGATIONS) => phase_d_s2_execution_plans(obligations)
  .map(({ id, layer }) => `${id}@${layer}`).sort()

const nonempty = (value) => typeof value === "string" ? value.length > 0
  : Array.isArray(value) ? value.length > 0
  : value && typeof value === "object" ? Object.keys(value).length > 0
  : value !== undefined && value !== null

export const validate_phase_d_s2_execution_plan = (plan) => {
  for (const key of ["id", "layer", "forbidden_variant_id", "mutation_recipe", "semantic_witness", "protected_profile", "expected_failure", "evidence", "handler_key"])
    if (!nonempty(plan[key])) throw new Error(`incomplete execution ${plan.id || "unknown"}@${plan.layer || "unknown"}: ${key}`)
  if (plan.acceptance_protocol_version !== 2 || plan.protected_profile !== "phase-d-s2-probe-v1")
    throw new Error(`incomplete execution ${plan.id}@${plan.layer}: protocol/profile`)
  if (!Number.isInteger(plan.expected_failure.process_exit) || !nonempty(plan.expected_failure.failure_set))
    throw new Error(`incomplete execution ${plan.id}@${plan.layer}: expected_failure`)
  if (plan.mutation_recipe.recipe_id !== plan.forbidden_variant_id)
    throw new Error(`mutation variant mismatch ${plan.id}@${plan.layer}`)
  if (plan.expected_failure.failure_set.some((failure) =>
    failure.obligation_id !== plan.id || failure.layer !== plan.layer ||
      !nonempty(failure.assertion_id) || !nonempty(failure.failure_code)))
    throw new Error(`failure discriminant mismatch ${plan.id}@${plan.layer}`)
  return true
}

export const validate_phase_d_s2_registry = (registry, executor_keys, obligations = PHASE_D_S2_OBLIGATIONS) => {
  const allowed_status = new Set([
    "specified", "red-observed", "green-after-fix", "provisional", "author-verified",
    "independently-challenged", "accepted",
  ])
  const ids = obligations.map(({ id }) => id)
  if (new Set(ids).size !== ids.length) throw new Error("duplicate obligation ID")
  for (const entry of obligations) {
    if (!allowed_status.has(entry.status)) throw new Error(`unknown obligation status ${entry.id}`)
    if (["independently-challenged", "accepted"].includes(entry.status)) {
      const review = entry.independent_review
      if (![review?.reviewer, review?.revision, review?.command_digest, review?.result_digest].every(nonempty))
        throw new Error(`${entry.status} obligation lacks independent falsification evidence`)
    }
    const required = ["id", "claim", "counterimplementations", "setup", "stimulus", "observation", "oracle", "layers", "execution", "status"]
    if (!required.every((key) => nonempty(entry[key]))) throw new Error(`incomplete obligation ${entry.id}`)
    for (const layer of entry.layers) {
      const plan = entry.execution[layer]
      if (!plan) throw new Error(`unassigned obligation ${entry.id}@${layer}`)
      validate_phase_d_s2_execution_plan({ id: entry.id, layer, ...plan })
    }
  }
  for (const key of ["C", "T", "M", "N", "O"])
    if (!nonempty(PHASE_D_S2_STOPPING_BOUNDARY[key])) throw new Error(`stopping boundary lacks ${key}`)
  const required = phase_d_s2_required_dispatches(obligations)
  const registered = registry.map(({ id, layer }) => `${id}@${layer}`).sort()
  if (new Set(registered).size !== registered.length) throw new Error("duplicate registered dispatch")
  if (JSON.stringify(required) !== JSON.stringify(registered)) {
    const unknown = registered.filter((key) => !required.includes(key))
    const missing = required.filter((key) => !registered.includes(key))
    throw new Error(`dispatch registry mismatch: unknown [${unknown}], unassigned [${missing}]`)
  }
  if (executor_keys) {
    const needed = [...new Set(phase_d_s2_execution_plans(obligations).map(({ handler_key }) => handler_key))].sort()
    const supplied = [...new Set(executor_keys)].sort()
    if (JSON.stringify(needed) !== JSON.stringify(supplied))
      throw new Error(`executor key mismatch: need [${needed}], supplied [${supplied}]`)
  }
  return true
}
