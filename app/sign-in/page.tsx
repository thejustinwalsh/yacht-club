"use client";
import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Button, Stack, Surface } from "../../packages/ui";
import { tokens } from "../../packages/ui/tokens.stylex";
import { resumeDestination } from "../../packages/http/browser-auth-session";
const s = stylex.create({
  page: {
    minHeight: "100dvh",
    display: "grid",
    placeItems: "center",
    padding:
      "max(32px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) max(32px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left))",
    backgroundColor: tokens.colorCanvas,
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
  },
  card: { width: "min(100%, 440px)", minWidth: 0 },
  brand: {
    fontFamily: tokens.fontHeading,
    fontSize: 22,
    fontWeight: 700,
    letterSpacing: "-.05em",
    margin: 0,
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(32px,7vw,44px)",
    lineHeight: 1.05,
    letterSpacing: "-.04em",
    margin: 0,
  },
  copy: {
    fontSize: 14,
    lineHeight: 1.6,
    color: tokens.colorTextMuted,
    margin: 0,
  },
  error: { color: tokens.colorDanger, fontSize: 14, lineHeight: 1.5, margin: 0 },
  input: {
    width: "100%",
    minWidth: 0,
    border: `1px solid ${tokens.colorBorder}`,
    borderRadius: 8,
    padding: "12px 14px",
    backgroundColor: tokens.colorSurface,
    color: tokens.colorText,
    font: "inherit",
  },
  action: {
    justifyContent: "center",
    width: "100%",
    minWidth: 0,
  },
  errorSlot: { minHeight: "4.5rem" },
  mark: {
    height: 4,
    width: 48,
    backgroundColor: tokens.colorAccent,
    borderRadius: 2,
  },
});
function destination() {
  const route = resumeDestination(
    new URLSearchParams(window.location.search).get("returnTo"),
    window.location.origin,
  );
  return route === "/join" ? route + window.location.hash : route;
}
export default function SignInPage() {
  const [localEnabled, setLocalEnabled] = useState<boolean | null>(null),
    [wrappedLocalProtocol, setWrappedLocalProtocol] = useState(false),
    [registered, setRegistered] = useState(false),
    [bootstrapAvailable, setBootstrapAvailable] = useState(false),
    [enrollmentUnlocked, setEnrollmentUnlocked] = useState(false),
    [bootstrapCode, setBootstrapCode] = useState(""),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/__local/auth/status", { cache: "no-store", signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const status = await r.json();
        const hasPasskey = status.registered === true;
        setWrappedLocalProtocol(status.protocol === "wrapped-v1");
        setLocalEnabled(status.enabled === true || import.meta.env.DEV);
        setRegistered(hasPasskey);
        setBootstrapAvailable(
          status.bootstrapAvailable === true || (import.meta.env.DEV && !hasPasskey),
        );
        setEnrollmentUnlocked(
          status.enrollmentUnlocked === true || (import.meta.env.DEV && !hasPasskey),
        );
      })
      .catch(() => {
        if (!abort.signal.aborted) setLocalEnabled(false);
      });
    return () => abort.abort();
  }, []);

  async function post(path: string, body: unknown = {}) {
    const r = await fetch(`/__local/auth/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!r.ok) throw Error("Sign-in could not be completed. Please try again.");
    return r.json();
  }

  async function unlockEnrollment() {
    if (busy || !bootstrapCode.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await post("bootstrap/unlock", { capability: bootstrapCode.trim() });
      setBootstrapCode("");
      setEnrollmentUnlocked(true);
      setBootstrapAvailable(false);
    } catch {
      setError(
        "The setup code could not be used. Check the code from this Yacht Club installation.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function runPasskey(mode: "register" | "authenticate") {
    if (busy || localEnabled !== true) return;
    setBusy(true);
    setError(null);
    try {
      const optionResponse = await post(`${mode}/options`);
      const optionsJSON = wrappedLocalProtocol ? optionResponse.options : optionResponse;
      const { startRegistration, startAuthentication } = await import("@simplewebauthn/browser");
      const response =
        mode === "authenticate"
          ? await startAuthentication({ optionsJSON })
          : await startRegistration({ optionsJSON });
      await post(`${mode}/verify`, wrappedLocalProtocol ? { response } : response);
      window.location.assign(destination());
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === "NotAllowedError"
          ? "Passkey sign-in was canceled. You can try again when ready."
          : "Passkey sign-in could not be completed. Try again with a passkey for this device and site.",
      );
    } finally {
      setBusy(false);
    }
  }
  const title = localEnabled && registered ? "Welcome back" : "Sign in to Yacht Club";
  return (
    <main {...stylex.props(s.page)}>
      <div {...stylex.props(s.card)}>
        <Surface padding="lg">
          <Stack gap="xl">
            <p {...stylex.props(s.brand)}>Yacht Club.</p>
            <div {...stylex.props(s.mark)} />
            <h1 {...stylex.props(s.title)}>{title}</h1>
            <p {...stylex.props(s.copy)}>
              {localEnabled
                ? "Use a passkey on this device to continue to your household."
                : "Continue through your household’s configured access sign-in."}
            </p>
            {localEnabled && registered ? (
              <Button
                {...stylex.props(s.action)}
                disabled={busy}
                aria-disabled={busy || undefined}
                aria-busy={busy || undefined}
                onClick={() => void runPasskey("authenticate")}
              >
                {busy ? "Waiting for your device…" : "Sign in with passkey"}
              </Button>
            ) : localEnabled && (enrollmentUnlocked || bootstrapAvailable) ? (
              <Stack gap="md">
                {bootstrapAvailable && !enrollmentUnlocked ? (
                  <>
                    <label htmlFor="local-bootstrap-code" {...stylex.props(s.copy)}>
                      Enter this Yacht Club installation’s one-time setup code to create its first
                      passkey.
                    </label>
                    <input
                      id="local-bootstrap-code"
                      autoComplete="one-time-code"
                      spellCheck={false}
                      value={bootstrapCode}
                      onChange={(event) => setBootstrapCode(event.currentTarget.value)}
                      {...stylex.props(s.input)}
                    />
                    <Button
                      {...stylex.props(s.action)}
                      disabled={busy || !bootstrapCode.trim()}
                      onClick={() => void unlockEnrollment()}
                    >
                      {busy ? "Checking code…" : "Continue setup"}
                    </Button>
                  </>
                ) : (
                  <Button
                    {...stylex.props(s.action)}
                    disabled={busy}
                    aria-busy={busy || undefined}
                    onClick={() => void runPasskey("register")}
                  >
                    {busy ? "Waiting for your device…" : "Create first passkey"}
                  </Button>
                )}
              </Stack>
            ) : localEnabled ? (
              <p {...stylex.props(s.copy)}>
                This installation needs a passkey setup code from its operator.
              </p>
            ) : localEnabled === null ? (
              <p {...stylex.props(s.copy)}>Checking sign-in options…</p>
            ) : (
              <a
                href="/cdn-cgi/access/login"
                onClick={(event) => {
                  event.preventDefault();
                  const target = new URL(destination(), window.location.origin);
                  window.location.assign(
                    `/cdn-cgi/access/login?redirect_url=${encodeURIComponent(target.origin + target.pathname + target.search)}${target.hash}`,
                  );
                }}
              >
                Continue through household access
              </a>
            )}
            <div {...stylex.props(s.errorSlot)}>
              {error ? (
                <p role="alert" {...stylex.props(s.error)}>
                  {error}
                </p>
              ) : null}
            </div>
          </Stack>
        </Surface>
      </div>
    </main>
  );
}
