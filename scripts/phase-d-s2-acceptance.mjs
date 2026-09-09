#!/usr/bin/env node
import { strict as assert } from "node:assert"
import { spawnSync } from "node:child_process"
import {
  chmodSync, copyFileSync, cpSync, linkSync, mkdirSync, mkdtempSync,
  readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs"
import { dirname, join, relative } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { build_input_files, build_tree_drift, content_build_state } from "./build.mjs"
import {
  BROWSER_PACKED_POLICY, browser_packed_metadata_entries, browser_packed_readme_block,
  browser_packed_type_targets,
} from "./browser-packed-policy.mjs"
import { installed_package_boundary } from "./installed-package-boundary.mjs"
import { packed_diagnostic_matches } from "./packed-diagnostic.mjs"
import {
  PHASE_D_S2_OBLIGATIONS, validate_phase_d_s2_registry,
} from "./phase-d-s2-obligations.mjs"

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const failure = (id, message) => new Error(`[${id}] ${message}`)
const temporary = (prefix, fn) => {
  const root = mkdtempSync(join(tmpdir(), prefix))
  try { return fn(root) } finally { rmSync(root, { recursive: true, force: true }) }
}
const file = (path, value = "same\n", mode = 0o644) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, value, { mode })
  chmodSync(path, mode)
}

const normal_input_framing = () => temporary("civetan-s2-f1-", (root) => {
  const before = join(root, "before")
  const after = join(root, "after")
  for (const at of [before, after]) file(join(at, "out/result.js"), "built\n")
  const prefix = Buffer.from("prefix")
  const suffix = Buffer.from("suffix")
  file(join(before, "a"), Buffer.concat([
    prefix, Buffer.from([0]), Buffer.from("src/z"), Buffer.from([0]), suffix,
  ]))
  file(join(after, "a"), prefix)
  file(join(after, "src/z"), suffix)
  const state = (at, inputs) => content_build_state({
    root: at, inputs: inputs.map((path) => join(at, path)), out: join(at, "out"),
    outputs: [join(at, "out/result.js")], salt: "framing-regression",
  })
  const first = state(before, ["a"])
  const second = state(after, ["a", "src/z"])
  assert.notEqual(first.inputs, second.inputs)
  assert.deepEqual(first, state(before, ["a"]))
})

