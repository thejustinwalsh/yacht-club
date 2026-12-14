import { useState, type FormEvent, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { Button } from "./button";
import { Field } from "./field";
import { Cluster, Stack } from "./layout";
import { Status } from "./status";
import { Surface } from "./surface";
import { Timestamp } from "./timestamp";
import { tokens } from "./tokens.stylex";

export type ProviderConnectionState = "connected" | "claiming" | "relink-required" | "disconnected";
export type ProviderConnectionSyncState =
  | "queued"
  | "running"
  | "partial"
  | "failed"
  | "complete"
  | "unavailable";
export type ProviderConnectionSyncMetadata = Readonly<{
  state: ProviderConnectionSyncState;
  lastAttemptAt?: string;
  lastSuccessfulAt?: string;
  sourceDataThroughAt?: string;
}>;
export type ProviderConnectionMetadata = Readonly<{
  connectionId: string;
  provider: "simplefin";
  state: ProviderConnectionState;
  updatedAt: string;
  disconnectedAt?: string;
  sync?: ProviderConnectionSyncMetadata;
}>;

const styles = stylex.create({
  title: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "1.05rem",
    fontWeight: 650,
    lineHeight: 1.2,
  },
  copy: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    lineHeight: 1.45,
    maxWidth: "42rem",
  },
  externalLink: {
    color: tokens.colorAccent,
    textDecoration: "underline",
    textUnderlineOffset: 3,
    ":focus-visible": {
      outlineColor: tokens.colorFocus,
      outlineOffset: 2,
      outlineStyle: "solid",
      outlineWidth: 2,
    },
  },
  row: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
  },
  name: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "0.95rem",
    fontWeight: 600,
  },
  meta: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    letterSpacing: "0.02em",
  },
  error: {
    color: tokens.colorDanger,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
  },
  rule: {
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    paddingBlockStart: tokens.space3,
  },
});

export type LinkConnectionFormProps = Readonly<{
  token: string;
  onTokenChange: (token: string) => void;
  onSubmit: (token: string) => void | Promise<void>;
  busy?: boolean;
  error?: string;
  className?: string;
  children?: ReactNode;
}>;

export function LinkConnectionForm({
  token,
  onTokenChange,
  onSubmit,
  busy = false,
  error,
  className,
  children,
}: LinkConnectionFormProps) {
  const [localError, setLocalError] = useState<string>();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submittedToken = token.trim();
    if (!submittedToken) {
      setLocalError("Paste the SimpleFIN setup token to continue.");
      return;
    }
    setLocalError(undefined);
    onTokenChange("");
    await onSubmit(submittedToken);
  };
  const message = error ?? localError;
  return (
    <Surface as="section" padding="md" className={className} aria-labelledby="simplefin-link-title">
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <Stack gap="xs">
            <div {...stylex.props(styles.title)} id="simplefin-link-title">
              Link a SimpleFIN connection
            </div>
            <div {...stylex.props(styles.copy)}>
              Add or manage banks in{" "}
              <a
                {...stylex.props(styles.externalLink)}
                href="https://bridge.simplefin.org/"
                target="_blank"
                rel="noreferrer"
              >
                SimpleFIN Bridge
              </a>
              , then{" "}
              <a
                {...stylex.props(styles.externalLink)}
                href="https://bridge.simplefin.org/simplefin/create"
                target="_blank"
                rel="noreferrer"
              >
                create a setup token
              </a>{" "}
              and paste it below. Both links open in a new tab. The token is used once and cleared
              after submission.
            </div>
          </Stack>
          <Field
            label="SimpleFIN setup token"
            required
            error={message}
            hint="Paste the token from your SimpleFIN connection flow."
          >
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(event) => onTokenChange(event.target.value)}
              disabled={busy}
            />
          </Field>
          <Cluster gap="sm" justify="between">
            <div>{children}</div>
            <Button type="submit" disabled={busy}>
              {busy ? "Linking…" : "Link connection"}
            </Button>
          </Cluster>
        </Stack>
      </form>
    </Surface>
  );
}

function stateLabel(state: ProviderConnectionState) {
  return state === "connected"
    ? "Connected"
    : state === "claiming"
      ? "Connecting"
      : state === "relink-required"
        ? "Reconnect required"
        : "Disconnected";
}
function stateTone(state: ProviderConnectionState): "success" | "warning" | "danger" | "neutral" {
  return state === "connected"
    ? "success"
    : state === "claiming"
      ? "warning"
      : state === "relink-required"
        ? "danger"
        : "neutral";
}
function syncLabel(state: ProviderConnectionSyncState) {
  return state === "complete"
    ? "Sync complete"
    : state === "running"
      ? "Syncing"
      : state === "queued"
        ? "Queued"
        : state === "partial"
          ? "Incomplete sync"
          : state === "failed"
            ? "Sync failed"
            : "Sync unavailable";
}
function syncTone(
  state: ProviderConnectionSyncState,
): "success" | "warning" | "danger" | "neutral" {
  return state === "complete"
    ? "success"
    : state === "failed"
      ? "danger"
      : state === "partial" || state === "queued" || state === "running"
        ? "warning"
        : "neutral";
}

export type ConnectionStatusRowProps = Readonly<{
  connection: ProviderConnectionMetadata;
  busy?: boolean;
  error?: string;
  onDisconnect?: () => void | Promise<void>;
}>;

export function ConnectionStatusRow({
  connection,
  busy = false,
  error,
  onDisconnect,
}: ConnectionStatusRowProps) {
  return (
    <div {...stylex.props(styles.rule)}>
      <Cluster gap="md" align="start" justify="between">
        <Stack gap="xs">
          <div {...stylex.props(styles.row)}>
            <span {...stylex.props(styles.name)}>SimpleFIN connection</span>
            <Status tone={stateTone(connection.state)}>{stateLabel(connection.state)}</Status>
          </div>
          <span {...stylex.props(styles.meta)}>
            Updated <Timestamp value={connection.updatedAt} />
          </span>
          {connection.sync ? (
            <Cluster gap="sm" align="center">
              <Status tone={syncTone(connection.sync.state)}>
                {syncLabel(connection.sync.state)}
              </Status>
              <span {...stylex.props(styles.meta)}>
                {connection.sync.lastSuccessfulAt ? (
                  <>
                    Last sync complete <Timestamp value={connection.sync.lastSuccessfulAt} />
                  </>
                ) : (
                  "No successful source fetch yet"
                )}
              </span>
            </Cluster>
          ) : null}
          {connection.state !== "disconnected" ? (
            <span {...stylex.props(styles.copy)}>
              Local access can be disconnected here; provider access remains managed in SimpleFIN.
            </span>
          ) : null}
          {error ? (
            <span {...stylex.props(styles.error)} role="alert">
              {error}
            </span>
          ) : null}
        </Stack>
        {onDisconnect && connection.state !== "disconnected" ? (
          <Button
            variant="quiet"
            size="compact"
            disabled={busy}
            onClick={() => void onDisconnect()}
          >
            {busy ? "Disconnecting…" : "Disconnect local access"}
          </Button>
        ) : null}
      </Cluster>
    </div>
  );
}
