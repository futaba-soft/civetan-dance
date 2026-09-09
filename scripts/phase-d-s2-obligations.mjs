const obligation = (entry) => Object.freeze({
  ...entry,
  counterimplementations: Object.freeze(entry.counterimplementations),
  layers: Object.freeze(entry.layers),
  execution: Object.freeze(entry.execution),
})

export const PHASE_D_S2_OBLIGATIONS = Object.freeze([
  obligation({
    id: "S2-F1-INPUT-FRAMING",
    claim: "build inputs are encoded as an unambiguous sequence of length-prefixed records before hashing",
    counterimplementations: ["delimiter-only path/content framing that lets a NUL-containing body absorb another record"],
    setup: "two build-input trees that formed the same delimiter-framed byte stream",
    stimulus: "move a NUL-delimited suffix from one file body into a newly added file",
    observation: "content_build_state().inputs and dist/warnings.js through the runtime build entry",
    oracle: "the states have different digests and the second runtime invocation replaces stale output",
    layers: ["normal", "wiring"],
    execution: {
      normal: { command: "npm test", exit: 0, failure_id: "S2-F1-INPUT-FRAMING" },
      wiring: { command: "npm run build:check", exit: 0, failure_id: "S2-F1-INPUT-FRAMING" },
    },
    status: "green-after-fix",
  }),
  obligation({
    id: "S2-F2-DECL-WIRING",
    claim: "the build:check entry generates fresh declarations and compares them with shipped dist",
    counterimplementations: ["omit types(work) and compare DIST with itself"],
    setup: "an isolated repository copy whose shipped browser declaration is stale",
    stimulus: "invoke the user-facing build:check gate",
    observation: "gate exit and tagged stale-declaration failure",
    oracle: "the normal gate rejects the stale declaration; the self-comparison mutant fails with S2-F2-DECL-WIRING",
    layers: ["wiring", "challenge"],
    execution: {
      wiring: { command: "npm run build:check", exit: 0, failure_id: "S2-F2-DECL-WIRING" },
      challenge: { command: "npm run test:phase-d-s2-challenge", exit: 0, failure_id: "S2-F2-DECL-WIRING" },
    },
    status: "green-after-fix",
  }),
  obligation({
    id: "S2-F3-DIAGNOSTIC-ORACLE",
    claim: "the packed diagnostic gate requires one diagnostic with the declared line, code, and all reason-identity fragments",
    counterimplementations: ["diagnostic comparison always returns true", "same code, line, and generic fragment for another target type"],
    setup: "a positive diagnostic and a same-code same-line diagnostic about another type",
    stimulus: "run the comparator and the installed-consumer diagnostic controls",
    observation: "the test:packed diagnostic assertion",
    oracle: "the positive is accepted, the other reason is rejected, and constant-true fails with S2-F3-DIAGNOSTIC-ORACLE",
    layers: ["normal", "challenge"],
    execution: {
      normal: { command: "npm test", exit: 0, failure_id: "S2-F3-DIAGNOSTIC-ORACLE" },
      challenge: { command: "npm run test:phase-d-s2-challenge", exit: 0, failure_id: "S2-F3-DIAGNOSTIC-ORACLE" },
    },
    status: "green-after-fix",
  }),
  obligation({
    id: "S2-F4-BOUNDARY-WIRING",
    claim: "test:packed propagates installed boundary rejection and requires an observation receipt from the checked installed tree",
    counterimplementations: ["replace the packed call result with { ok: true }", "retain only package-root symlink rejection"],
    setup: "positive installed/extracted trees plus root symlink, nested symlink, escape, and manifest drift fixtures",
    stimulus: "invoke the boundary helper fixtures and the test:packed entry",
    observation: "branch-specific reasons and the packed receipt assertion",
    oracle: "all negative branches reject; bypassing the call fails with S2-F4-BOUNDARY-WIRING",
    layers: ["normal", "challenge"],
    execution: {
      normal: { command: "npm test", exit: 0, failure_id: "S2-F4-BOUNDARY-WIRING" },
      challenge: { command: "npm run test:phase-d-s2-challenge", exit: 0, failure_id: "S2-F4-BOUNDARY-WIRING" },
    },
    status: "green-after-fix",
  }),
  obligation({
    id: "S2-F5-PUBLIC-METADATA",
    claim: "the README policy is closed over package-owned exports, root types, and typesVersions entries",
    counterimplementations: ["ignore type-only exports", "ignore typesVersions", "delete a required README marker"],
    setup: "current metadata plus synthetic extra type-only export and typesVersions entry",
    stimulus: "project metadata and run the normal docs gate",
    observation: "closed entry set and marker-delimited README block",
    oracle: "extra entries differ and marker deletion fails with S2-F5-DOC-MARKER",
    layers: ["normal", "challenge"],
    execution: {
      normal: { command: "npm test", exit: 0, failure_id: "S2-F5-PUBLIC-METADATA" },
      challenge: { command: "npm run test:phase-d-s2-challenge", exit: 0, failure_id: "S2-F5-DOC-MARKER" },
    },
    status: "green-after-fix",
  }),
  obligation({
    id: "S2-F6-FILESYSTEM-IDENTITY",
    claim: "fresh/build and extracted/installed comparisons cover path, bytes, regular-file kind, mode, and reject hardlinks",
    counterimplementations: ["compare bytes only", "accept a symlink with equal target bytes", "accept an installed file with multiple hardlinks"],
    setup: "equal bytes with changed mode, symlink kind, and hardlinked installed file",
    stimulus: "run build drift and installed boundary comparisons",
    observation: "metadata drift or installed boundary reason",
    oracle: "each altered filesystem identity is rejected",
    layers: ["normal"],
    execution: { normal: { command: "npm test", exit: 0, failure_id: "S2-F6-FILESYSTEM-IDENTITY" } },
    status: "green-after-fix",
    decision: "mode, file kind, and hardlinks are in scope; bind-mount provenance is outside the current portable threat model",
    residual_risk: "a privileged bind mount can present the same logical path, bytes, kind, and mode from another backing tree",
    tracking: "S2-F6-BIND-MOUNT-PROVENANCE",
  }),
  obligation({
    id: "S2-F7-COMPILER-BYTES",
    claim: "build currency includes the installed Civet and TypeScript package trees containing the executed CLIs and implementations",
    counterimplementations: ["hash only compiler package manifests and lockfile"],
    setup: "the resolved build input inventory",
    stimulus: "enumerate the compiler package input trees",
    observation: "paths for both CLIs, package manifests, and TypeScript implementation",
    oracle: "all executable/compiler implementation paths are present in the hashed inventory",
    layers: ["normal"],
    execution: { normal: { command: "npm test", exit: 0, failure_id: "S2-F7-COMPILER-BYTES" } },
    status: "green-after-fix",
    decision: "include compiler package bytes rather than treating manifest and lockfile as compiler identity",
    residual_risk: "Node built-ins and OS behavior are represented by Node version, not hashed executable or kernel bytes",
    tracking: "S2-F7-RUNTIME-PLATFORM-IDENTITY",
  }),
])

