"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  ConnectionStatusRow,
  LinkConnectionForm,
  type ProviderConnectionMetadata,
} from "../../packages/ui/provider-connections";
import { Button, Stack, Surface, Text } from "../../packages/ui";
import { ProviderAccountMapping } from "./provider-account-mapping";
import type {
  ProviderAccountCreateInput,
  ProviderLedgerAccount,
} from "../../packages/ui/provider-account-mapping";
import { tokens } from "../../packages/ui/tokens.stylex";

const styles = stylex.create({
  header: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
    minWidth: 0,
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.25rem",
    fontWeight: 650,
    letterSpacing: "-0.035em",
    lineHeight: 1.15,
    margin: 0,
  },
  action: { alignItems: "start", display: "flex", minWidth: 0 },
});

type Props = Readonly<{
  householdId: string;
  role: string;
  accounts: readonly ProviderLedgerAccount[];
  onCreateAccount?(input: ProviderAccountCreateInput): Promise<ProviderLedgerAccount>;
  onRecordsChanged?(): void;
  onSessionInvalidated?(): void;
}>;
class HouseholdSessionInvalidError extends Error {
  override name = "HouseholdSessionInvalidError";
}
export function AccountConnections(props: Props) {
  if (props.role !== "owner") return null;
  return <OwnerAccountConnections key={props.householdId} {...props} />;
}

