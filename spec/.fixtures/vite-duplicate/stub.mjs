// A stand-in for a second civetan-dance. It creates the state where cases register somewhere
// the runner does not look. The handshake fails first, so no other exports are needed.
// identity is a property of describe, so describe alone is enough
export const describe = Object.defineProperty(() => {},
  Symbol.for("civetan-dance.module-identity"), { value: Object.freeze({}), enumerable: false })