export const PHASE_D_S2_DEFERRED_RISKS = Object.freeze([Object.freeze({
  id: "S2-F6-BIND-MOUNT-PROVENANCE",
  decision: "guarantee-out",
  risk: "portable file APIs cannot distinguish a privileged bind-mounted tree from the same logical installed paths",
  tracking: "revisit only if the package threat model expands to privileged mount manipulation",
})])

export const phase_d_s2_required_dispatches = () => PHASE_D_S2_OBLIGATIONS.flatMap(
  (entry) => entry.layers.map((layer) => `${entry.id}@${layer}`)
).sort()

export const validate_phase_d_s2_registry = (registry) => {
  const allowed_status = new Set([
    "specified", "red-observed", "green-after-fix", "independently-challenged", "accepted",
  ])
  const ids = PHASE_D_S2_OBLIGATIONS.map(({ id }) => id)
  if (new Set(ids).size !== ids.length) throw new Error("duplicate obligation ID")
  if (PHASE_D_S2_OBLIGATIONS.some((entry) => !allowed_status.has(entry.status)))
    throw new Error("unknown obligation status")
  if (PHASE_D_S2_OBLIGATIONS.some((entry) => entry.status === "accepted" &&
    (!entry.independent_review?.reviewer || !entry.independent_review?.evidence)))
    throw new Error("accepted obligation lacks independent review evidence")
  for (const entry of PHASE_D_S2_OBLIGATIONS) {
    const required = ["id", "claim", "counterimplementations", "setup", "stimulus", "observation", "oracle", "layers", "execution", "status"]
    if (required.some((key) => entry[key] === undefined)) throw new Error(`incomplete obligation ${entry.id}`)
    for (const layer of entry.layers)
      if (!entry.execution[layer]) throw new Error(`unassigned obligation ${entry.id}@${layer}`)
  }
  const required = phase_d_s2_required_dispatches()
  const registered = registry.map(({ id, layer }) => `${id}@${layer}`).sort()
  if (new Set(registered).size !== registered.length) throw new Error("duplicate registered dispatch")
  if (JSON.stringify(required) !== JSON.stringify(registered)) {
    const unknown = registered.filter((key) => !required.includes(key))
    const missing = required.filter((key) => !registered.includes(key))
    throw new Error(`dispatch registry mismatch: unknown [${unknown}], unassigned [${missing}]`)
  }
  return true
}
