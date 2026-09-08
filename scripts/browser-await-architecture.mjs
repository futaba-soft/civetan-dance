import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { basename, dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const PLAYWRIGHT_STUB = resolve(
  ROOT, "spec/.fixtures/browser-phase-b/playwright-architecture.d.ts",
)
const CANONICAL_INTERFACES = new Set([
  "BrowserDriver", "BrowserRunDriver", "BrowserAttemptDriver", "ArmedObserver",
  "ArmedCapture", "ArmedDialog", "ComputedState",
  "Browser", "BrowserContext", "BrowserType", "Page", "Frame", "Locator",
  "APIRequestContext", "Route", "Clock", "Tracing", "Download", "Response",
])
const OWNED_BOUNDARIES = new Set([
  "await_owned", "await_delegated_assertion", "await_owned_call", "start_owned_call", "await_owned_allocation",
  "create_shared_allocation", "register_transferred_owner", "start_owned_resource_cleanup",
  "own_native_call",
])

const enclosingInterface = (declaration) => {
  let node = declaration
  while (node) {
    if (ts.isInterfaceDeclaration(node)) return node.name.text
    node = node.parent
  }
}

const calledName = (expression) => {
  if (ts.isIdentifier(expression)) return expression.text
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text
}

const isInsideOwnedBoundary = (call) => {
  let child = call
  let parent = call.parent
  while (parent && !ts.isSourceFile(parent)) {
    if (ts.isCallExpression(parent) && parent.arguments.some((argument) =>
      argument === child || argument.pos <= call.pos && call.end <= argument.end)) {
      if (OWNED_BOUNDARIES.has(calledName(parent.expression))) return true
    }
    child = parent
    parent = parent.parent
  }
  return false
}

export function inspect_browser_await_files(files) {
  const roots = files.map((file) => resolve(ROOT, file))
  const options = {
    strict: true,
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  }
  const host = ts.createCompilerHost(options)
  host.resolveModuleNames = (names, containing) => names.map((name) => {
    if (name === "playwright" || name === "playwright/test") {
      return { resolvedFileName: PLAYWRIGHT_STUB, extension: ts.Extension.Dts }
    }
    if (!name.startsWith(".")) return undefined
    const requested = resolve(dirname(containing), name)
    const candidate = requested.endsWith(".js")
      ? requested.replace(/\.js$/, ".ts")
      : requested
    if (existsSync(candidate))
      return { resolvedFileName: candidate, extension: ts.Extension.Ts }
    const declaration = resolve(ROOT, "dist", basename(requested).replace(/\.js$/, ".d.ts"))
    if (!existsSync(declaration)) return undefined
    return { resolvedFileName: declaration, extension: ts.Extension.Dts }
  })
  const program = ts.createProgram({
    rootNames: roots,
    options,
    host,
  })
  const checker = program.getTypeChecker()
  const findings = []
  for (const source of program.getSourceFiles()) {
    if (!roots.includes(source.fileName)) continue
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const signature = checker.getResolvedSignature(node)
        const declaration = signature?.declaration
        const owner = declaration && enclosingInterface(declaration)
        const awaited = signature && checker.getPromisedTypeOfPromise(
          checker.getReturnTypeOfSignature(signature)
        )
        if (awaited && owner && CANONICAL_INTERFACES.has(owner) && !isInsideOwnedBoundary(node)) {
          const point = source.getLineAndCharacterOfPosition(node.getStart(source))
          findings.push({
            file: source.fileName,
            line: point.line + 1,
            column: point.character + 1,
            message: `${owner}.${node.expression.name.text} must be the direct input of an owned deadline boundary`,
          })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return findings
}

export function inspect_browser_production_architecture() {
  const work = mkdtempSync(resolve(tmpdir(), "civetan-browser-await-"))
  try {
    const names = readdirSync(resolve(ROOT, "src"))
      .filter((name) => name.endsWith(".civet"))
      .sort()
    const boundaryNames = names.filter((name) => [
      "browser-driver.civet",
      "browser-executor.civet",
      "browser-fake.civet",
      "browser-playwright.civet",
    ].includes(name))
    const sources = boundaryNames.map((name) => resolve(ROOT, "src", name))
    const cli = resolve(ROOT, "node_modules/@danielx/civet/dist/civet")
    execFileSync(process.execPath, [
      cli, "--civet", "rewriteCivetImports=.js", "--civet", "rewriteTsImports=true",
      "-c", ...sources, "-o", resolve(work, ".ts"),
    ], { cwd: ROOT, stdio: "ignore" })
    return inspect_browser_await_files(boundaryNames.map((name) =>
      resolve(work, name.replace(/\.civet$/, ".ts"))))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
