"use client";

import { useCallback, useEffect, useState } from "react";
import { SignInAction } from "./sign-in-action";
import { Button, Stack } from "../../packages/ui";
import { ProviderTransactionReview } from "./provider-transaction-review";
import {
  ProviderAccountMappingPanel,
  type ProviderLedgerAccount,
  type ProviderAccountCreateInput,
  type ProviderMappingSaveInput,
  type ProviderMappingView,
} from "../../packages/ui/provider-account-mapping";

export type ProviderAccountMappingProps = Readonly<{
  householdId: string;
  localConnectionId: string;
  accounts: readonly ProviderLedgerAccount[];
  readOnly: boolean;
  onCreateAccount?(input: ProviderAccountCreateInput): Promise<ProviderLedgerAccount>;
  syncObservation?: string;
  onRecordsChanged?(): void;
}>;

export function ProviderAccountMapping(props: ProviderAccountMappingProps) {
  if (props.readOnly) return null;
  return (
    <OwnerProviderAccountMapping
      key={JSON.stringify([props.householdId, props.localConnectionId])}
      {...props}
    />
  );
}

function OwnerProviderAccountMapping({
  householdId,
  localConnectionId,
  accounts,
  onRecordsChanged,
  syncObservation,
  onCreateAccount,
}: ProviderAccountMappingProps) {
  const [status, setStatus] = useState<ProviderMappingView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [authenticationRequired, setAuthenticationRequired] = useState(false);
  const [reviewAccount, setReviewAccount] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => {
    setLoading(true);
    setRefreshKey((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(
      `/api/connections/simplefin/accounts?localConnectionId=${encodeURIComponent(localConnectionId)}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then(async (response) => {
        if (response.status === 401 && !controller.signal.aborted) {
          setAuthenticationRequired(true);
          throw new Error("Sign in to review provider accounts.");
        }
        const body = await response.json();
        if (!response.ok)
          throw new Error(
            typeof body.error === "string" ? body.error : "Provider accounts could not be loaded.",
          );
        if (body.householdId !== householdId || body.localConnectionId !== localConnectionId)
          throw new Error("Provider account response scope did not match this connection.");
        return body as ProviderMappingView;
      })
      .then((body) => {
        if (controller.signal.aborted) return;
        setStatus(body);
        setError(null);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error ? reason.message : "Provider accounts could not be loaded.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [householdId, localConnectionId, refreshKey, syncObservation]);

  async function save(input: ProviderMappingSaveInput): Promise<boolean> {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/connections/simplefin/accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ localConnectionId, ...input }),
      });
      const body = await response.json().catch(() => null);
      if (response.status === 401) {
        setAuthenticationRequired(true);
        return false;
      }
      if (!response.ok) {
        if (response.status === 409)
          setError("The staged provider data changed. Refresh before mapping again.");
        else
          throw new Error(
            typeof body?.error === "string" ? body.error : "Provider mapping could not be saved.",
          );
        return false;
      }
      setError(null);
      refresh();
      onRecordsChanged?.();
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Provider mapping could not be saved.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function createAccount(input: ProviderAccountCreateInput) {
    if (!onCreateAccount) throw new Error("Account creation is unavailable.");
    setSaving(true);
    try {
      const account = await onCreateAccount(input);
      onRecordsChanged?.();
      return account;
    } finally {
      setSaving(false);
    }
  }

  if (authenticationRequired)
    return (
      <Stack gap="sm">
        <p role="alert">Sign in to review provider accounts.</p>
        <SignInAction />
      </Stack>
    );
  return (
    <Stack gap="lg">
      <ProviderAccountMappingPanel
        status={status}
        accounts={accounts}
        readOnly={false}
        loading={loading}
        saving={saving}
        error={error}
        onRefresh={refresh}
        onSave={save}
        onCreateAccount={onCreateAccount ? createAccount : undefined}
      />
      {status?.accounts.map((account) => {
        if (!account.mapping) return null;
        const key = `${account.providerConnectionId}:${account.providerAccountId}`;
        const open = reviewAccount === key;
        return (
          <Stack gap="sm" key={key}>
            <Button variant="secondary" onClick={() => setReviewAccount(open ? null : key)}>
              {open ? "Close transaction review" : `Review transactions for ${account.name}`}
            </Button>
            {open && status.latestSnapshotId ? (
              <ProviderTransactionReview
                key={`${key}:${status.latestSnapshotId}:${account.mapping.revision}`}
                householdId={householdId}
                localConnectionId={localConnectionId}
                providerConnectionId={account.providerConnectionId}
                providerAccountId={account.providerAccountId}
                snapshotId={status.latestSnapshotId}
                mappingRevision={account.mapping.revision}
                readOnly={false}
                onStale={refresh}
                onImported={onRecordsChanged}
              />
            ) : null}
          </Stack>
        );
      })}
    </Stack>
  );
}
