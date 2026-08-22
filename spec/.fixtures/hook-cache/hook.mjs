// A loader hook of the shape tsx installs: registered from outside civetan, asked about
// every module after civetan has had its say, and answering with text of its own.
const MARK = "__HOOK_VALUE__"

export const load = async (url, context, next) => {
  const result = await next(url, context)
  const text = typeof result.source === "string" ? result.source
    : result.source == null ? undefined
    : Buffer.from(result.source).toString("utf8")
  if (text === undefined || !text.includes(MARK)) return result
  // From the environment, so one fixture can say two different things and a warm run has
  // to show which one it was told this time.
  const value = process.env.CIVETAN_HOOK_VALUE ?? ""
  return { ...result, source: text.replaceAll(MARK, JSON.stringify(value)) }
}
