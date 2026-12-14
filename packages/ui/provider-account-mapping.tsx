"use client";

import { useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Button, Cluster, FieldGroup, SourceStamp, Stack, Status, Surface } from "./index";
import { SelectField } from "./select";
import { Timestamp } from "./timestamp";
import { tokens } from "./tokens.stylex";
import { AccountEditor, type AccountEditorValue, type AccountKind } from "./ledger";

export type ProviderLedgerAccount = Readonly<{
  id: string;
  name: string;
  currency: string;
}>;
export type ProviderMappingView = Readonly<{
  householdId: string;
  localConnectionId: string;
  connectionState: "claiming" | "connected" | "relink-required" | "disconnected";
  latestSnapshotId: string | null;
  latestObservedAt: string | null;
  sync: Readonly<{
    state: "none" | "partial" | "complete";
    completedThroughSec: number | null;
  }>;
  errors: readonly Readonly<{ code: string; accountId?: string }>[];
  accounts: readonly ProviderStagedAccount[];
}>;
export type ProviderStagedAccount = Readonly<{
  providerConnectionId: string;
  providerAccountId: string;
  name: string;
  currency: string;
  balance: string;
  availableBalance?: string;
  balanceDate: number;
  snapshotId: string;
  observedAt: string;
  mapping: ProviderCurrentMapping | null;
}>;
export type ProviderCurrentMapping = Readonly<{
  ledgerAccountId: string;
  currency: string;
  revision: number;
  sourceSnapshotId: string;
  observedAt: string;
  mappedAt: string;
}>;
export type ProviderMappingSaveInput = Readonly<{
  providerConnectionId: string;
  providerAccountId: string;
  snapshotId: string;
  ledgerAccountId: string;
  expectedRevision: number;
  requestId: string;
}>;
export type ProviderAccountCreateInput = Readonly<{
  requestId: string;
  name: string;
  kind: AccountKind;
  currency: string;
}>;

type PendingCreatedMapping = Readonly<{
  account: ProviderLedgerAccount;
  providerConnectionId: string;
  providerAccountId: string;
  snapshotId: string;
  expectedRevision: number;
  observedAt: string;
  balanceDate: number;
}>;

export type ProviderAccountMappingPanelProps = Readonly<{
  status: ProviderMappingView | null;
  accounts: readonly ProviderLedgerAccount[];
  readOnly: boolean;
  loading?: boolean;
  saving?: boolean;
  error?: string | null;
  onRefresh(): void;
  onSave(input: ProviderMappingSaveInput): Promise<boolean>;
  onCreateAccount?(input: ProviderAccountCreateInput): Promise<ProviderLedgerAccount>;
}>;

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space4, minWidth: 0 },
  heading: { display: "grid", gap: tokens.space1, margin: 0 },
  title: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.15rem, 2vw, 1.5rem)",
    fontWeight: 650,
    letterSpacing: "-0.04em",
    margin: 0,
  },
  detail: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    lineHeight: 1.45,
    margin: 0,
  },
  accountGrid: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: {
      default: "repeat(2, minmax(0, 1fr))",
      "@media(max-width: 46rem)": "1fr",
    },
    minWidth: 0,
  },
  account: { display: "grid", gap: tokens.space3, minWidth: 0 },
  accountHead: {
    alignItems: "start",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
    minWidth: 0,
  },
  accountName: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "1.05rem",
    fontWeight: 650,
    margin: 0,
    overflowWrap: "anywhere",
  },
  balance: {
    color: tokens.colorText,
    fontFamily: tokens.fontHero,
    fontSize: "clamp(1.65rem, 4vw, 2.4rem)",
    lineHeight: 1,
    letterSpacing: "-0.02em",
    margin: 0,
  },
  currency: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    letterSpacing: "0.08em",
  },
  source: {
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
    minWidth: 0,
  },
  mapping: {
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    paddingBlockStart: tokens.space3,
  },
  empty: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    lineHeight: 1.5,
    margin: 0,
  },
  error: {
    color: tokens.colorDanger,
    fontFamily: tokens.fontUi,
    lineHeight: 1.45,
    margin: 0,
  },
  createAccount: { display: "grid", gap: tokens.space3, minWidth: 0 },
  createHint: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    margin: 0,
  },
});

