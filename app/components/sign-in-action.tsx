"use client";
import { Button } from "../../packages/ui";

/** Full navigation lets the identity gate establish a new session. */
export function SignInAction() {
  return (
    <Button
      onClick={() => {
        const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        window.location.assign(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
      }}
    >
      Sign in
    </Button>
  );
}
