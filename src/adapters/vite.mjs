import { createServer as createHttpServer } from "node:http"
import { isAbsolute, resolve } from "node:path"
import { compile_civet } from "../civet.mjs"
import { close_all, once } from "./once.mjs"
import { from_project } from "./package-entry.mjs"

// civetan is external to this graph, so every .civet file here uses the project's dialect.
const civet_plugin = () => ({
  name: "civetan:civet",
  enforce: "pre",
  async transform(source, id) {
    const path = id.replace(/[?#].*$/, "")
    if (asked_about(id) !== null || !path.endsWith(".civet")) return
    const { code, map } = await compile_civet({ path, source, dialect: "project" })
    return { code, map: map.json() }
  },
})

// Resolve bare specifiers from the importing spec, not from the project root. A reserved
// query turns the spec into a probe module; paths containing a literal "?" are unsupported.
const PROBE = "civetan-probe"
const asked_about = (id) => {
  const at = id.indexOf("?")
  return at < 0 ? null : new URLSearchParams(id.slice(at + 1)).get(PROBE)
}
// Return the namespace object so default exports and live bindings are preserved.
const NAMESPACE = "__civetan_namespace"
const passthrough = () => ({
  name: "civetan:import",
  enforce: "pre",
  resolveId(id) {
    if (asked_about(id) !== null) return id
  },
  load(id) {
    const of = asked_about(id)
    if (of === null) return
    const name = JSON.stringify(of)
    return `import * as ns from ${name}\nexport { ns as ${NAMESPACE} }`
  },
})

/** Use the target project's JSX transform: Oxc on current Vite, esbuild on older versions. */
const jsx_transform = (vite) => {
  if (vite.transformWithOxc) {
    return (code, path) => vite.transformWithOxc(code, `${path}.tsx`, { lang: "tsx" })
  }
  return (code, path) =>
    vite.transformWithEsbuild(code, `${path}.tsx`, { loader: "tsx", jsx: "automatic" })
}

const civet_jsx_plugin = (transform) => ({
  name: "civetan:civet-jsx",
  enforce: "pre",
  async transform(code, id) {
    const path = id.replace(/[?#].*$/, "")
    if (asked_about(id) !== null || !path.endsWith(".civet")) return
    return transform(code, path)
  },
})

/** What `importModule` is handed: an entry as itself, a name as a question asked from `from`. */
const to_load = (specifier, from) => isAbsolute(specifier) ? specifier
  : `${from}?${PROBE}=${encodeURIComponent(specifier)}`

/** An entry answers as itself; a probe answers with the namespace it was asked to fetch. */
const imported = (specifier, loaded) =>
  isAbsolute(specifier) ? loaded : loaded[NAMESPACE]

export const apiVersion = 1

// Vite owns this graph, so this adapter does not use host.resolveNative.
export const create_vite_adapter = async ({ project }) => {
  const root = resolve(project)
  // Vite 5 starts a standalone HMR socket even in middleware mode with hmr:false.
  // Giving it an unlistened server keeps the plugin API intact without opening a port.
  const hmr_server = createHttpServer()
  const vite = await import(from_project(root, "vite"))
  let server
  let runner
  try {
    server = await vite.createServer({
      root,
      appType: "custom",
      logLevel: "error",
      mode: "test",
      define: { "import.meta.env.TEST": "true" },
      resolve: { dedupe: ["react", "react-dom"] },
      ssr: { external: ["civetan-dance"] },
      server: { middlewareMode: true, hmr: { server: hmr_server } },
      plugins: [passthrough(), civet_plugin(), civet_jsx_plugin(jsx_transform(vite))],
    })

    // Resolve and load on the SSR graph. The default plugin container can select a browser
    // export while ssrLoadModule loads the Node export.
    const ssr = server.environments?.ssr
    const runnable = Boolean(vite.createServerModuleRunner)
    // Both Environment API pieces are required; a partial implementation is ambiguous.
    if (Boolean(ssr) !== runnable) {
      throw new Error(
        `the project's Vite (${vite.version ?? "unknown version"}) has`
        + ` ${ssr ? "an ssr environment but no createServerModuleRunner"
                 : "createServerModuleRunner but no ssr environment"}.`
        + " The adapter cannot tell which module graph the specs belong to")
    }
    if (ssr && runnable) {
      // The module runner and ssrLoadModule have separate registries; use only the runner.
      runner = vite.createServerModuleRunner(ssr, { hmr: false })
      return {
        resolveModule: async (specifier, from) => isAbsolute(specifier) ? specifier
          : (await ssr.pluginContainer.resolveId(specifier, from))?.id ?? null,
        importModule: async (specifier, from) =>
          imported(specifier, await runner.import(to_load(specifier, from))),
        // The runtime contract requires idempotence and attempts both closers on failure.
        close: once(close_all(() => runner.close(), () => server.close())),
      }
    }

    // Vite 5: one container for both graphs, and which one it answers for is an argument.
    return {
      // Resolve separately so a missing module is distinct from a load failure.
      resolveModule: async (specifier, from) => isAbsolute(specifier) ? specifier
        : (await server.pluginContainer.resolveId(specifier, from, { ssr: true }))?.id ?? null,
      importModule: async (specifier, from) =>
        imported(specifier, await server.ssrLoadModule(to_load(specifier, from))),
      close: once(close_all(() => server.close())),
    }
  } catch (error) {
    // Release anything acquired before initialization failed.
    try {
      await close_all(() => runner?.close(), () => server?.close())()
    } catch (close_error) {
      throw new AggregateError([error, close_error], "Vite adapter initialization and cleanup failed")
    }
    throw error
  }
}
