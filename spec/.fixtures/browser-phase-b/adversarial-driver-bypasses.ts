interface BrowserAttemptDriver {
  resolve(target: unknown): Promise<unknown>
  read(query: unknown): Promise<unknown>
}

interface RawBrowserRuntime {
  screenshot(): Promise<Uint8Array>
}

interface BrowserArtifactSink {
  write(value: unknown): Promise<unknown>
}

interface OwnedCall<T> {
  readonly answer: Promise<T>
  readonly stopped: Promise<void>
}

declare function start_owned_call<T>(producer: () => Promise<T>): OwnedCall<T>

export const element_access = (driver: BrowserAttemptDriver) => driver["resolve"]({})

export const extracted_method = (driver: BrowserAttemptDriver) => {
  const resolve = driver.resolve
  return resolve({})
}

export const bound_method = (driver: BrowserAttemptDriver) => {
  const resolve = driver.resolve.bind(driver)
  return resolve({})
}

export const raw_store = (driver: BrowserAttemptDriver) => {
  const work = driver.read({})
  return work
}

export const raw_runtime_bypass = (runtime: RawBrowserRuntime) => runtime.screenshot()
export const artifact_sink_bypass = (sink: BrowserArtifactSink) => sink.write({})

export const fake_boundary_name = (driver: BrowserAttemptDriver) =>
  start_owned_call(() => driver.resolve({}))

export const reads_capsule_fields = (call: OwnedCall<unknown>) =>
  Promise.all([call.answer, call.stopped])
