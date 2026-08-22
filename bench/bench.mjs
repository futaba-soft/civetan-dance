#!/usr/bin/env node
// How long a suite takes, and how much of that is the runner rather than the work.
//
// Four kinds of column, not two. `node` runs the payload with no runner at all and
// `harness` adds only what a runner must do — register callbacks, call them, compare with
// the same equality implementation civetan uses. Comparing two runners says which is
// ahead; comparing both against the work says how much room is left.
//
// Shapes vary one thing at a time, and the ones that matter are swept rather than sampled
// once: a single point cannot separate what is paid once from what is paid per unit.
//
// Everything runs against a packed install in .work/project, not against this checkout.
// That is the shape a user gets, and it keeps every cache inside the sandbox — clearing
// one here must not touch the caches this repository's own test runs depend on.
//
//   node bench.mjs                    every shape
//   node bench.mjs --shape asserts    one shape
//   node bench.mjs --runs 9           more samples for the long shapes
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { availableParallelism } from "node:os"

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = dirname(HERE)
const PROJECT = join(HERE, ".work/project")

const args = process.argv.slice(2)
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1] }
const RUNS = Number(flag("runs", 5))
// Clear each runner's compile cache before every sample. Not "cold" in any wider sense:
// the OS page cache and Node's own compile cache stay as they are, so the name says which
// cache it means.
const COLD = args.includes("--cold")
const QUICK_RUNS = Number(flag("quick-runs", 15))   // short shapes are noisy; sample more
const ONLY = flag("shape", undefined)

