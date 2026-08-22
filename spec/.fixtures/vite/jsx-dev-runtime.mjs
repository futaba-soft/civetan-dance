// Vite 8 calls the **dev** version of the automatic runtime in dev (Vite 5 used jsx-runtime).
// This fixture does not include real react, so it handles both here.
export const Fragment = Symbol.for("fixture.fragment")
export const jsxDEV = (type, props) => ({ type, props })
