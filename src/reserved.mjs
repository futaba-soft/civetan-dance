// Kept outside the hooks module so either loader thread can import these constants safely.

/** Ask what a specifier means from where this module stands. */
export const RESOLVE = "civetan-resolve"

/** Ask for the real module behind a wrapper, without asking for the wrapper. */
export const ORIGINAL = "civetan-original"
