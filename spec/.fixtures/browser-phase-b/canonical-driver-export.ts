export interface BrowserAttemptDriver {
  resolve(target: unknown): Promise<unknown>
}
