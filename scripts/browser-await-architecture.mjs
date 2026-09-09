import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { basename, dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
export const CANONICAL_AWAITABLE_METHODS = Object.freeze({
  BrowserDriver: new Set(["start_run"]),
  BrowserRunDriver: new Set(["start_attempt", "invalidate", "close"]),
  BrowserAttemptDriver: new Set([
    "resolve", "act", "mutate", "assert", "read", "read_resource", "screenshot", "arm",
    "arm_capture", "arm_dialog", "collect_artifacts", "close",
  ]),
  ArmedObserver: new Set(["wait", "freeze", "dispose"]),
  ArmedCapture: new Set(["wait", "dispose"]),
  ArmedDialog: new Set(["wait", "respond", "verify_single", "dispose"]),
  ComputedBrowserRuntime: new Set(["read_resource", "screenshot", "attach"]),
  RawBrowserRuntime: new Set(["resolve", "screenshot"]),
  BrowserArtifactSink: new Set(["write", "discard"]),
})
export const CANONICAL_INTERFACES = new Set(Object.keys(CANONICAL_AWAITABLE_METHODS))
const DRIVER_BOUNDARIES = new Set([
  "await_owned", "await_delegated_assertion", "start_owned_call",
  "start_owned_child_call",
  "await_owned_allocation", "create_shared_allocation", "register_transferred_owner",
  "start_owned_resource_cleanup", "defer", "dispose_after",
])
const NATIVE_BOUNDARIES = new Set(["own_native_call"])
const PROMISE_AGGREGATORS = new Set(["all", "allSettled", "race", "any"])
const BOUNDARY_MODULES = new Set([
  "execution.ts", "execution.d.ts", "browser-executor.ts", "browser-executor.d.ts",
  "browser-playwright.ts", "browser-playwright.d.ts",
])

const unalias = (checker, symbol) => {
  let current = symbol
  const seen = new Set()
  while (current && (current.flags & ts.SymbolFlags.Alias) && !seen.has(current)) {
    seen.add(current)
    current = checker.getAliasedSymbol(current)
  }
  return current
}

const declarationOwner = (declaration) => {
  let node = declaration
  while (node) {
    if (ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)) return node.name?.text
    node = node.parent
  }
}

const declarationFile = (declaration) => declaration?.getSourceFile().fileName.replaceAll("\\", "/")
const inCanonicalDriverModule = (declaration) =>
  /\/(?:browser-driver)(?:\.d)?\.ts$/.test(declarationFile(declaration) ?? "")
const inPlaywrightDeclarations = (declaration) =>
  /\/node_modules\/playwright-core\/types\/(?:types|structs)\.d\.ts$/.test(
    declarationFile(declaration) ?? "",
  )

const typeContainsAwaitable = (checker, type) => {
  const members = type.isUnionOrIntersection() ? type.types : [type]
  return members.some((member) => checker.getPromisedTypeOfPromise(member)
    || checker.getPropertyOfType(member, "then") !== undefined)
}

const callIdentity = (checker, call) => {
  const signature = checker.getResolvedSignature(call)
  const declaration = signature?.declaration
  if (!signature || !declaration) return undefined
  const owner = declarationOwner(declaration)
  const file = declarationFile(declaration) ?? ""
  const fixtureInterface = owner && CANONICAL_INTERFACES.has(owner)
    && file.includes("/spec/.fixtures/browser-phase-b/")
  const property = unalias(checker, checker.getSymbolAtLocation(call.expression))
  const name = property?.getName() ?? declaration.name?.getText() ?? "call"
  const canonical = owner && CANONICAL_AWAITABLE_METHODS[owner]?.has(name)
    && (inCanonicalDriverModule(declaration) || fixtureInterface)
  const awaitable = typeContainsAwaitable(checker, checker.getReturnTypeOfSignature(signature))
  const native = inPlaywrightDeclarations(declaration) && awaitable
  if (!canonical && !native) return undefined
  return {
    kind: canonical ? "driver" : "native", owner: owner ?? "Playwright", name,
    ownershipBearingFacade: owner === "ComputedBrowserRuntime",
  }
}

