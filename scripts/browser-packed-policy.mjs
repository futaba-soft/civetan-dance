export const BROWSER_PACKED_POLICY = Object.freeze({
  documentedEntries: Object.freeze(["civetan-dance", "civetan-dance/browser"]),
  node10TypeOnlyDeepImport: Object.freeze({
    resolution: "may-resolve",
    support: "unsupported",
  }),
})

export const render_browser_packed_policy = (supported) => {
  const { documentedEntries: entries, node10TypeOnlyDeepImport: node10 } = BROWSER_PACKED_POLICY
  if (node10.resolution !== "may-resolve" || node10.support !== "unsupported")
    throw new Error("unknown node10 type-only deep-import policy")
  return `Supported Node.js versions are exactly \`${supported}\`, as declared by
\`package.json#engines\`. The documented package entry points are \`${entries[0]}\` and
\`${entries[1]}\`; use their documented global type entries only when enabling the
corresponding global API. Other package paths are unsupported implementation details.

With \`moduleResolution: node10\`, a type-only deep import may resolve even though the package
\`exports\` map does not expose it. Such deep imports remain unsupported. This is a known
limitation of that resolver mode, not an additional public entry point.`
}
