/** Run once and return the same promise, including the same rejection, on later calls. */
export const once = (fn) => {
  let asked
  // Promise.resolve turns a synchronous throw into a cached rejection.
  return () => (asked ??= Promise.resolve().then(fn))
}

/** Attempt every closer and report all failures after cleanup finishes. */
export const close_all = (...closers) => async () => {
  const errors = []
  for (const close of closers) {
    if (!close) continue
    try { await close() } catch (error) { errors.push(error) }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length) throw new AggregateError(errors, "closing the module runtime failed")
}