const skipTransparent = (node) => {
  let current = node
  while (current.parent && (
    ts.isParenthesizedExpression(current.parent)
    || ts.isAsExpression(current.parent)
    || ts.isTypeAssertionExpression(current.parent)
    || ts.isNonNullExpression(current.parent)
  )) current = current.parent
  return current
}

const unwrapTransparent = (node) => {
  let current = node
  while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current)
    || ts.isTypeAssertionExpression(current) || ts.isNonNullExpression(current)) {
    current = current.expression
  }
  return current
}

const boundaryIdentity = (checker, call) => {
  const symbol = unalias(checker, checker.getSymbolAtLocation(call.expression))
  const declarations = symbol?.declarations ?? []
  if (!declarations.length) return undefined
  const declaration = declarations.find((entry) =>
    BOUNDARY_MODULES.has(basename(declarationFile(entry))))
  if (!declaration) return undefined
  const name = symbol.getName()
  if (DRIVER_BOUNDARIES.has(name)) return { kind: "driver", name }
  if (NATIVE_BOUNDARIES.has(name)) return { kind: "native", name }
}

const exactProducerBoundary = (checker, workCall) => {
  let child = skipTransparent(workCall)
  const producer = child.parent
  if (!producer || !ts.isArrowFunction(producer) || producer.parameters.length !== 0) return undefined
  if (skipTransparent(producer.body) !== child) return undefined
  child = skipTransparent(producer)
  const boundary = child.parent
  if (!boundary || !ts.isCallExpression(boundary)) return undefined
  if (!boundary.arguments.some((argument) => skipTransparent(argument) === child)) return undefined
  return boundaryIdentity(checker, boundary)
}

const pointFor = (source, node) => {
  const point = source.getLineAndCharacterOfPosition(node.getStart(source))
  return { file: source.fileName, line: point.line + 1, column: point.character + 1 }
}

const promisePlumbing = (checker, call) => {
  const expression = unwrapTransparent(call.expression)
  if (!ts.isPropertyAccessExpression(expression)) return false
  if (ts.isIdentifier(expression.expression) && expression.expression.text === "Promise") {
    return PROMISE_AGGREGATORS.has(expression.name.text)
      || expression.name.text === "resolve" || expression.name.text === "reject"
  }
  return ["then", "catch", "finally"].includes(expression.name.text)
    && checker.getPropertyOfType(checker.getTypeAtLocation(expression.expression), "then") !== undefined
}

const producerOf = (checker, call) => {
  if (!boundaryIdentity(checker, call)) return undefined
  for (const argument of call.arguments) {
    const producer = unwrapTransparent(argument)
    if (ts.isArrowFunction(producer) && producer.parameters.length === 0) return producer
  }
}

const implementationOf = (checker, call, inspectedFiles) => {
  const signature = checker.getResolvedSignature(call)
  const symbol = unalias(checker, checker.getSymbolAtLocation(call.expression))
  const declarations = [signature?.declaration, ...(symbol?.declarations ?? [])].filter(Boolean)
  return declarations.find((declaration) => declaration.body
    && inspectedFiles.has(declaration.getSourceFile().fileName))
}