const sh = (cmd, argv, cwd, ok = [0]) => {
  try {
    return { code: 0, out: execFileSync(cmd, argv, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }
  } catch (e) {
    const code = e.status ?? -1
    const out = String(e.stdout ?? "") + String(e.stderr ?? "")
    if (!ok.includes(code)) throw new Error(`${cmd} exited ${code}\n${out.slice(0, 700)}`)
    return { code, out }
  }
}

/** The package as a consumer gets it, with vitest beside it. Built once per session. */
const prepare = () => {
  if (existsSync(join(PROJECT, "node_modules/civetan-dance")) && !args.includes("--fresh")) return
  process.stdout.write("  packing and installing… ")
  rmSync(PROJECT, { recursive: true, force: true })
  mkdirSync(PROJECT, { recursive: true })
  sh("npm", ["run", "build"], REPO)
  const tgz = JSON.parse(sh("npm",
    ["pack", "--ignore-scripts", "--json", "--pack-destination", PROJECT], REPO).out)[0].filename
  writeFileSync(join(PROJECT, "package.json"),
    '{ "name": "bench-project", "private": true, "type": "module" }\n')
  writeFileSync(join(PROJECT, "civetconfig.json"),
    '{ "parseOptions": { "coffeeComment": true, "operators": ["should", "should_not"] } }\n')
  sh("npm", ["install", "--no-audit", "--no-fund", "--no-package-lock",
    join(PROJECT, tgz), `vitest@${JSON.parse(readFileSync(join(HERE, "package.json"), "utf8"))
      .devDependencies.vitest}`], PROJECT)
  console.log("done")
}

/** A value built at run time, so nothing can fold the comparison away before it happens. */
const FIXTURE = `export const flat = (i) => i % 97
export const deep = (i) => ({ id: i, name: "Alice", roles: ["admin", "dev"],
  at: { city: "Paris", zip: String(75000 + (i % 20)) } })
`

const SHAPES = [
  { name: "startup", files: 1, cases: 1, asserts: 1, quick: true },
  { name: "files-1", files: 1, cases: 1, asserts: 1, quick: true },
  { name: "files-100", files: 100, cases: 1, asserts: 1 },
  { name: "cases-1", files: 1, cases: 1, asserts: 1, quick: true },
  { name: "cases-100", files: 1, cases: 100, asserts: 1 },
  { name: "cases-1000", files: 1, cases: 1000, asserts: 1 },
  { name: "asserts-1", files: 1, cases: 1, asserts: 1, quick: true },
  { name: "asserts-100", files: 1, cases: 1, asserts: 100 },
  { name: "asserts-5000", files: 1, cases: 1, asserts: 5000 },
  { name: "nested", files: 1, cases: 200, asserts: 5, deep: true },
  { name: "nested-flat", files: 1, cases: 200, asserts: 5 },   // the same shape, shallow value
  // A case that awaits. Civetan puts every case through async machinery either way, so the
  // question is what awaiting inside one adds on top.
  { name: "async", files: 1, cases: 500, asserts: 1, async: true },
  // Every assertion fails. The path that renders a difference is not the path that skips
  // one, and a suite in the red spends all its time here.
  { name: "failing", files: 1, cases: 200, asserts: 1, failing: true },
]

const body = (s, make) => Array.from({ length: s.asserts }, (_, a) => make(a)).join("")
const V = (s, a) => `${s.deep ? "deep" : "flat"}(${a})`
/** What the assertion compares against: the same value, or one that cannot match. */
const W = (s, a) => (s.failing ? `${V(s, a)} + 1` : V(s, a))
const AW = (s) => (s.async ? "await " : "")

const DIALECTS = {
  node: {
    ext: ".mjs",
    write: (s, i) => `import { deepStrictEqual } from "node:assert"\n`
      + `import { flat, deep } from "../fixture.mjs"\n`
      + Array.from({ length: s.cases }, () =>
          body(s, (a) => s.failing
            ? `try { deepStrictEqual(${V(s, a)}, ${W(s, a)}) } catch {}\n`
            : `deepStrictEqual(${V(s, a)}, ${V(s, a)})\n`)).join(""),
    run: (dir) => [process.execPath, [join(dir, "all.mjs")]],
  },
  harness: {
    ext: ".mjs",
    // What a runner cannot avoid: hold the cases, call them, compare with the same
    // implementation civetan compares with. The gap to a runner is what the runner adds.
    write: (s, i) => `import { equals } from "../../node_modules/civetan-dance/dist/vendor/equals.js"\n`
      + `import { flat, deep } from "../fixture.mjs"\n`
      + `const cases = []\nconst it = (name, fn) => cases.push([name, fn])\n`
      + Array.from({ length: s.cases }, (_, c) => `it("case ${c}", ${s.async ? "async " : ""}() => {\n`
          + body(s, (a) => `  ${AW(s)}0; if (!equals(${V(s, a)}, ${W(s, a)}, [], false)) throw new Error("no")\n`)
          + "})\n").join("")
      + `for (const [, fn] of cases) { try { await fn() } catch {} }\n`,
    run: (dir) => [process.execPath, [join(dir, "all.mjs")]],
  },
  civetan: {
    ext: ".spec.civet",
    write: (s, i) => `import { describe, subject, should, eq } from "civetan-dance"\n`
      + `import { flat, deep } from "../fixture.mjs"\n\n`
      // One subject per describe, as civetan is written. `it :=` once per case would be a
      // second const of the same name.
      + `describe "file ${i}", ->\n  it := subject -> ${i}\n`
      + Array.from({ length: s.cases }, (_, c) => `  it "case ${c}", ->\n`
          + body(s, (a) => `    ${AW(s)}${V(s, a)} should eq ${W(s, a)}\n`)).join(""),
    run: (dir, mode) => [process.execPath,
      [join(PROJECT, "node_modules/civetan-dance/bin/civetan.mjs"), dir,
       "-r", "dot", "--color", "never", ...(mode === "serial" ? ["-j", "1"] : [])]],
    count: (out) => Number(/(\d+) passed/.exec(out)?.[1] ?? -1),
    failed: (out) => Number(/(\d+) failed/.exec(out)?.[1] ?? -1),
    cold: () => rmSync(join(PROJECT, "node_modules/.cache/civetan"), { recursive: true, force: true }),
  },
  vitest: {
    // TypeScript, not plain JavaScript: civetan compiles every spec, so a payload vitest
    // does not have to transform would make the cold column a comparison with nothing.
    ext: ".test.ts",
    write: (s, i) => `import { describe, it, expect } from "vitest"\n`
      + `import { flat, deep } from "../fixture.mjs"\n\n`
      + `describe("file ${i}", () => {\n`
      + Array.from({ length: s.cases }, (_, c) => `  it("case ${c}", ${s.async ? "async " : ""}() => {\n`
          + body(s, (a) => `    ${AW(s)}0; expect(${V(s, a)}).toEqual(${W(s, a)})\n`)
          + "  })\n").join("")
      + "})\n",
    run: (dir, mode) => [join(PROJECT, "node_modules/.bin/vitest"),
      ["run", "--root", dir, "--reporter", "dot",
       // vitest keeps its pool either way; this is one worker, not in-process. Civetan's
       // -j 1 has no pool at all, so the two "one worker" rows are not the same thing.
       ...(mode === "serial" ? ["--maxWorkers", "1", "--no-file-parallelism"] : [])]],
    count: (out) => Number(/Tests\s+(\d+) passed/.exec(out)?.[1] ?? -1),
    failed: (out) => Number(/Tests\s+(\d+) failed/.exec(out)?.[1] ?? -1),
    cold: (dir) => { for (const d of [".vite", ".vitest"])
      rmSync(join(dir, "node_modules", d), { recursive: true, force: true }) },
  },
}

const laid_out = (shape, kind) => {
  const d = DIALECTS[kind]
  const dir = join(PROJECT, shape.name, kind)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(PROJECT, shape.name, "fixture.mjs"), FIXTURE)
  for (let i = 0; i < shape.files; i++) writeFileSync(join(dir, `s${i}${d.ext}`), d.write(shape, i))
  if (kind === "node" || kind === "harness") {
    writeFileSync(join(dir, "all.mjs"),
      Array.from({ length: shape.files }, (_, i) => `import "./s${i}.mjs"\n`).join(""))
  }
  if (kind === "vitest") {
    writeFileSync(join(dir, "package.json"), '{ "name": "w", "private": true, "type": "module" }\n')
  }
  return dir
}

