// Writes the model each run filled, once the run has settled every owner. A worker writes its
// own, so each process gets a file of its own.
import { writeFileSync } from 'node:fs'
import { run_model } from '../../dist/index.js'
export default () => () => {
  writeFileSync(`model-${process.pid}.json`, JSON.stringify(run_model() ?? null))
}
