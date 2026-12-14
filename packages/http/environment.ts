/** Public, nonfinancial metadata; never exposes paths, household IDs or credentials. */
export function environmentKind(env: Record<string, string | undefined>): "synthetic" | "private" {
  return env.YACHT_LOCAL_FIXTURE_KEY || env.YACHT_ENVIRONMENT === "synthetic"
    ? "synthetic"
    : "private";
}
