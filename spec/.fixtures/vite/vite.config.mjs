import { fileURLToPath } from "node:url"
import { appendFileSync, writeFileSync } from "node:fs"
import { defineConfig } from "vite"

const here = fileURLToPath(new URL(".", import.meta.url))

export default defineConfig({
  plugins: [{
    name: "fixture:close-marker",
    // buildStart runs once per build. Vite 5 calls it before createServer() returns, so
    // if the adapter calls it again, this plugin acquires two resources here
    buildStart() {
      appendFileSync(new URL("build-started", import.meta.url), "x")
    },
    closeBundle() {
      writeFileSync(new URL("adapter-closed", import.meta.url), "closed")
    },
  }],
  resolve: {
    alias: [
      { find: "@", replacement: here },
      { find: "react/jsx-dev-runtime", replacement: `${here}jsx-dev-runtime.mjs` },
      { find: "react/jsx-runtime", replacement: `${here}jsx-runtime.mjs` },
      { find: "react", replacement: `${here}react-runtime.mjs` },
    ],
  },
})
