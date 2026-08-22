export const apiVersion = 1
// It forgets close. Finding that out only after running it is too late
export default async ({ host }) => ({
  resolveModule: (s, f) => host.resolveNative(s, f),
  importModule: (s, f) => host.importNative(s, f),
})
