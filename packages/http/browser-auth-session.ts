/** Shared browser authentication boundary. Provider failures are not session failures. */
export function resumeDestination(value: string | null, origin: string): string {
  try {
    if (!value?.startsWith("/") || value.startsWith("//")) return "/plan";
    const url = new URL(value, origin);
    if (
      url.origin !== origin ||
      url.pathname.startsWith("/sign-in") ||
      url.pathname.startsWith("/__local") ||
      url.pathname.startsWith("/api/")
    )
      return "/plan";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/plan";
  }
}

export function signInDestination(location: {
  origin: string;
  pathname: string;
  search: string;
  hash: string;
}): string {
  const returnTo = resumeDestination(
    location.pathname + location.search + location.hash,
    location.origin,
  );
  return `/sign-in?returnTo=${encodeURIComponent(returnTo)}&reason=expired`;
}

export function needsSessionCheck(
  input: RequestInfo | URL,
  response: Response,
  origin: string,
): boolean {
  const url = new URL(input instanceof Request ? input.url : String(input), origin);
  return (
    url.origin === origin &&
    url.pathname.startsWith("/api/") &&
    url.pathname !== "/api/session" &&
    (response.status === 401 ||
      response.redirected ||
      (response.status === 403 &&
        response.headers.get("content-type")?.includes("text/html") === true))
  );
}

export function createBrowserSessionCheck(options: {
  fetchSession: () => Promise<Response>;
  eligible: () => boolean;
  redirect: () => void;
}) {
  let pending: Promise<void> | undefined;
  let disposed = false;
  let redirected = false;
  return {
    check(): Promise<void> {
      if (disposed || redirected || !options.eligible()) return Promise.resolve();
      if (pending) return pending;
      pending = (async () => {
        try {
          const response = await options.fetchSession();
          const html = response.headers.get("content-type")?.includes("text/html") === true;
          const expired =
            response.status === 401 ||
            response.redirected ||
            (html && (response.ok || response.status === 403));
          if (expired && !disposed && !redirected && options.eligible()) {
            redirected = true;
            options.redirect();
          }
        } catch {
          // Offline and service failures do not establish an expired identity.
        } finally {
          pending = undefined;
        }
      })();
      return pending;
    },
    dispose() {
      disposed = true;
    },
  };
}
