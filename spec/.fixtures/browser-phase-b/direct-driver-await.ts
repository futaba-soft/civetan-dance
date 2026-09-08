interface BrowserAttemptDriver {
  resolve(target: unknown): Promise<unknown>
}

export async function violates_owned_boundary(driver: BrowserAttemptDriver): Promise<unknown> {
  return await driver.resolve({})
}
