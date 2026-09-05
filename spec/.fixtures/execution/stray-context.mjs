import { subject, should, eq, run, reset } from "../../../dist/index.js"
import { current_execution } from "../../../dist/execution.js"

const quiet = { on() {} }
let firstExecution
let nextExecution
let lateSawOld = false
let lateSawNext = false

const timed = subject(async () => {
  firstExecution = current_execution("timed case")
  await new Promise((resolve) => setTimeout(resolve, 20))
  const late = current_execution("late timed work")
  lateSawOld = late === firstExecution
  lateSawNext = late === nextExecution
  return true
})
should(timed, eq(true))
await run({ timeout: 5, reporter: quiet })

reset()

const next = subject(async () => {
  nextExecution = current_execution("next case")
  await new Promise((resolve) => setTimeout(resolve, 35))
  return true
})
should(next, eq(true))
await run({ timeout: 100, reporter: quiet })

process.stdout.write(JSON.stringify({ lateSawOld, lateSawNext }))
