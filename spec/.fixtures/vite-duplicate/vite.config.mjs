import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"

const here = fileURLToPath(new URL(".", import.meta.url))

export default defineConfig({
  resolve: { alias: [{ find: "civetan-dance", replacement: `${here}stub.mjs` }] },
})
