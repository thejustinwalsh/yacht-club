"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { ViewSelection } from "@nkzw/fate";
import {
  createTaxAssumptionsClient,
  taxAssumptionsView,
  type HouseholdTaxAssumptionsRecord,
} from "../../packages/data/src/tax-assumptions-client";
import type {
  AssetTaxProfile,
  TaxAssumptionSetDto,
} from "../../packages/domain/src/tax-assumptions";
import { TaxAssumptionEditor } from "../../packages/ui/tax-assumption-fields";
import { Button, Cluster, Status, Surface } from "../../packages/ui";
import { SelectField } from "../../packages/ui/select";
import { styles } from "./tax-assumptions-panel.stylex";

const profileLabels: Record<AssetTaxProfile, string> = {
  "taxable-security": "Taxable security",
  "digital-asset": "Digital asset",
  "precious-metal": "Precious metal",
  other: "Other",
};

function formatDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function rateLabel(basisPoints: number | null): string {
  return basisPoints === null
    ? "Not provided"
    : `${(basisPoints / 100).toFixed(2).replace(/\.00$/, "")}%`;
}

function accountNames(ids: readonly string[], accounts: readonly { id: string; name: string }[]) {
  return ids.map(
    (id) => accounts.find((account) => account.id === id)?.name ?? "Unavailable account",
  );
}

function setOptionLabel(
  assumptions: TaxAssumptionSetDto,
  accounts: readonly { id: string; name: string }[],
): string {
  const through = assumptions.effectiveThrough
    ? formatDate(assumptions.effectiveThrough)
    : "No end date";
  const scope = accountNames(assumptions.accountIds, accounts);
  return `${formatDate(assumptions.effectiveFrom)} – ${through} · ${profileLabels[assumptions.assetTaxProfile]} · ${scope.length ? scope.join(", ") : "No accounts selected"}`;
}

function AssumptionSummary({
  assumptions,
  accounts,
  revision,
}: {
  assumptions: TaxAssumptionSetDto;
  accounts: readonly { id: string; name: string }[];
  revision: number;
}) {
  const names = accountNames(assumptions.accountIds, accounts);
  return (
    <div {...stylex.props(styles.summary)}>
      <div {...stylex.props(styles.scopeLine)}>
        <div>
          <p {...stylex.props(styles.eyebrow)}>Policy scope</p>
          <p {...stylex.props(styles.scopeValue)}>
            {formatDate(assumptions.effectiveFrom)} –{" "}
            {assumptions.effectiveThrough
              ? formatDate(assumptions.effectiveThrough)
              : "No end date"}
          </p>
        </div>
        <div {...stylex.props(styles.statusBlock)}>
          <Status>{assumptions.status === "approved" ? "Reviewed" : "Draft"}</Status>
          <span {...stylex.props(styles.revision)}>Revision {revision}</span>
        </div>
      </div>

      <dl {...stylex.props(styles.metadata)}>
        <div>
          <dt {...stylex.props(styles.metaLabel)}>Asset tax profile</dt>
          <dd {...stylex.props(styles.metaValue)}>{profileLabels[assumptions.assetTaxProfile]}</dd>
        </div>
        <div>
          <dt {...stylex.props(styles.metaLabel)}>Accounts</dt>
          <dd {...stylex.props(styles.metaValue)}>
            {names.length ? names.join(", ") : "No accounts selected"}
          </dd>
        </div>
      </dl>

      <div {...stylex.props(styles.rateList)} aria-label="Tax rate components">
        {assumptions.components.length ? (
          assumptions.components.map((component) => (
            <div {...stylex.props(styles.rateRow)} key={component.id}>
              <div {...stylex.props(styles.rateTitle)}>
                <span>{component.jurisdiction || "Unnamed jurisdiction"}</span>
                <span {...stylex.props(styles.treatment)}>
                  {component.treatment === "supported"
                    ? "Supported rates"
                    : component.treatment === "not-applicable"
                      ? "Not applicable"
                      : "Unknown"}
                </span>
              </div>
              {component.treatment === "supported" ? (
                <dl {...stylex.props(styles.rateValues)}>
                  <div>
                    <dt {...stylex.props(styles.metaLabel)}>Short term</dt>
                    <dd {...stylex.props(styles.rateValue)}>
                      {rateLabel(component.shortTermRateBps)}
                    </dd>
                  </div>
                  <div>
                    <dt {...stylex.props(styles.metaLabel)}>Long term</dt>
                    <dd {...stylex.props(styles.rateValue)}>
                      {rateLabel(component.longTermRateBps)}
                    </dd>
                  </div>
                </dl>
              ) : null}
            </div>
          ))
        ) : (
          <p {...stylex.props(styles.noRates)}>No rate components are recorded.</p>
        )}
      </div>
    </div>
  );
}