/** A row nobody checked is a row that can be fast for the wrong reason. */
const verified = (shape, kind, dir, mode) => {
  const d = DIALECTS[kind]
  const [cmd, argv] = d.run(dir, mode)
  // A shape whose assertions all fail exits non-zero, and that is the right answer for it.
  const r = sh(cmd, argv, dir, shape.failing ? [0, 1] : [0])
  if (!d.count) return true
  const want = shape.files * shape.cases
  const got = shape.failing ? d.failed(r.out) : d.count(r.out)
  if (got !== want) throw new Error(`${kind} ran ${got} cases, expected ${want}`)
  return true
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

const timed = (shape, kind, mode, cold) => {
  const d = DIALECTS[kind]
  const dir = laid_out(shape, kind)
  verified(shape, kind, dir, mode)
  const [cmd, argv] = d.run(dir, mode)
  const n = shape.quick ? QUICK_RUNS : RUNS
  const samples = []
  for (let i = 0; i <= n; i++) {
    if (cold) d.cold?.(dir)
    const began = process.hrtime.bigint()
    sh(cmd, argv, dir, shape.failing ? [0, 1] : [0])
    const ms = Number(process.hrtime.bigint() - began) / 1e6
    if (i > 0) samples.push(ms)
  }
  return { ms: median(samples), lo: Math.min(...samples), hi: Math.max(...samples), n }
}

const COLUMNS = [
  { kind: "node", mode: "-", label: "node" },
  { kind: "harness", mode: "-", label: "harness" },
  { kind: "civetan", mode: "serial", label: "civetan -j1" },
  { kind: "civetan", mode: "default", label: "civetan" },
  { kind: "vitest", mode: "serial", label: "vitest w1" },
  { kind: "vitest", mode: "default", label: "vitest" },
]

prepare()
console.log(`\n  Node ${process.version}, ${availableParallelism()} cpus.`
  + ` Median of ${RUNS} (short shapes ${QUICK_RUNS}) after one warm-up.`
  + `${COLD ? " Compile caches cleared before every sample." : " Compile caches warm."}\n`)
console.log("  " + "shape".padEnd(13) + COLUMNS.map((c) => c.label.padStart(13)).join(""))
for (const shape of SHAPES) {
  if (ONLY && !shape.name.startsWith(ONLY)) continue
  // Randomised so a warming CPU does not favour whichever column always goes first.
  const order = [...COLUMNS.keys()].sort(() => Math.random() - 0.5)
  const row = new Array(COLUMNS.length)
  for (const i of order) {
    const c = COLUMNS[i]
    try { row[i] = timed(shape, c.kind, c.mode, COLD) }
    catch (e) { row[i] = null; console.error(`    ! ${shape.name} ${c.label}: ${e.message.split("\n")[0]}`) }
  }
  console.log("  " + shape.name.padEnd(13)
    + row.map((r) => (r ? `${r.ms.toFixed(0)}ms` : "—").padStart(13)).join(""))
}
console.log("")
