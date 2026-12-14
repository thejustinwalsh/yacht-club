"use client";

import * as stylex from "@stylexjs/stylex";
import { useId } from "react";

import { Button } from "./button";
import { Field } from "./field";
import { Status } from "./status";
import { Surface } from "./surface";
import { Text } from "./text";
import { tokens } from "./tokens.stylex";

export type OfflineDeviceControlsState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "server-unavailable" }
  | { kind: "ready" }
  | { kind: "recovery"; secret: string }
  | { kind: "locked"; asOf: string; expiresAt: string; keyMethod: "prf" | "recovery" }
  | { kind: "unlocked"; asOf: string; expiresAt: string; keyMethod: "prf" | "recovery" }
  | { kind: "expired"; offline?: boolean };

export type OfflineDeviceControlsProps = Readonly<{
  state: OfflineDeviceControlsState;
  recoveryInput: string;
  busy?: boolean;
  error?: string | null;
  onRecoveryInputChange(value: string): void;
  onBeginRecovery(): void;
  onBeginPasskey(): void;
  onConfirmRecovery(): void;
  onCancel(): void;
  onUnlock(): void;
  onLock(): void;
  onDelete(): void;
}>;

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space4 },
  header: { display: "grid", gap: tokens.space2, justifyItems: "start" },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.125rem",
    fontWeight: 700,
    lineHeight: 1.2,
    margin: 0,
  },
  copy: { maxWidth: "58rem" },
  meta: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    lineHeight: 1.45,
    overflowWrap: "anywhere",
  },
  secret: {
    backgroundColor: tokens.colorField,
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    color: tokens.colorText,
    fontFamily: tokens.fontMono,
    fontSize: "0.875rem",
    overflowWrap: "anywhere",
    paddingBlock: tokens.space3,
    paddingInline: tokens.space3,
    userSelect: "all",
  },
  form: {
    display: "grid",
    gap: tokens.space3,
    maxWidth: "32rem",
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
  },
});

function timestamp(value: string) {
  const formatted = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(value));
  const timezone = new Intl.DateTimeFormat(undefined, { timeZoneName: "long" }).format(
    new Date(value),
  );
  return (
    <time dateTime={value} title={timezone}>
      {formatted}
    </time>
  );
}

function snapshotMeta(state: { asOf: string; expiresAt: string }) {
  return (
    <div {...stylex.props(styles.meta)}>
      Saved {timestamp(state.asOf)} · Expires {timestamp(state.expiresAt)}
    </div>
  );
}

export function OfflineDeviceControls({
  state,
  recoveryInput,
  busy = false,
  error = null,
  onRecoveryInputChange,
  onBeginRecovery,
  onBeginPasskey,
  onConfirmRecovery,
  onCancel,
  onUnlock,
  onLock,
  onDelete,
}: OfflineDeviceControlsProps) {
  const actionDisabled = busy;
  const titleId = useId();

  return (
    <Surface tone="subtle" padding="md" aria-labelledby={titleId}>
      <div {...stylex.props(styles.root)}>
        <div {...stylex.props(styles.header)}>
          <h2 id={titleId} {...stylex.props(styles.title)}>
            Offline plan
          </h2>
          <Text tone="muted" size="sm" {...stylex.props(styles.copy)}>
            Save an encrypted plan for offline use. Choose a passkey or a recovery key to unlock it
            until it expires.
          </Text>
          {state.kind === "loading" ? <Status>Checking this device</Status> : null}
          {state.kind === "unavailable" ? (
            <Status tone="neutral">No offline plan on this device</Status>
          ) : null}
          {state.kind === "server-unavailable" ? (
            <Status tone="neutral">Offline access is not configured on this server</Status>
          ) : null}
          {state.kind === "recovery" ? (
            <Status tone="warning">Save this recovery key</Status>
          ) : null}
          {state.kind === "locked" ? <Status tone="neutral">Snapshot is locked</Status> : null}
          {state.kind === "unlocked" ? <Status tone="success">Snapshot is unlocked</Status> : null}
          {state.kind === "expired" ? <Status tone="warning">Snapshot has expired</Status> : null}
          {error ? (
            <Text tone="danger" size="sm">
              {error}
            </Text>
          ) : null}
        </div>

        {state.kind === "recovery" ? (
          <div {...stylex.props(styles.form)}>
            <Text size="sm">
              Keep this key somewhere safe. Without it, you will need to reconnect and set up
              offline access again.
            </Text>
            <code {...stylex.props(styles.secret)}>{state.secret}</code>
            <Field label="Re-enter recovery key" hint="Use the exact key shown above.">
              <input
                type="text"
                value={recoveryInput}
                onChange={(event) => onRecoveryInputChange(event.target.value)}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={actionDisabled}
              />
            </Field>
            <div {...stylex.props(styles.actions)}>
              <Button
                disabled={actionDisabled || recoveryInput !== state.secret}
                onClick={onConfirmRecovery}
              >
                Confirm recovery key
              </Button>
              <Button variant="secondary" disabled={actionDisabled} onClick={onCancel}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {state.kind === "locked" || state.kind === "unlocked" ? snapshotMeta(state) : null}

        {state.kind === "ready" || (state.kind === "expired" && !state.offline) ? (
          <div {...stylex.props(styles.actions)}>
            <Button disabled={actionDisabled} onClick={onBeginPasskey}>
              {state.kind === "expired"
                ? "Set up this device again with a passkey"
                : "Set up with passkey"}
            </Button>
            <Button variant="secondary" disabled={actionDisabled} onClick={onBeginRecovery}>
              Set up with recovery key
            </Button>
          </div>
        ) : null}
        {state.kind === "locked" && state.keyMethod === "recovery" ? (
          <div {...stylex.props(styles.form)}>
            <Field label="Recovery key">
              <input
                type="password"
                value={recoveryInput}
                onChange={(event) => onRecoveryInputChange(event.target.value)}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={actionDisabled}
              />
            </Field>
            <div {...stylex.props(styles.actions)}>
              <Button disabled={actionDisabled || !recoveryInput.trim()} onClick={onUnlock}>
                Unlock snapshot
              </Button>
              <Button variant="danger" disabled={actionDisabled} onClick={onDelete}>
                Delete this device’s snapshot
              </Button>
            </div>
          </div>
        ) : null}
        {state.kind === "locked" && state.keyMethod === "prf" ? (
          <div {...stylex.props(styles.actions)}>
            <Button disabled={actionDisabled} onClick={onUnlock}>
              Unlock with passkey
            </Button>
            <Button variant="danger" disabled={actionDisabled} onClick={onDelete}>
              Delete this device’s snapshot
            </Button>
          </div>
        ) : null}
        {state.kind === "unlocked" ? (
          <div {...stylex.props(styles.actions)}>
            <Button variant="secondary" disabled={actionDisabled} onClick={onLock}>
              Lock snapshot
            </Button>
            <Button variant="danger" disabled={actionDisabled} onClick={onDelete}>
              Delete this device’s snapshot
            </Button>
          </div>
        ) : null}
        {state.kind === "expired" ? (
          <div {...stylex.props(styles.actions)}>
            <Button variant="danger" disabled={actionDisabled} onClick={onDelete}>
              Delete this device’s snapshot
            </Button>
          </div>
        ) : null}
      </div>
    </Surface>
  );
}
