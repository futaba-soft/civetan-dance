interface BrowserAttemptDriver {
  resolve(target: unknown): Promise<unknown>
  read(query: unknown): Promise<unknown>
}

declare function await_owned<T>(producer: () => Promise<T>): Promise<T>

export async function aggregate_bypass(driver: BrowserAttemptDriver): Promise<unknown> {
  return await await_owned(() => Promise.all([
    driver.resolve({}),
    driver.read({}),
  ]))
}