const mayReturnUntrackedWork = (checker, call) => {
  const type = checker.getTypeAtLocation(call)
  if (typeContainsAwaitable(checker, type)) return true
  const signature = checker.getResolvedSignature(call)
  if (!signature) return Boolean(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
  const declared = signature.declaration?.type
    ? checker.getTypeFromTypeNode(signature.declaration.type)
    : checker.getReturnTypeOfSignature(signature)
  if (typeContainsAwaitable(checker, declared)) return true
  return Boolean(declared.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
}

const architectureWaiver = (source, node) => {
  const point = source.getLineAndCharacterOfPosition(node.getStart(source))
  const start = source.getPositionOfLineAndCharacter(Math.max(0, point.line - 2), 0)
  const leading = source.text.slice(start, node.getStart(source))
  const matches = [...leading.matchAll(/architecture: opaque-owned-producer ([^\r\n]+)/g)]
  return matches.at(-1)?.[1]?.trim()
}

const trustedSynchronousBuiltin = (checker, call) => {
  const signature = checker.getResolvedSignature(call)
  const declaration = signature?.declaration
  const file = declarationFile(declaration) ?? ""
  return /\/node_modules\/typescript\/lib\/lib\.[^/]+\.d\.ts$/.test(file)
    && signature && !typeContainsAwaitable(checker, checker.getReturnTypeOfSignature(signature))
}

export function list_browser_architecture_waivers() {
  const waivers = []
  for (const name of readdirSync(resolve(ROOT, "src")).filter((entry) => entry.endsWith(".civet")).sort()) {
    const source = readFileSync(resolve(ROOT, "src", name), "utf8")
    for (const [index, line] of source.split(/\r?\n/).entries()) {
      const reason = line.match(/architecture: opaque-owned-producer (.+)$/)?.[1]?.trim()
      if (reason) waivers.push({ file: `src/${name}`, line: index + 1, reason })
    }
  }
  return waivers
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
    types: ["node"],
    typeRoots: [resolve(ROOT, "node_modules/@types")],
    baseUrl: ROOT,
    paths: { "*": [resolve(ROOT, "node_modules/*")] },
  }
  const host = ts.createCompilerHost(options)
  host.resolveModuleNames = (names, containing) => names.map((name) => {
    if (name.startsWith(".")) {
      const requested = resolve(dirname(containing), name)
      const candidate = requested.endsWith(".js") ? requested.replace(/\.js$/, ".ts") : requested
      if (existsSync(candidate)) return { resolvedFileName: candidate, extension: ts.Extension.Ts }
      const declaration = resolve(ROOT, "dist", basename(requested).replace(/\.js$/, ".d.ts"))
      if (existsSync(declaration)) return { resolvedFileName: declaration, extension: ts.Extension.Dts }
    }
    return ts.resolveModuleName(
      name, resolve(ROOT, "src/__architecture__.ts"), options, ts.sys,
    ).resolvedModule
  })
  const program = ts.createProgram({ rootNames: roots, options, host })
  const checker = program.getTypeChecker()
  const findings = []
  const rootSet = new Set(roots)
  const inspectedSources = program.getSourceFiles().filter((source) =>
    rootSet.has(source.fileName) || (!source.isDeclarationFile
      && !source.fileName.replaceAll("\\", "/").includes("/node_modules/")))
  const inspectedFiles = new Set(inspectedSources.map((source) => source.fileName))
  const opaqueCalls = new Set()

  const inspectProducer = (producer, boundary) => {
    const followed = new Set()
    const inspectBody = (node, root = false) => {
      if (!root && ts.isFunctionLike(node)) return
      if (ts.isCallExpression(node)) {
        const nestedBoundary = boundaryIdentity(checker, node)
        if (nestedBoundary) return
        const identity = callIdentity(checker, node)
        if (!identity && !promisePlumbing(checker, node)) {
          const implementation = implementationOf(checker, node, inspectedFiles)
          if (implementation) {
            if (!followed.has(implementation)) {
              followed.add(implementation)
              inspectBody(implementation.body, true)
            }
          } else if (!trustedSynchronousBuiltin(checker, node)
            && mayReturnUntrackedWork(checker, node) && !opaqueCalls.has(node)
            && !architectureWaiver(node.getSourceFile(), node)) {
            opaqueCalls.add(node)
            const source = node.getSourceFile()
            findings.push({
              ...pointFor(source, node),
              message: `${node.getText(source)} inside ${boundary.name}'s producer cannot prove where its asynchronous work starts`,
            })
          }
        }
      }
      ts.forEachChild(node, (child) => inspectBody(child, false))
    }
    followed.add(producer)
    inspectBody(producer.body, true)
  }

  for (const source of inspectedSources) {
    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const identity = callIdentity(checker, node)
        if (identity) {
          const boundary = exactProducerBoundary(checker, node)
          if (!identity.ownershipBearingFacade && (!boundary || boundary.kind !== identity.kind)) findings.push({
            ...pointFor(source, node),
            message: `${identity.owner}.${identity.name} must be the complete zero-argument producer of its canonical owned deadline boundary (${identity.kind})`,
          })
        }
        const boundary = boundaryIdentity(checker, node)
        const producer = boundary && producerOf(checker, node)
        if (producer) inspectProducer(producer, boundary)
      }
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        const argument = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression
        const symbol = argument && unalias(checker, checker.getSymbolAtLocation(argument))
        if ((symbol?.getName() === "answer" || symbol?.getName() === "stopped")
          && symbol.declarations?.some((declaration) =>
            declarationOwner(declaration) === "OwnedCall" && (
              /\/(?:execution)(?:\.d)?\.ts$/.test(declarationFile(declaration) ?? "")
              || (declarationFile(declaration) ?? "").includes("/spec/.fixtures/browser-phase-b/")
            ))) {
          const ownModule = /\/execution\.ts$/.test(source.fileName.replaceAll("\\", "/"))
          if (!ownModule) findings.push({
            ...pointFor(source, node),
            message: `OwnedCall.${symbol.getName()} may be read only by the ownership capsule`,
          })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return findings
}

export function inspect_browser_production_architecture(options = {}) {
  const work = mkdtempSync(resolve(tmpdir(), "civetan-browser-await-"))
  try {
    const names = readdirSync(resolve(ROOT, "src")).filter((name) => name.endsWith(".civet")).sort()
    let sources = names.map((name) => resolve(ROOT, "src", name))
    if (options.injection) {
      const { file, after, code } = options.injection
      if (!names.includes(file)) throw new Error(`architecture injection names no src file: ${file}`)
      const sourceWork = resolve(work, "src")
      mkdirSync(sourceWork)
      sources = names.map((name) => {
        const from = resolve(ROOT, "src", name)
        const to = resolve(sourceWork, name)
        let source = readFileSync(from, "utf8")
        if (name === file) {
          const first = source.indexOf(after)
          if (first < 0 || source.indexOf(after, first + after.length) >= 0) {
            throw new Error(`architecture injection marker must occur exactly once in src/${file}`)
          }
          source = `${source.slice(0, first + after.length)}\n${code}${source.slice(first + after.length)}`
        }
        writeFileSync(to, source)
        return to
      })
    }
    const cli = resolve(ROOT, "node_modules/@danielx/civet/dist/civet")
    execFileSync(process.execPath, [
      cli, "--civet", "rewriteCivetImports=.js", "--civet", "rewriteTsImports=true",
      "-c", ...sources, "-o", resolve(work, ".ts"),
    ], { cwd: ROOT, stdio: "ignore" })
    return inspect_browser_await_files(names.map((name) =>
      resolve(work, name.replace(/\.civet$/, ".ts"))))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const main = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (main) {
  const requested = process.argv.slice(2)
  if (requested.length === 1 && requested[0] === "--list-waivers") {
    for (const waiver of list_browser_architecture_waivers()) {
      console.log(`${waiver.file}:${waiver.line}: ${waiver.reason}`)
    }
    process.exit(0)
  }
  const findings = requested.length
    ? inspect_browser_await_files(requested)
    : inspect_browser_production_architecture()
  for (const finding of findings) {
    console.log(`${relative(ROOT, finding.file)}:${finding.line}:${finding.column}: ${finding.message}`)
  }
  if (findings.length) process.exitCode = 1
}