export function TaxAssumptionsPanel({
  householdId,
  accounts,
  onSaved,
}: {
  onSaved?: () => void;
  householdId: string;
  accounts: readonly { id: string; name: string }[];
}) {
  const [client] = useState(createTaxAssumptionsClient);
  const [record, setRecord] = useState<HouseholdTaxAssumptionsRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<{
    value: TaxAssumptionSetDto;
    revision: number;
  } | null>(null);
  const requestId = useRef<string | null>(null);
  const reload = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      try {
        const refs = await client.request(
          {
            taxAssumptions: { args: { householdId }, view: taxAssumptionsView },
          },
          { mode: "network-only" },
        );
        const snapshot = await client.readView<
          HouseholdTaxAssumptionsRecord,
          ViewSelection<typeof taxAssumptionsView>,
          typeof taxAssumptionsView
        >(taxAssumptionsView, refs.taxAssumptions);
        if (!signal?.aborted) setRecord(snapshot.data);
      } catch {
        if (!signal?.aborted) {
          setRecord(null);
          setError("Tax assumptions could not be loaded. Check your access and reload.");
        }
      }
    },
    [client, householdId],
  );
  useEffect(() => {
    const abort = new AbortController();
    void reload(abort.signal);
    return () => abort.abort();
  }, [reload]);
  const readOnly = record?.role === "read-only";
  const savedSets = record?.assumptions ?? [];
  const selected = savedSets.find((saved) => saved.assumptions.id === selectedId) ?? savedSets[0];

  const start = () => {
    requestId.current = null;
    setError(null);
    setEditor({
      revision: 0,
      value: {
        id: crypto.randomUUID(),
        effectiveFrom: "",
        effectiveThrough: null,
        status: "draft",
        assetTaxProfile: "other",
        accountIds: [],
        sourceEvidence: [],
        components: [
          {
            id: crypto.randomUUID(),
            jurisdiction: "",
            treatment: "unknown",
            sourceEvidenceId: null,
            shortTermRateBps: null,
            longTermRateBps: null,
          },
        ],
      },
    });
  };

  return (
    <Surface padding="md">
      <section
        id="tax-assumptions"
        tabIndex={-1}
        {...stylex.props(styles.section)}
        aria-label="Tax assumptions"
      >
        <Cluster>
          <h2 {...stylex.props(styles.heading)}>Tax assumptions</h2>
          {record && !readOnly && !editor ? (
            <Button variant="secondary" onClick={start} disabled={accounts.length === 0}>
              Add assumptions
            </Button>
          ) : null}
        </Cluster>
        {error && !editor ? (
          <p role="alert" {...stylex.props(styles.alert)}>
            {error}
          </p>
        ) : null}
        {!record ? (
          <>
            {!error ? (
              <p role="status">Loading assumptions…</p>
            ) : (
              <Button onClick={() => void reload()}>Reload assumptions</Button>
            )}
          </>
        ) : (
          <>
            {!accounts.length ? (
              <p {...stylex.props(styles.notice)}>
                Add an account before defining its tax assumptions.
              </p>
            ) : null}
            {!savedSets.length && !editor ? (
              <p {...stylex.props(styles.notice)}>
                No tax assumptions are saved. Estimates need dated rates and supporting sources.
              </p>
            ) : null}
            {!editor && selected ? (
              <div {...stylex.props(styles.savedSet)}>
                <SelectField
                  label="Saved assumptions"
                  onChange={setSelectedId}
                  options={savedSets.map((saved) => ({
                    id: saved.assumptions.id,
                    label: setOptionLabel(saved.assumptions, accounts),
                  }))}
                  value={selected.assumptions.id}
                />
                <AssumptionSummary
                  assumptions={selected.assumptions}
                  accounts={accounts}
                  revision={selected.revision}
                />
                <div {...stylex.props(styles.actions)}>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setError(null);
                      requestId.current = null;
                      setEditor({ value: selected.assumptions, revision: selected.revision });
                    }}
                  >
                    {readOnly ? "View assumptions" : "View/edit"}
                  </Button>
                </div>
              </div>
            ) : null}
            {editor ? (
              <TaxAssumptionEditor
                key={`${editor.value.id}:${editor.revision}`}
                value={editor.value}
                accounts={accounts}
                readOnly={
                  !!readOnly || (editor.value.status === "approved" && record.role !== "owner")
                }
                canApprove={record.role === "owner"}
                pending={pending}
                error={error ?? undefined}
                onCancel={() => {
                  setEditor(null);
                  setError(null);
                  requestId.current = null;
                }}
                onChange={(value) => {
                  requestId.current = null;
                  setError(null);
                  setEditor({ ...editor, value });
                }}
                onSubmit={async (assumptions) => {
                  setPending(true);
                  setError(null);
                  requestId.current ??= crypto.randomUUID();
                  try {
                    const result = await client.mutations.taxAssumptions.save({
                      input: {
                        householdId,
                        requestId: requestId.current,
                        expectedRevision: editor.revision,
                        assumptions,
                      },
                      view: taxAssumptionsView,
                    });
                    if (result.error || !result.result) throw Error("Save not confirmed");
                    setRecord(result.result);
                    setSelectedId(assumptions.id);
                    onSaved?.();
                    setEditor(null);
                    requestId.current = null;
                  } catch {
                    setError(
                      "Save was not confirmed. Your changes are still here. Reload saved assumptions before resolving a conflicting revision.",
                    );
                    throw Error("Save was not confirmed.");
                  } finally {
                    setPending(false);
                  }
                }}
              />
            ) : null}
            {editor && error ? (
              <div {...stylex.props(styles.actions)}>
                <Button variant="secondary" disabled={pending} onClick={() => void reload()}>
                  Reload saved assumptions
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </Surface>
  );
}