export function ProviderAccountMappingPanel({
  status,
  accounts,
  readOnly,
  loading = false,
  saving = false,
  error = null,
  onRefresh,
  onSave,
  onCreateAccount,
}: ProviderAccountMappingPanelProps) {
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [createdAccounts, setCreatedAccounts] = useState<readonly ProviderLedgerAccount[]>([]);
  const [pendingCreatedMappings, setPendingCreatedMappings] = useState<
    Readonly<Record<string, PendingCreatedMapping>>
  >({});
  const mappingInFlight = useRef(new Set<string>());
  const [activeMappingKeys, setActiveMappingKeys] = useState<ReadonlySet<string>>(new Set());
  const [creatingKey, setCreatingKey] = useState<string | null>(null);
  const [createValues, setCreateValues] = useState<Record<string, AccountEditorValue>>({});
  const requestIds = useRef<Record<string, string>>({});
  const createRequestIds = useRef<Record<string, string>>({});
  const changed = (key: string, value: string) => {
    setSelected((current) => ({ ...current, [key]: value }));
  };
  const saveMapping = (input: Omit<ProviderMappingSaveInput, "requestId">) => {
    const requestTuple = JSON.stringify([
      input.providerConnectionId,
      input.providerAccountId,
      input.snapshotId,
      input.ledgerAccountId,
      input.expectedRevision,
    ]);
    const requestId =
      requestIds.current[requestTuple] ?? (requestIds.current[requestTuple] = crypto.randomUUID());
    return onSave({ ...input, requestId });
  };
  const withMappingLock = async (key: string, operation: () => Promise<boolean>) => {
    if (mappingInFlight.current.has(key)) return false;
    mappingInFlight.current.add(key);
    setActiveMappingKeys((current) => new Set(current).add(key));
    try {
      return await operation();
    } finally {
      mappingInFlight.current.delete(key);
      setActiveMappingKeys((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  };
  if (loading && !status) return <p role="status">Checking staged provider accounts…</p>;
  if (error && !status)
    return (
      <FieldGroup legend="Provider accounts" description={error}>
        <Button variant="secondary" onClick={onRefresh}>
          Try again
        </Button>
      </FieldGroup>
    );
  if (!status) return null;
  const writable = !readOnly && status.connectionState === "connected";
  const availableAccounts = Array.from(
    new Map(
      [...accounts, ...createdAccounts].map((candidate) => [candidate.id, candidate]),
    ).values(),
  );
  return (
    <div {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.heading)}>
        <h2 {...stylex.props(styles.title)}>Provider accounts</h2>
        <p {...stylex.props(styles.detail)}>
          Review staged balances before mapping them to accounts.
        </p>
      </div>
      {status.connectionState !== "connected" ? (
        <Status tone="warning">Connection needs attention before mapping.</Status>
      ) : null}
      {status.sync.state === "partial" ? (
        <Status tone="warning">Sync is partial. Review the source notices before mapping.</Status>
      ) : null}
      {status.errors.length ? (
        <p {...stylex.props(styles.error)} role="alert">
          Some source records were unavailable ({status.errors.map((item) => item.code).join(", ")}
          ).
        </p>
      ) : null}
      {!status.latestSnapshotId ? (
        <Surface tone="subtle" padding="md">
          <p {...stylex.props(styles.empty)}>Waiting for the first completed provider sync.</p>
        </Surface>
      ) : null}
      {status.latestSnapshotId && status.accounts.length === 0 ? (
        <Surface tone="subtle" padding="md">
          <p {...stylex.props(styles.empty)}>
            No provider accounts were present in the latest staged snapshot.
          </p>
        </Surface>
      ) : null}
      <div {...stylex.props(styles.accountGrid)}>
        {status.accounts.map((account) => {
          const key = JSON.stringify([account.providerConnectionId, account.providerAccountId]);
          const matches = availableAccounts.filter(
            (candidate) => candidate.currency.toUpperCase() === account.currency.toUpperCase(),
          );
          const target = selected[key] ?? account.mapping?.ledgerAccountId ?? "";
          const pendingCreated = pendingCreatedMappings[key];
          const createValue = createValues[key] ?? {
            name: account.name,
            kind: null,
            currency: account.currency,
          };
          return (
            <Surface as="article" key={key} padding="md" tone="default">
              <div {...stylex.props(styles.account)}>
                <div {...stylex.props(styles.accountHead)}>
                  <div>
                    <h3 {...stylex.props(styles.accountName)}>{account.name}</h3>
                  </div>
                  <Status tone={account.mapping ? "success" : "neutral"}>
                    {account.mapping ? "Mapped" : "Unmapped"}
                  </Status>
                </div>
                <p {...stylex.props(styles.balance)}>
                  {account.balance}{" "}
                  <span {...stylex.props(styles.currency)}>{account.currency}</span>
                </p>
                <div {...stylex.props(styles.source)}>
                  <SourceStamp
                    source="Provider observation"
                    asOf={<Timestamp value={account.observedAt} />}
                    detail={`balance date ${new Date(account.balanceDate * 1000).toISOString().slice(0, 10)}`}
                  />
                </div>
                {account.mapping ? (
                  <div {...stylex.props(styles.mapping)}>
                    Current account:{" "}
                    {accounts.find((candidate) => candidate.id === account.mapping?.ledgerAccountId)
                      ?.name ?? "Selected account"}
                    .
                  </div>
                ) : null}
                {writable ? (
                  <Stack gap="md">
                    {matches.length ? (
                      <SelectField
                        label="Account"
                        required
                        value={target}
                        onChange={(value) => changed(key, value)}
                        options={matches.map((candidate) => ({
                          id: candidate.id,
                          label: `${candidate.name} · ${candidate.currency}`,
                        }))}
                        placeholder="Choose an account"
                        disabled={saving || loading || activeMappingKeys.has(key)}
                        hint={`Only ${account.currency} accounts can be selected.`}
                      />
                    ) : null}
                    {pendingCreated ? (
                      <div {...stylex.props(styles.createAccount)}>
                        <p {...stylex.props(styles.createHint)}>
                          Account added. Finish linking it to this bank account.
                        </p>
                        <details>
                          <summary>Source observation details</summary>
                          <p {...stylex.props(styles.createHint)}>
                            Observed <Timestamp value={pendingCreated.observedAt} />; balance date{" "}
                            {new Date(pendingCreated.balanceDate * 1000).toISOString().slice(0, 10)}
                            . Refresh to use the latest bank data.
                          </p>
                        </details>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={saving || loading || activeMappingKeys.has(key)}
                          onClick={() => {
                            void withMappingLock(key, () =>
                              saveMapping({
                                providerConnectionId: pendingCreated.providerConnectionId,
                                providerAccountId: pendingCreated.providerAccountId,
                                snapshotId: pendingCreated.snapshotId,
                                ledgerAccountId: pendingCreated.account.id,
                                expectedRevision: pendingCreated.expectedRevision,
                              }),
                            ).then((saved) => {
                              if (saved) {
                                changed(key, pendingCreated.account.id);
                                setPendingCreatedMappings((current) => {
                                  const next = { ...current };
                                  delete next[key];
                                  return next;
                                });
                              }
                            });
                          }}
                        >
                          {saving ? "Saving…" : "Retry account mapping"}
                        </Button>
                      </div>
                    ) : null}
                    {onCreateAccount && !pendingCreated && !account.mapping ? (
                      creatingKey === key ? (
                        <div {...stylex.props(styles.createAccount)}>
                          <AccountEditor
                            value={createValue}
                            onChange={(value) =>
                              setCreateValues((current) => ({ ...current, [key]: value }))
                            }
                            pending={saving || activeMappingKeys.has(key)}
                            submitLabel="Add account"
                            onSubmit={async (value) => {
                              if (value.kind === null) throw new Error("Choose an account kind.");
                              const kind = value.kind;
                              if (value.currency !== account.currency)
                                throw new Error(
                                  `Use the staged ${account.currency} currency code.`,
                                );
                              await withMappingLock(key, async () => {
                                const requestTuple = JSON.stringify([
                                  key,
                                  account.snapshotId,
                                  value.name.trim(),
                                  kind,
                                  value.currency,
                                ]);
                                const requestId =
                                  createRequestIds.current[requestTuple] ??
                                  (createRequestIds.current[requestTuple] = crypto.randomUUID());
                                const created = await onCreateAccount({
                                  requestId,
                                  name: value.name,
                                  kind,
                                  currency: value.currency,
                                });
                                setCreatedAccounts((current) => [
                                  ...current.filter((candidate) => candidate.id !== created.id),
                                  created,
                                ]);
                                changed(key, created.id);
                                const capturedMapping: PendingCreatedMapping = {
                                  account: created,
                                  providerConnectionId: account.providerConnectionId,
                                  providerAccountId: account.providerAccountId,
                                  snapshotId: account.snapshotId,
                                  expectedRevision: account.mapping?.revision ?? 0,
                                  observedAt: account.observedAt,
                                  balanceDate: account.balanceDate,
                                };
                                setPendingCreatedMappings((current) => ({
                                  ...current,
                                  [key]: capturedMapping,
                                }));
                                setCreatingKey(null);
                                const saved = await saveMapping({
                                  providerConnectionId: capturedMapping.providerConnectionId,
                                  providerAccountId: capturedMapping.providerAccountId,
                                  snapshotId: capturedMapping.snapshotId,
                                  ledgerAccountId: created.id,
                                  expectedRevision: capturedMapping.expectedRevision,
                                });
                                if (saved) {
                                  setPendingCreatedMappings((current) => {
                                    const next = { ...current };
                                    delete next[key];
                                    return next;
                                  });
                                }
                                return saved;
                              });
                            }}
                          />
                          <Button
                            type="button"
                            variant="quiet"
                            disabled={saving || activeMappingKeys.has(key)}
                            onClick={() => setCreatingKey(null)}
                          >
                            Cancel account creation
                          </Button>
                        </div>
                      ) : (
                        <div {...stylex.props(styles.createAccount)}>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={saving || loading || activeMappingKeys.has(key)}
                            onClick={() => {
                              setCreateValues((current) => ({
                                ...current,
                                [key]: current[key] ?? {
                                  name: account.name,
                                  kind: null,
                                  currency: account.currency,
                                },
                              }));
                              setCreatingKey(key);
                            }}
                          >
                            Add account
                          </Button>
                        </div>
                      )
                    ) : null}
                    {matches.length ? (
                      <Cluster justify="end">
                        <Button
                          disabled={
                            saving ||
                            loading ||
                            activeMappingKeys.has(key) ||
                            !target ||
                            !matches.some((candidate) => candidate.id === target)
                          }
                          onClick={() => {
                            void withMappingLock(key, () =>
                              saveMapping({
                                providerConnectionId: account.providerConnectionId,
                                providerAccountId: account.providerAccountId,
                                snapshotId: account.snapshotId,
                                ledgerAccountId: target,
                                expectedRevision: account.mapping?.revision ?? 0,
                              }),
                            ).then((saved) => {
                              if (saved) {
                                setPendingCreatedMappings((current) => {
                                  const next = { ...current };
                                  delete next[key];
                                  return next;
                                });
                              }
                            });
                          }}
                        >
                          {saving ? "Saving…" : account.mapping ? "Update mapping" : "Map account"}
                        </Button>
                      </Cluster>
                    ) : null}
                  </Stack>
                ) : null}
              </div>
            </Surface>
          );
        })}
      </div>
      {error ? (
        <p {...stylex.props(styles.error)} role="alert">
          {error}
        </p>
      ) : null}
      <Cluster justify="between">
        <SourceStamp
          source="Staged provider data"
          asOf={status.latestObservedAt ? <Timestamp value={status.latestObservedAt} /> : undefined}
          kind={status.sync.state === "partial" ? "pending" : "actual"}
        />
        <Button
          variant="secondary"
          size="compact"
          disabled={saving || loading}
          onClick={() => {
            onRefresh();
          }}
        >
          Refresh staged accounts
        </Button>
      </Cluster>
    </div>
  );
}
