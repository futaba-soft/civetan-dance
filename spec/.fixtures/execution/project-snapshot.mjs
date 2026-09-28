import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { set_case, flush_snapshots, match_snapshot, recording_for } from "../../../dist/snapshot.js"

const dir = mkdtempSync(join(tmpdir(), "civetan-project-snapshot-"))
const file = join(dir, "a.spec.civet")
try {
  set_case(file, ["same"], undefined, "desktop")
  await match_snapshot.test("desktop")
  set_case(file, ["same"], undefined, "mobile")
  await match_snapshot.test("mobile")
  const owner = recording_for()
  await flush_snapshots([file])
  const text = readFileSync(join(dir, "__snapshots__", "a.spec.civet.snap"), "utf8")
  console.log(JSON.stringify({ keys: text.match(/^=== .*/gm), owner }))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