function OwnerAccountConnections({
  householdId,
  accounts,
  onRecordsChanged,
  onSessionInvalidated,
  onCreateAccount,
}: Props) {
  const [connections, setConnections] = useState<ProviderConnectionMetadata[]>([]);
  const [linkingReady, setLinkingReady] = useState<boolean | null>(null);
  const [syntheticEnvironment, setSyntheticEnvironment] = useState(false);
  const [token, setToken] = useState("");
  const [busyOperation, setBusyOperation] = useState<"claim" | string>();
  const [error, setError] = useState<string>();
  const [showForm, setShowForm] = useState(false);
  const refreshVersion = useRef(0);
  const observationVersion = useRef<string | null>(null);
  const accessLossNotified = useRef(false);
  const invalidateSession = useCallback(() => {
    refreshVersion.current += 1;
    setConnections([]);
    setLinkingReady(false);
    setSyntheticEnvironment(false);
    setToken("");
    setShowForm(false);
    setBusyOperation(undefined);
    observationVersion.current = null;
    setError("Your household session needs to be checked. Sign in again to continue.");
    if (!accessLossNotified.current) {
      accessLossNotified.current = true;
      onSessionInvalidated?.();
    }
  }, [onSessionInvalidated]);
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const version = ++refreshVersion.current;
      let response: Response;
      try {
        response = await fetch("/api/connections/simplefin", {
          cache: "no-store",
          signal,
        });
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") throw reason;
        throw new Error(
          "Connection status could not be refreshed. Check your connection and try again.",
        );
      }
      if (response.status === 401 || response.status === 403) {
        if (!signal?.aborted && version === refreshVersion.current) invalidateSession();
        throw new HouseholdSessionInvalidError(
          "Your household session needs to be checked. Sign in again to continue.",
        );
      }
      if (!response.ok)
        throw new Error("Connection status could not be refreshed. Try again shortly.");
      const data = (await response.json()) as {
        householdId?: string;
        connections?: ProviderConnectionMetadata[];
        linking?: { ready?: boolean; reason?: string };
      };
      if (data.householdId !== householdId) {
        if (!signal?.aborted && version === refreshVersion.current) invalidateSession();
        throw new HouseholdSessionInvalidError(
          "The household session changed. Reload your account access to continue.",
        );
      }
      if (!signal?.aborted && version === refreshVersion.current) {
        accessLossNotified.current = false;
        setError(undefined);
        setLinkingReady(data.linking?.ready === true);
        setSyntheticEnvironment(data.linking?.reason === "synthetic-environment");
        if (data.linking?.ready !== true) {
          setToken("");
          setShowForm(false);
        }
        const next = data.connections ?? [];
        const observation = JSON.stringify(
          next.map((connection) => [
            connection.connectionId,
            connection.state,
            connection.sync?.state,
            connection.sync?.lastSuccessfulAt,
            connection.sync?.sourceDataThroughAt,
          ]),
        );
        const changed =
          observationVersion.current !== null && observationVersion.current !== observation;
        observationVersion.current = observation;
        setConnections(next);
        if (changed) onRecordsChanged?.();
      }
    },
    [householdId, invalidateSession, onRecordsChanged],
  );
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((reason) => {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      if (!controller.signal.aborted)
        setError(reason instanceof Error ? reason.message : "Connections could not be loaded.");
    });
    return () => controller.abort();
  }, [refresh]);
  const hasActiveConnections = connections.some(
    (connection) => connection.state === "connected" || connection.state === "claiming",
  );
  const syncInProgress = connections.some(
    (connection) => connection.sync?.state === "queued" || connection.sync?.state === "running",
  );
  useEffect(() => {
    if (!hasActiveConnections) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;
    const interval = syncInProgress ? 5000 : 30000;
    const schedule = () => {
      if (!disposed && !document.hidden) timer = setTimeout(poll, interval);
    };
    const poll = async () => {
      if (disposed || document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      try {
        await refresh(controller.signal);
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        if (reason instanceof HouseholdSessionInvalidError) return;
        if (!controller.signal.aborted && !accessLossNotified.current) {
          setError(
            reason instanceof Error
              ? reason.message
              : "Connection status could not be refreshed. Try again shortly.",
          );
        }
        // Transient failures retain the last observation while showing the error.
        // No provider I/O is requested by this local metadata refresh.
      } finally {
        if (request === controller) request = undefined;
        schedule();
      }
    };
    const visibility = () => {
      clearTimeout(timer);
      if (document.hidden) request?.abort();
      else void poll();
    };
    schedule();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      disposed = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [hasActiveConnections, syncInProgress, refresh]);
  const connect = async (setupToken: string) => {
    if (linkingReady !== true) return;
    setBusyOperation("claim");
    setError(undefined);
    try {
      const response = await fetch("/api/connections/simplefin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ setupToken }),
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          invalidateSession();
          throw new Error("Your household session needs to be checked. Sign in again to continue.");
        }
        if (response.status === 502) await refresh();
        throw new Error(
          response.status === 502
            ? "The connection status is uncertain. Check the list before trying again."
            : "The connection could not be linked.",
        );
      }
      await refresh();
      setShowForm(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The connection could not be linked.");
    } finally {
      setBusyOperation(undefined);
    }
  };
  const disconnect = async (connectionId: string) => {
    setBusyOperation(`disconnect:${connectionId}`);
    setError(undefined);
    try {
      const response = await fetch("/api/connections/simplefin/disconnect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ connectionId }),
      });
      if (response.status === 401 || response.status === 403) {
        invalidateSession();
        throw new Error("Your household session needs to be checked. Sign in again to continue.");
      }
      if (!response.ok) throw new Error("Local access could not be disconnected.");
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Local access could not be disconnected.",
      );
    } finally {
      setBusyOperation(undefined);
    }
  };
  return (
    <Surface as="section" padding="md" aria-labelledby="connections-title">
      <Stack gap="lg">
        <div {...stylex.props(styles.header)}>
          <h2 id="connections-title" {...stylex.props(styles.title)}>
            Connected accounts
          </h2>
          <Button
            variant="secondary"
            disabled={linkingReady !== true || busyOperation !== undefined}
            onClick={() => {
              setError(undefined);
              setToken("");
              setShowForm((visible) => !visible);
            }}
          >
            {showForm ? "Cancel connection link" : "Link a SimpleFIN connection"}
          </Button>
        </div>
        <Text tone="muted" size="sm">
          Import balances and activity through a read-only SimpleFIN connection.
        </Text>
        {linkingReady === false ? (
          <Stack gap="sm">
            <Text tone="muted" size="sm">
              {syntheticEnvironment
                ? "This is a synthetic test household. Connect real accounts in your private household installation."
                : "Account linking needs secure storage configured on this server. Keep your setup token in SimpleFIN until this is ready."}
            </Text>
            <div {...stylex.props(styles.action)}>
              <Button
                variant="secondary"
                onClick={() => {
                  void refresh().catch(() =>
                    setError("Connection readiness could not be checked."),
                  );
                }}
              >
                Check connection readiness
              </Button>
            </div>
          </Stack>
        ) : null}
        {showForm && linkingReady ? (
          <LinkConnectionForm
            token={token}
            onTokenChange={setToken}
            onSubmit={connect}
            busy={busyOperation === "claim"}
            error={error}
          >
            <span />
          </LinkConnectionForm>
        ) : null}
        {connections.length ? (
          <Stack gap="md">
            {connections.map((connection) => (
              <Stack gap="md" key={connection.connectionId}>
                <ConnectionStatusRow
                  connection={connection}
                  busy={busyOperation === `disconnect:${connection.connectionId}`}
                  onDisconnect={() => disconnect(connection.connectionId)}
                />
                {connection.state === "connected" ? (
                  <ProviderAccountMapping
                    key={`${householdId}:${connection.connectionId}`}
                    householdId={householdId}
                    localConnectionId={connection.connectionId}
                    accounts={accounts}
                    syncObservation={JSON.stringify([
                      connection.sync?.state,
                      connection.sync?.lastSuccessfulAt,
                      connection.sync?.sourceDataThroughAt,
                    ])}
                    readOnly={false}
                    onCreateAccount={onCreateAccount}
                    onRecordsChanged={onRecordsChanged}
                  />
                ) : null}
              </Stack>
            ))}
          </Stack>
        ) : null}
        {error && !showForm ? <div role="alert">{error}</div> : null}
      </Stack>
    </Surface>
  );
}
