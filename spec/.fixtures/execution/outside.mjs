import { current_execution, execution_if_any } from "../../../dist/execution.js"

let message = "did not throw"
try {
  current_execution("click")
} catch (error) {
  message = error.message
}
process.stdout.write(JSON.stringify({ message, any: execution_if_any() !== undefined }))