const normal_diagnostic = () => {
  const want = {
    directive: 1, line: 88, code: 2741,
    reasons: ["Property 'identity' is missing", "required in type 'Visitor'"],
  }
  const good = [{
    line: 88, code: 2741,
    message: "Property 'identity' is missing in type '{}' but required in type 'Visitor'.",
  }]
  const wrong_reason = [{
    line: 88, code: 2741,
    message: "Property 'identity' is missing in type '{}' but required in type '{ identity: string; }'.",
  }]
  assert.equal(packed_diagnostic_matches(want, good), true)
  assert.equal(packed_diagnostic_matches(want, wrong_reason), false)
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

const normal_boundary = () => {
  temporary("civetan-s2-f4-ok-", (root) => {
    const options = boundary_tree(root)
    const result = installed_package_boundary(options)
    assert.equal(result.ok, true)
    assert.equal(result.observation.physical_installed, realpathSync(options.installed))
    assert.equal(result.observation.installed_entries, result.observation.expected_entries)
  })
  temporary("civetan-s2-f4-root-", (root) => {
    const repository = join(root, "repository")
    file(join(repository, "dist/browser-public.js"))
    const consumer = join(root, "consumer")
    mkdirSync(join(consumer, "node_modules"), { recursive: true })
    const installed = join(consumer, "node_modules/civetan-dance")
    symlinkSync(repository, installed, "dir")
    const result = installed_package_boundary({ consumer, installed, resolved: {} })
    assert.match(result.reason, /package root is a symlink/)
  })
  temporary("civetan-s2-f4-nested-", (root) => {
    const options = boundary_tree(root)
    rmSync(join(options.installed, "dist/browser-public.js"))
    file(join(root, "outside.js"), "export {}\n")
    symlinkSync(join(root, "outside.js"), join(options.installed, "dist/browser-public.js"))
    const result = installed_package_boundary(options)
    assert.equal(result.ok, false)
    assert.match(result.reason, /resolved outside|crosses symlink|symlink/)
  })
  temporary("civetan-s2-f4-manifest-", (root) => {
    const options = boundary_tree(root)
    file(join(options.installed, "extra.js"), "extra\n")
    const result = installed_package_boundary(options)
    assert.equal(result.ok, false)
    assert.match(result.reason, /installed files differ from tarball/)
  })
}

const normal_metadata = () => {
  const package_json = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
  assert.deepEqual(browser_packed_metadata_entries(package_json), BROWSER_PACKED_POLICY.packageOwnedEntries)
  assert.deepEqual(browser_packed_type_targets(package_json), BROWSER_PACKED_POLICY.packageOwnedTypeTargets)
  const type_only = structuredClone(package_json)
  type_only.exports["./browser/implementation"] = { types: "./dist/browser-public.d.ts" }
  assert.notDeepEqual(browser_packed_metadata_entries(type_only), BROWSER_PACKED_POLICY.packageOwnedEntries)
  const versioned = structuredClone(package_json)
  versioned.typesVersions["*"]["browser/private"] = ["./dist/browser-public.d.ts"]
  assert.notDeepEqual(browser_packed_metadata_entries(versioned), BROWSER_PACKED_POLICY.packageOwnedEntries)
  const redirected = structuredClone(package_json)
  redirected.typesVersions["*"]["browser"] = ["./dist/public.d.ts"]
  assert.notDeepEqual(browser_packed_type_targets(redirected), BROWSER_PACKED_POLICY.packageOwnedTypeTargets)
  assert.ok(browser_packed_readme_block(readFileSync(join(ROOT, "README.md"), "utf8")).length > 0)
}

const normal_filesystem_identity = () => {
  temporary("civetan-s2-f6-mode-", (root) => {
    const fresh = join(root, "fresh")
    const shipped = join(root, "shipped")
    file(join(fresh, "a.js"), "same\n", 0o644)
    file(join(shipped, "a.js"), "same\n", 0o755)
    assert.match(build_tree_drift(fresh, shipped), /metadata is stale/)
  })
  temporary("civetan-s2-f6-kind-", (root) => {
    const fresh = join(root, "fresh")
    const shipped = join(root, "shipped")
    file(join(fresh, "a.js"))
    file(join(root, "target.js"))
    mkdirSync(shipped)
    symlinkSync(join(root, "target.js"), join(shipped, "a.js"))
    assert.match(build_tree_drift(fresh, shipped), /metadata is stale/)
  })
  temporary("civetan-s2-f6-installed-mode-", (root) => {
    const options = boundary_tree(root)
    chmodSync(join(options.installed, "dist/browser-public.js"), 0o600)
    const result = installed_package_boundary(options)
    assert.equal(result.ok, false)
    assert.match(result.reason, /installed files differ from tarball/)
  })
  temporary("civetan-s2-f6-hardlink-", (root) => {
    const options = boundary_tree(root)
    const linked = join(root, "repository-browser.js")
    copyFileSync(join(options.installed, "dist/browser-public.js"), linked)
    rmSync(join(options.installed, "dist/browser-public.js"))
    linkSync(linked, join(options.installed, "dist/browser-public.js"))
    const result = installed_package_boundary(options)
    assert.equal(result.ok, false)
    assert.match(result.reason, /hardlinked file/)
  })
}

const normal_compiler_bytes = () => {
  const inputs = build_input_files().map((path) => path.replaceAll("\\", "/"))
  for (const ending of [
    "/@danielx/civet/dist/civet", "/@danielx/civet/package.json",
    "/typescript/bin/tsc", "/typescript/lib/typescript.js", "/typescript/package.json",
  ]) assert.ok(inputs.some((path) => path.endsWith(ending)), failure("S2-F7-COMPILER-BYTES", `missing ${ending}`))
}

const repository_copy = () => {
  const holder = mkdtempSync(join(tmpdir(), "civetan-s2-repository-"))
  const copy = join(holder, "repository")
  cpSync(ROOT, copy, {
    recursive: true,
    filter: (source) => {
      const path = relative(ROOT, source).split("/")[0]
      return ![
        ".git", ".build", "artifacts", "coverage", "dev-docs", "node_modules", "packages",
      ].includes(path)
    },
  })
  symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"), "dir")
  return { holder, copy }
}

const command = (cwd, executable, args) => {
  const result = spawnSync(executable, args, {
    cwd, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" }, maxBuffer: 20 * 1024 * 1024,
  })
  return { status: result.status, output: `${result.stdout || ""}\n${result.stderr || ""}` }
}

const wiring_declarations = () => {
  const { holder, copy } = repository_copy()
  try {
    const declaration = join(copy, "dist/browser-public.d.ts")
    writeFileSync(declaration, `${readFileSync(declaration, "utf8")}\nexport type WiringRegression = never\n`)
    const result = command(copy, process.execPath, ["scripts/build.mjs", "check"])
    if (result.status === 0 || !result.output.includes("S2-F2-DECL-WIRING"))
      throw failure("S2-F2-DECL-WIRING", `build check did not reject the stale declaration (exit ${result.status})`)
  } finally { rmSync(holder, { recursive: true, force: true }) }
}

const wiring_input_framing = () => {
  const { holder, copy } = repository_copy()
  try {
    const source = join(copy, "src/warnings.mjs")
    const original = readFileSync(source)
    const added = "src/warnings.mjs.z"
    const before = Buffer.concat([
      original, Buffer.from("\n/*"), Buffer.from([0]), Buffer.from(added),
      Buffer.from([0]), Buffer.from("*/\n"),
    ])
    writeFileSync(source, before)
    let result = command(copy, process.execPath, ["scripts/build.mjs", "runtime"])
    if (result.status !== 0)
      throw failure("S2-F1-INPUT-FRAMING", `initial runtime fixture failed\n${result.output}`)
    const stale = readFileSync(join(copy, "dist/warnings.js"))
    writeFileSync(source, Buffer.concat([original, Buffer.from("\n/*")]))
    file(join(copy, added), "*/\n")
    result = command(copy, process.execPath, ["scripts/build.mjs", "runtime"])
    if (result.status !== 0)
      throw failure("S2-F1-INPUT-FRAMING", `second runtime fixture failed\n${result.output}`)
    const rebuilt = readFileSync(join(copy, "dist/warnings.js"))
    if (rebuilt.equals(stale) || !rebuilt.subarray(-2).equals(Buffer.from("/*")))
      throw failure("S2-F1-INPUT-FRAMING", "runtime entry retained stale output for the NUL framing counterexample")
  } finally { rmSync(holder, { recursive: true, force: true }) }
}

const mutate_once = (path, from, to) => {
  const source = readFileSync(path, "utf8")
  if (source.split(from).length !== 2) throw new Error(`mutation site is not unique: ${path}`)
  writeFileSync(path, source.replace(from, to))
}

const baseline = new Map()
const baseline_gate = (key, executable, args) => {
  if (!baseline.has(key)) {
    const result = command(ROOT, executable, args)
    if (result.status !== 0) throw new Error(`baseline gate ${key} failed\n${result.output}`)
    baseline.set(key, true)
  }
}

const challenge = (id, gate, executable, args, mutation) => {
  baseline_gate(gate, executable, args)
  const { holder, copy } = repository_copy()
  try {
    mutation(copy)
    const result = command(copy, executable, args)
    if (result.status === 0) throw failure(id, `${gate} stayed green under its forbidden counterimplementation`)
    if (!result.output.includes(id))
      throw failure(id, `${gate} failed for another reason; expected failure ID was absent\n${result.output.slice(0, 3000)}`)
    return { gate, observed_exit: result.status, failure_id: id }
  } finally { rmSync(holder, { recursive: true, force: true }) }
}

const challenge_declarations = () => challenge(
  "S2-F2-DECL-WIRING", "build:check", "npm", ["run", "build:check"],
  (copy) => mutate_once(join(copy, "scripts/build.mjs"),
    "const drift = build_tree_drift(work, DIST)", "const drift = build_tree_drift(DIST, DIST)"),
)
const challenge_diagnostic = () => challenge(
  "S2-F3-DIAGNOSTIC-ORACLE", "test:packed", "npm", ["run", "test:packed"],
  (copy) => mutate_once(join(copy, "scripts/packed-diagnostic.mjs"),
    "export const packed_diagnostic_matches = (want, actual) =>\n  actual.length === 1 &&",
    "export const packed_diagnostic_matches = (_want, _actual) =>\n  true ||"),
)
const challenge_boundary = () => challenge(
  "S2-F4-BOUNDARY-WIRING", "test:packed", "npm", ["run", "test:packed"],
  (copy) => mutate_once(join(copy, "scripts/packed.mjs"),
    "const boundary = installed_package_boundary(boundary_options)", "const boundary = { ok: true }"),
)
const challenge_docs = () => challenge(
  "S2-F5-DOC-MARKER", "npm test docs gate", "npm",
  ["test", "--", "spec/browser-packed-docs.spec.civet"],
  (copy) => mutate_once(join(copy, "README.md"),
    "<!-- browser-package-boundary:start -->", "<!-- deleted-browser-package-boundary:start -->"),
)

export const PHASE_D_S2_DISPATCH = Object.freeze([
  { id: "S2-F1-INPUT-FRAMING", layer: "normal", run: normal_input_framing },
  { id: "S2-F1-INPUT-FRAMING", layer: "wiring", run: wiring_input_framing },
  { id: "S2-F2-DECL-WIRING", layer: "wiring", run: wiring_declarations },
  { id: "S2-F2-DECL-WIRING", layer: "challenge", run: challenge_declarations },
  { id: "S2-F3-DIAGNOSTIC-ORACLE", layer: "normal", run: normal_diagnostic },
  { id: "S2-F3-DIAGNOSTIC-ORACLE", layer: "challenge", run: challenge_diagnostic },
  { id: "S2-F4-BOUNDARY-WIRING", layer: "normal", run: normal_boundary },
  { id: "S2-F4-BOUNDARY-WIRING", layer: "challenge", run: challenge_boundary },
  { id: "S2-F5-PUBLIC-METADATA", layer: "normal", run: normal_metadata },
  { id: "S2-F5-PUBLIC-METADATA", layer: "challenge", run: challenge_docs },
  { id: "S2-F6-FILESYSTEM-IDENTITY", layer: "normal", run: normal_filesystem_identity },
  { id: "S2-F7-COMPILER-BYTES", layer: "normal", run: normal_compiler_bytes },
])

export const run_phase_d_s2_acceptance = async ({ layer, id } = {}) => {
  validate_phase_d_s2_registry(PHASE_D_S2_DISPATCH)
  const selected = PHASE_D_S2_DISPATCH.filter((entry) =>
    (!layer || entry.layer === layer) && (!id || entry.id === id))
  if (selected.length === 0) throw new Error("phase D Section 2 acceptance runner dispatched 0 obligations")
  let failed = 0
  for (const entry of selected) {
    const started = performance.now()
    try {
      const evidence = await entry.run()
      const suffix = evidence ? ` ${JSON.stringify(evidence)}` : ""
      console.log(`[${entry.id}][${entry.layer}] PASS ${Math.round(performance.now() - started)}ms${suffix}`)
    } catch (error) {
      failed++
      console.error(`[${entry.id}][${entry.layer}] FAIL ${error?.stack || error}`)
    }
  }
  console.log(`phase-d-s2 dispatched=${selected.length} failed=${failed}`)
  if (failed) process.exitCode = 1
  return { dispatched: selected.length, failed }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const option = (name) => {
    const index = process.argv.indexOf(name)
    return index < 0 ? undefined : process.argv[index + 1]
  }
  await run_phase_d_s2_acceptance({ layer: option("--layer"), id: option("--id") })
}
