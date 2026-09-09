export const packed_diagnostic_expectations = (source) => {
  const lines = source.split("\n")
  const directive_count = lines.filter((line) => line.includes("@ts-expect-error")).length
  const expectations = lines.flatMap((line, index) => {
    const match = line.match(/@ts-expect-error\s+(TS\d+):\s+(.+)$/)
    return match ? [{
      directive: index + 1,
      line: index + 2,
      code: Number(match[1].slice(2)),
      reasons: match[2].split(/\s+\|\s+/),
    }] : []
  })
  if (expectations.length !== directive_count)
    throw new Error("[S2-F3-DIAGNOSTIC-ORACLE] every @ts-expect-error needs code and reason identity")
  return expectations
}

export const packed_diagnostic_matches = (want, actual) =>
  actual.length === 1 &&
  actual[0].line === want.line &&
  actual[0].code === want.code &&
  want.reasons.length > 0 &&
  want.reasons.every((reason) => actual[0].message.includes(reason))
