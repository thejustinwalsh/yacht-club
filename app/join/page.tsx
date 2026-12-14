"use client";

import { useEffect, useSyncExternalStore, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Button, Stack, Surface } from "../../packages/ui";
import { tokens } from "../../packages/ui/tokens.stylex";

const styles = stylex.create({
  page: {
    alignItems: "center",
    backgroundColor: tokens.colorCanvas,
    color: tokens.colorText,
    display: "grid",
    fontFamily: tokens.fontUi,
    minHeight: "100dvh",
    padding:
      "max(24px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left))",
  },
  card: { marginInline: "auto", maxWidth: 480, width: "100%" },
  content: { display: "grid", gap: tokens.space4 },
  brand: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: 18,
    fontWeight: 700,
    letterSpacing: "-0.04em",
    margin: 0,
  },
  mark: { backgroundColor: tokens.colorAccent, borderRadius: 2, height: 4, width: 48 },
  title: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(2rem, 7vw, 2.75rem)",
    letterSpacing: "-0.05em",
    lineHeight: 1.05,
    margin: 0,
  },
  copy: { color: tokens.colorTextMuted, fontSize: 14, lineHeight: 1.6, margin: 0 },
  error: { color: tokens.colorDanger, fontSize: 14, lineHeight: 1.5, margin: 0 },
  actions: { display: "grid", gap: tokens.space2 },
});

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const PENDING_FRAGMENT = "pending-fragment";

function inviteFromFragment(): string | null {
  const candidate = new URLSearchParams(window.location.hash.slice(1)).get("invite");
  return candidate && TOKEN_PATTERN.test(candidate) ? candidate : null;
}

function subscribeToFragment(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

async function acceptInvitation(token: string) {
  const response = await fetch("/api/household-sharing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "accept", token }),
    cache: "no-store",
    credentials: "same-origin",
  });
  const result = (await response.json().catch(() => ({}))) as { error?: unknown };
  if (!response.ok) {
    const error = new Error(
      typeof result.error === "string" ? result.error : "This invitation could not be accepted.",
    );
    Object.assign(error, { status: response.status });
    throw error;
  }
}

function signIn() {
  window.location.assign(`/sign-in?returnTo=%2Fjoin${window.location.hash}`);
}

export default function JoinPage() {
  const token = useSyncExternalStore(
    subscribeToFragment,
    inviteFromFragment,
    () => PENDING_FRAGMENT,
  );
  const [busy, setBusy] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [localAuthEnabled, setLocalAuthEnabled] = useState(false);
  const [passkeyVerified, setPasskeyVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/__local/auth/status", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const status = (await response.json()) as { enabled?: unknown };
        if (!controller.signal.aborted) setLocalAuthEnabled(status.enabled === true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLocalAuthEnabled(false);
      });
    return () => controller.abort();
  }, []);

  async function accept() {
    if (!token || token === PENDING_FRAGMENT || busy) return;
    setBusy(true);
    setError(null);
    setNeedsSignIn(false);
    try {
      await acceptInvitation(token);
      window.location.assign("/plan");
    } catch (cause) {
      const status =
        typeof cause === "object" && cause !== null && "status" in cause
          ? Number((cause as { status?: unknown }).status)
          : 0;
      setNeedsSignIn(status === 401);
      setError(
        status === 401
          ? "Sign in to accept this invitation."
          : cause instanceof Error && cause.message
            ? cause.message
            : "This invitation could not be accepted.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function postLocal<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(`/__local/auth/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "same-origin",
    });
    const result = (await response.json().catch(() => ({}))) as T & { error?: unknown };
    if (!response.ok) {
      const error = new Error(
        typeof result.error === "string"
          ? result.error
          : "Passkey setup could not be completed. Try again.",
      );
      Object.assign(error, { status: response.status });
      throw error;
    }
    return result;
  }

  async function createPasskeyAndAccept() {
    if (!token || token === PENDING_FRAGMENT || busy) return;
    setBusy(true);
    setError(null);
    setNeedsSignIn(false);
    try {
      const optionResponse = await postLocal<{ options?: unknown }>("invite/options", { token });
      if (!optionResponse.options || typeof optionResponse.options !== "object") {
        throw new Error("Passkey setup could not be started. Try again.");
      }
      const { startRegistration } = await import("@simplewebauthn/browser");
      const credential = await startRegistration({
        optionsJSON: optionResponse.options as Parameters<
          typeof startRegistration
        >[0]["optionsJSON"],
      });
      await postLocal("invite/verify", { token, response: credential });
      setPasskeyVerified(true);
      await acceptInvitation(token);
      window.location.assign("/plan");
    } catch (cause) {
      const status =
        typeof cause === "object" && cause !== null && "status" in cause
          ? Number((cause as { status?: unknown }).status)
          : 0;
      setNeedsSignIn(status === 401);
      setError(
        cause instanceof Error && cause.name === "NotAllowedError"
          ? "Passkey setup was canceled. You can try again when ready."
          : cause instanceof Error && cause.message
            ? cause.message
            : "Passkey setup could not be completed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main {...stylex.props(styles.page)}>
      <div {...stylex.props(styles.card)}>
        <Surface padding="lg">
          <div {...stylex.props(styles.content)}>
            <p {...stylex.props(styles.brand)}>Yacht Club.</p>
            <div {...stylex.props(styles.mark)} />
            <h1 {...stylex.props(styles.title)}>
              {token === PENDING_FRAGMENT
                ? "Opening invitation"
                : token
                  ? "Join a household"
                  : "Invitation unavailable"}
            </h1>
            {token === PENDING_FRAGMENT ? (
              <p role="status" {...stylex.props(styles.copy)}>
                Checking invitation…
              </p>
            ) : token ? (
              <>
                <p {...stylex.props(styles.copy)}>
                  Sign in with your chosen identity to accept this household invitation.
                </p>
                {error ? (
                  <p role="alert" {...stylex.props(styles.error)}>
                    {error}
                  </p>
                ) : null}
                <div {...stylex.props(styles.actions)}>
                  {localAuthEnabled ? (
                    <Button
                      disabled={busy || passkeyVerified}
                      aria-busy={busy || undefined}
                      onClick={() => void createPasskeyAndAccept()}
                    >
                      {busy
                        ? "Setting up passkey…"
                        : passkeyVerified
                          ? "Passkey created"
                          : "Create a passkey and join"}
                    </Button>
                  ) : null}
                  <Button
                    disabled={busy}
                    aria-busy={busy || undefined}
                    onClick={() => void accept()}
                  >
                    {busy ? "Accepting invitation…" : "Accept invitation"}
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={signIn}>
                    Sign in with an existing passkey
                  </Button>
                  {passkeyVerified ? (
                    <Button disabled={busy} variant="secondary" onClick={() => void accept()}>
                      {busy ? "Accepting invitation…" : "Try accepting invitation again"}
                    </Button>
                  ) : null}
                </div>
                {needsSignIn ? (
                  <p {...stylex.props(styles.copy)}>
                    After signing in, you’ll return here with this invitation ready to accept.
                  </p>
                ) : null}
              </>
            ) : (
              <Stack gap="md">
                <p {...stylex.props(styles.copy)}>
                  This invitation link is missing or malformed. Ask the household owner for a new
                  link.
                </p>
                <a href="/sign-in">Sign in to Yacht Club</a>
              </Stack>
            )}
          </div>
        </Surface>
      </div>
    </main>
  );
}
