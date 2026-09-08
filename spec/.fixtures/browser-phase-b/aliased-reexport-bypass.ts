import type { RenamedAttemptDriver } from "./canonical-driver-reexport.js"

export const bypasses_through_reexport = (driver: RenamedAttemptDriver) => driver.resolve({})
