/** The entry basename distinguishes this family during the bounded scan of a plugin. */
export type BundleLayout = {
  entry: string
  requiredFiles?: readonly string[]
  /** External workers attach to each pending claim. In-process service holds it for the session. */
  workerClaims?: boolean
}
