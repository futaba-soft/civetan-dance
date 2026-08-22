export default async ({ host }) => ({
  resolveModule: (s, f) => host.resolveNative(s, f),
  importModule: (s, f) => host.importNative(s, f),
  close: async () => {},
})
