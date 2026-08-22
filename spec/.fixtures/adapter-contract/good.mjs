// The smallest adapter that follows the contract. It only needs the two capabilities host provides
export const apiVersion = 1
export default async ({ host }) => ({
  resolveModule: (specifier, from) => host.resolveNative(specifier, from),
  importModule: (specifier, from) => host.importNative(specifier, from),
  close: async () => {},
})
