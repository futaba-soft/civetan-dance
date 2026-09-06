import { appendFileSync } from "node:fs"
import { createServer } from "node:http"

const port = Number(process.argv[2])
const log = process.argv[3]
appendFileSync(log, `spawn ${process.pid}\n`)

const server = createServer((_request, response) => {
  appendFileSync(log, "request\n")
  response.end("ready")
})

server.listen(port, "127.0.0.1", () => appendFileSync(log, "listen\n"))
process.on("SIGTERM", () => {
  appendFileSync(log, "stop\n")
  server.close(() => process.exit(0))
})
