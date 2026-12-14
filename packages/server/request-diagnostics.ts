/** Unexpected request failures expose code locations, never record values or messages. */
export function requestFailureDiagnostic(error: unknown) {
  const kind =
    error instanceof TypeError ? "TypeError" : error instanceof RangeError ? "RangeError" : "Error";
  const locations =
    error instanceof Error
      ? Array.from(
          new Set(
            error.stack
              ?.split("\n")
              .slice(1)
              .join("\n")
              .match(
                /(?:packages|app|dist)\/(?:[a-zA-Z0-9._%-]+\/)*[a-zA-Z0-9._%-]+\.(?:[cm]?js|tsx?):\d+:\d+/g,
              ) ?? [],
          ),
        ).slice(0, 5)
      : [];
  return { kind, locations };
}

export function reportRequestFailure(area: "setup" | "budget" | "session", error: unknown) {
  console.error("Yacht Club request failed", { area, ...requestFailureDiagnostic(error) });
}
