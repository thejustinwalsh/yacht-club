"use client";

import { useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  buildRobinhoodActivation,
  parseRobinhoodActivationReview,
  robinhoodActivityKey,
  type RobinhoodActivationContext,
  type RobinhoodActivationReview,
} from "../../packages/domain/src/robinhood-activation.ts";
import { projectRemainingInvestmentLots } from "../../packages/domain/src/investment-dispositions.ts";
import type { FixedQuantityDto } from "../../packages/domain/src/investment-rules.ts";
import type {
  RobinhoodActivityPreview,
  RobinhoodActivityRow,
} from "../../packages/domain/src/robinhood-activity.ts";
import { Button, Cluster, Field, Stack, Surface } from "../../packages/ui";
import { MoneyField } from "../../packages/ui/money-field.tsx";
import { SelectField } from "../../packages/ui/select.tsx";
import { tokens } from "../../packages/ui/tokens.stylex";

const pageSize = 50;
const styles = stylex.create({
  title: { margin: 0, fontFamily: tokens.fontHeading, fontSize: "1.125rem", fontWeight: 650 },
  sectionTitle: { margin: 0, fontFamily: tokens.fontHeading, fontSize: "1rem", fontWeight: 650 },
  note: { margin: 0, color: tokens.colorTextMuted, fontSize: "0.8125rem", lineHeight: 1.45 },
  meta: {
    margin: 0,
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    fontVariantNumeric: "tabular-nums",
  },
  group: { display: "grid", gap: tokens.space3, minWidth: 0 },
  mappings: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 15rem), 1fr))",
    gap: tokens.space3,
  },
  allocation: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 13rem), 1fr))",
    gap: tokens.space3,
    alignItems: "start",
    borderBlockEnd: `1px solid ${tokens.colorBorder}`,
    paddingBlock: tokens.space3,
  },
  matchRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 16rem), 1fr))",
    gap: tokens.space3,
    alignItems: "end",
    borderBlockEnd: `1px solid ${tokens.colorBorder}`,
    paddingBlock: tokens.space2,
  },
  checkbox: {
    display: "flex",
    alignItems: "flex-start",
    gap: tokens.space3,
    minHeight: 44,
    color: tokens.colorText,
    fontSize: "0.875rem",
    lineHeight: 1.4,
    cursor: "pointer",
  },
  checkboxInput: {
    flex: "none",
    width: 20,
    height: 20,
    margin: 0,
    accentColor: tokens.colorPrimary,
  },
  error: { margin: 0, color: tokens.colorDanger, fontSize: "0.875rem", lineHeight: 1.45 },
  rule: {
    border: 0,
    borderBlockStart: `1px solid ${tokens.colorBorder}`,
    width: "100%",
    margin: 0,
  },
});

type AllocationDraft = {
  target: string;
  quantityText: string;
  allocatedCostBasis: string | null;
};
type SaleDraft = { row: number; allocations: AllocationDraft[] };

/** Explicit, bounded review for turning an immutable source report into investment holdings. */
export function RobinhoodActivationReviewPanel({
  householdId,
  reportId,
  preview,
  context,
  reportLabels,
  onActivate,
  disabled = false,
}: {
  householdId: string;
  reportId: string;
  preview: RobinhoodActivityPreview;
  context?: RobinhoodActivationContext;
  reportLabels?: Readonly<Record<string, string>>;
  onActivate(review: RobinhoodActivationReview): Promise<void>;
  disabled?: boolean;
}) {
  return (
    <RobinhoodActivationReviewPanelContent
      key={JSON.stringify([householdId, reportId])}
      householdId={householdId}
      reportId={reportId}
      preview={preview}
      context={context}
      reportLabels={reportLabels}
      onActivate={onActivate}
      disabled={disabled}
    />
  );
}

function RobinhoodActivationReviewPanelContent({
  householdId,
  reportId,
  preview,
  context,
  reportLabels,
  onActivate,
  disabled = false,
}: {
  householdId: string;
  reportId: string;
  preview: RobinhoodActivityPreview;
  context?: RobinhoodActivationContext;
  reportLabels?: Readonly<Record<string, string>>;
  onActivate(review: RobinhoodActivationReview): Promise<void>;
  disabled?: boolean;
}) {
  const [mappingDraft, setMappingDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      [...new Set(preview.rows.filter(isTrade).map((row) => row.instrument))].map((symbol) => [
        symbol,
        symbol,
      ]),
    ),
  );
  const [ignored, setIgnored] = useState<Set<number>>(() => new Set());
  const [unknownPage, setUnknownPage] = useState(0);
  const [mappingPage, setMappingPage] = useState(0);
  const [matchPage, setMatchPage] = useState(0);
  const [exactMatchChoice, setExactMatchChoice] = useState<"" | "match" | "separate">("");
  const [ambiguousChoices, setAmbiguousChoices] = useState<Record<number, string>>({});
  const [salePage, setSalePage] = useState(0);
  const [saleDrafts, setSaleDrafts] = useState<SaleDraft[]>(() =>
    preview.rows.filter(isSell).map((row) => ({ row: row.row, allocations: [] })),
  );
  const [selectedSale, setSelectedSale] = useState(
    () => preview.rows.find(isSell)?.row.toString() ?? "",
  );
  const [basisConfirmed, setBasisConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);

  const priorEventsByKey = new Map<string, NonNullable<typeof context>["events"][number][]>();
  for (const event of context?.events ?? []) {
    if (event.reportId === reportId) continue;
    const key = robinhoodActivityKey(event.activity);
    priorEventsByKey.set(key, [...(priorEventsByKey.get(key) ?? []), event]);
  }
  const incomingRowsByKey = new Map<string, RobinhoodActivityRow[]>();
  for (const row of preview.rows) {
    const key = robinhoodActivityKey(row);
    incomingRowsByKey.set(key, [...(incomingRowsByKey.get(key) ?? []), row]);
  }
  const eventId = (event: NonNullable<typeof context>["events"][number]) =>
    `${event.reportId}:${event.row}`;
  const exactCandidates = preview.rows.flatMap((row) => {
    const key = robinhoodActivityKey(row);
    const sourceRows = incomingRowsByKey.get(key) ?? [];
    const events = priorEventsByKey.get(key) ?? [];
    return sourceRows.length === 1 && events.length === 1 ? [{ row, event: events[0]! }] : [];
  });
  const ambiguousRows = preview.rows.flatMap((row) => {
    const key = robinhoodActivityKey(row);
    const sourceRows = incomingRowsByKey.get(key) ?? [];
    const events = priorEventsByKey.get(key) ?? [];
    return events.length > 0 && !(sourceRows.length === 1 && events.length === 1)
      ? [{ row, events }]
      : [];
  });
  const selectedMatches = new Map<number, NonNullable<typeof context>["events"][number]>();
  if (exactMatchChoice === "match")
    for (const candidate of exactCandidates)
      selectedMatches.set(candidate.row.row, candidate.event);
  for (const { row, events } of ambiguousRows) {
    const selected = ambiguousChoices[row.row];
    const event = events.find((candidate) => eventId(candidate) === selected);
    if (event) selectedMatches.set(row.row, event);
  }
  const distinctRows = [
    ...(exactMatchChoice === "separate" ? exactCandidates.map(({ row }) => row.row) : []),
    ...ambiguousRows
      .filter(({ row }) => ambiguousChoices[row.row] === "separate")
      .map(({ row }) => row.row),
  ];
  const matchedRows = [...selectedMatches].map(([row, event]) => ({
    row,
    reportId: event.reportId,
    sourceRow: event.row,
  }));
  const matchedRowNumbers = new Set(selectedMatches.keys());
  const matchedAssetByInstrument = new Map<string, Set<string>>();
  for (const [rowNumber, event] of selectedMatches) {
    const row = preview.rows.find((candidate) => candidate.row === rowNumber);
    if (row && isTrade(row) && event.assetId) {
      const values = matchedAssetByInstrument.get(row.instrument) ?? new Set<string>();
      values.add(event.assetId);
      matchedAssetByInstrument.set(row.instrument, values);
    }
  }
  const mappingConflicts = [...matchedAssetByInstrument].filter(([, values]) => values.size > 1);
  const buys = preview.rows.filter(isBuy);
  const newBuys = buys.filter((row) => !matchedRowNumbers.has(row.row));
  const sells = preview.rows.filter((row) => isSell(row) && !matchedRowNumbers.has(row.row));
  const issueRows = new Set(preview.issues.map((issue) => issue.row));
  const unknownRows = preview.rows.filter(
    (row) =>
      row.kind === "needs-review" && issueRows.has(row.row) && !matchedRowNumbers.has(row.row),
  );
  const shownUnknown = unknownRows.slice(unknownPage * pageSize, (unknownPage + 1) * pageSize);
  const activeSale =
    sells.find((sale) => sale.row.toString() === selectedSale) ??
    sells[salePage * pageSize] ??
    sells[0];
  const activeDraft = activeSale
    ? saleDrafts.find((sale) => sale.row === activeSale.row)
    : undefined;
  const mappingSymbols = [
    ...new Set(
      preview.rows
        .filter(
          (row) =>
            isTrade(row) &&
            (!matchedRowNumbers.has(row.row) || !selectedMatches.get(row.row)?.assetId),
        )
        .map((row) => row.instrument),
    ),
  ];
  const allTradeSymbols = [...new Set(preview.rows.filter(isTrade).map((row) => row.instrument))];
  const visibleMappings = mappingSymbols.slice(
    mappingPage * pageSize,
    (mappingPage + 1) * pageSize,
  );
  const visibleSales = sells.slice(salePage * pageSize, (salePage + 1) * pageSize);
  const matchReviewRows = [
    ...exactCandidates.map(({ row, event }) => ({ kind: "exact" as const, row, event })),
    ...ambiguousRows.map(({ row, events }) => ({ kind: "ambiguous" as const, row, events })),
  ].sort((left, right) => left.row.row - right.row.row);
  const visibleMatchRows = matchReviewRows.slice(matchPage * pageSize, (matchPage + 1) * pageSize);
  const remainingLots = context
    ? projectRemainingInvestmentLots({ lots: context.lots, allocations: context.allocations })
        .remainingLots
    : [];
  const hasPriorHoldings = Boolean(context?.events.length || context?.lots.length);
  const purchaseCountLabel = hasPriorHoldings
    ? `${newBuys.length} new ${newBuys.length === 1 ? "purchase" : "purchases"}`
    : `${buys.length} ${buys.length === 1 ? "purchase" : "purchases"}`;

  function edited() {
    requestId.current = null;
    setError(null);
  }
  function updateSale(row: number, next: (draft: SaleDraft) => SaleDraft) {
    edited();
    setSaleDrafts((current) => current.map((draft) => (draft.row === row ? next(draft) : draft)));
  }
  function parseQuantityText(text: string): FixedQuantityDto {
    const value = text.trim();
    if (value.length > 128) throw new Error("Quantity is too long.");
    const match = /^(?:0|[1-9]\d*)(?:\.(\d{1,18}))?$/.exec(value);
    if (!match) throw new Error("Enter a positive quantity with up to 18 decimal places.");
    const scale = match[1]?.length ?? 0;
    const atoms = value.replace(".", "");
    if (BigInt(atoms) <= 0n) throw new Error("Quantity must be greater than zero.");
    return { atoms: BigInt(atoms).toString(), scale };
  }
  async function activate() {
    if (disabled || pending) return;
    setPending(true);
    setError(null);
    try {
      requestId.current ??= crypto.randomUUID();
      if (mappingConflicts.length)
        throw new Error(
          `Matched activity maps ${mappingConflicts[0]![0]} to conflicting assets. Review the matches first.`,
        );
      if (ambiguousRows.some(({ row }) => !ambiguousChoices[row.row]))
        throw new Error("Choose a prior event or keep each repeated row separate.");
      if (exactCandidates.length && !exactMatchChoice)
        throw new Error("Choose whether to use exact matches or record those rows separately.");
      const review = parseRobinhoodActivationReview({
        householdId,
        reportId,
        requestId: requestId.current,
        assetMappings: allTradeSymbols.map((instrument) => ({
          instrument,
          assetId:
            [...(matchedAssetByInstrument.get(instrument) ?? [])][0] ??
            mappingDraft[instrument]?.trim() ??
            "",
        })),
        ignoredRows: [...ignored].filter((row) => !matchedRowNumbers.has(row)),
        ...(matchedRows.length ? { matchedRows } : {}),
        ...(distinctRows.length ? { distinctRows } : {}),
        sales: saleDrafts
          .filter((sale) => !matchedRowNumbers.has(sale.row))
          .map((sale) => ({
            row: sale.row,
            allocations: sale.allocations.map((allocation) => {
              if (!allocation.target)
                throw new Error(`Choose a purchase lot for sale row ${sale.row}.`);
              const allocatedCostBasis = allocation.allocatedCostBasis;
              if (allocatedCostBasis === null)
                throw new Error(`Enter allocated cost basis for sale row ${sale.row}.`);
              const target = allocation.target.startsWith("existing:")
                ? { existingLotId: allocation.target.slice("existing:".length) }
                : { purchaseRow: Number(allocation.target.slice("purchase:".length)) };
              return {
                ...target,
                quantity: parseQuantityText(allocation.quantityText),
                allocatedCostBasis: { currency: "USD", minor: allocatedCostBasis },
              };
            }),
          })),
        confirmAcquisitionBasis: basisConfirmed,
      });
      buildRobinhoodActivation({ reportId, preview, review, ...(context ? { context } : {}) });
      await onActivate(review);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Review could not be activated. Check the entries and try again.",
      );
    } finally {
      setPending(false);
    }
  }

  const matchedAsset = activeSale
    ? [...(matchedAssetByInstrument.get(activeSale.instrument) ?? [])][0]
    : undefined;
  const assetForSale = activeSale
    ? (matchedAsset ?? mappingDraft[activeSale.instrument]?.trim() ?? "")
    : "";
  const eligibleBuys = activeSale
    ? buys.filter(
        (buy) =>
          !matchedRowNumbers.has(buy.row) &&
          buy.activityOn <= activeSale.activityOn &&
          buy.instrument === activeSale.instrument,
      )
    : [];
  const eligibleExistingLots = activeSale
    ? remainingLots.filter(
        (lot) => lot.acquiredOn <= activeSale.activityOn && lot.assetId === assetForSale,
      )
    : [];
  const usedTargets = new Set(
    activeDraft?.allocations.map((allocation) => allocation.target).filter(Boolean),
  );
  const selectedAllocationOptions = [
    ...eligibleBuys.map((buy) => ({
      id: `purchase:${buy.row}`,
      label: `Row ${buy.row} · ${buy.activityOn} · ${qtyLabel(buy.quantity)} units`,
    })),
    ...eligibleExistingLots.map((lot) => ({
      id: `existing:${lot.id}`,
      label: `${lot.assetId} · ${lot.acquiredOn} · ${qtyLabel(lot.quantity)} units remaining`,
    })),
  ];
  const matchEventLabels = new Map(
    (context?.events ?? []).map(
      (event) =>
        [
          eventId(event),
          `${reportLabels?.[event.reportId] ?? "Previously imported activity"} · row ${event.row}`,
        ] as const,
    ),
  );
  const mappingAsset = (instrument: string) =>
    [...(matchedAssetByInstrument.get(instrument) ?? [])][0] ?? mappingDraft[instrument] ?? "";

  return (
    <Surface as="section" padding="md" aria-label="Activate Robinhood holdings">
      <Stack gap="md">
        <Cluster justify="between" align="start">
          <Stack gap="xs">
            <h2 {...stylex.props(styles.title)}>Activate holdings</h2>
            <p {...stylex.props(styles.meta)}>
              {purchaseCountLabel} · {sells.length} {sells.length === 1 ? "sale" : "sales"}
            </p>
          </Stack>
        </Cluster>

        {exactCandidates.length || ambiguousRows.length ? (
          <div {...stylex.props(styles.group)}>
            <h3 {...stylex.props(styles.sectionTitle)}>Review repeated activity</h3>
            <p {...stylex.props(styles.note)}>
              Exact matches are suggestions only. Confirm a match to reuse prior activity, or mark
              the row as a separate event.
            </p>
            {exactCandidates.length ? (
              <SelectField
                label="Repeated activity"
                value={exactMatchChoice}
                placeholder="Choose how to handle exact candidates"
                options={[
                  {
                    id: "match",
                    label: `Use exact matches for ${exactCandidates.length} unambiguous ${exactCandidates.length === 1 ? "row" : "rows"}`,
                  },
                  { id: "separate", label: "Record as separate events" },
                ]}
                disabled={disabled || pending}
                onChange={(value) => {
                  edited();
                  setExactMatchChoice(value === "match" ? "match" : "separate");
                }}
              />
            ) : null}
            {visibleMatchRows.map((candidate) => {
              const { row } = candidate;
              if (candidate.kind === "exact")
                return (
                  <div key={row.row} {...stylex.props(styles.matchRow)}>
                    <p {...stylex.props(styles.meta)}>
                      Row {row.row} · {row.activityOn} · {row.code || row.kind} ·{" "}
                      {row.instrument || row.description}
                    </p>
                    <p {...stylex.props(styles.note)}>
                      Matches:{" "}
                      {matchEventLabels.get(eventId(candidate.event)) ??
                        `Previously imported activity · row ${candidate.event.row}`}
                    </p>
                  </div>
                );
              const { events } = candidate;
              const selected = ambiguousChoices[row.row] ?? "";
              const usedEventIds = new Set(
                Object.entries(ambiguousChoices)
                  .filter(([sourceRow]) => Number(sourceRow) !== row.row)
                  .map(([, event]) => event)
                  .filter((value) => value && value !== "separate"),
              );
              return (
                <div key={row.row} {...stylex.props(styles.matchRow)}>
                  <p {...stylex.props(styles.meta)}>
                    Row {row.row} · {row.activityOn} · {row.code || row.kind} ·{" "}
                    {row.instrument || row.description}
                  </p>
                  <SelectField
                    label="Prior activity"
                    value={selected}
                    placeholder="Choose a match or separate event"
                    options={[
                      ...events.map((event) => ({
                        id: eventId(event),
                        label:
                          matchEventLabels.get(eventId(event)) ??
                          `Previously imported activity · row ${event.row}`,
                        disabled: usedEventIds.has(eventId(event)),
                      })),
                      { id: "separate", label: "Keep as a separate event" },
                    ]}
                    disabled={disabled || pending}
                    onChange={(value) => {
                      edited();
                      setAmbiguousChoices((current) => ({ ...current, [row.row]: value }));
                    }}
                  />
                </div>
              );
            })}
            {matchReviewRows.length > pageSize ? (
              <Cluster justify="between">
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={matchPage === 0 || disabled || pending}
                  onClick={() => setMatchPage((page) => page - 1)}
                >
                  Previous matches
                </Button>
                <span {...stylex.props(styles.meta)}>
                  Matches {matchPage * pageSize + 1}–
                  {Math.min((matchPage + 1) * pageSize, matchReviewRows.length)} of{" "}
                  {matchReviewRows.length}
                </span>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={
                    (matchPage + 1) * pageSize >= matchReviewRows.length || disabled || pending
                  }
                  onClick={() => setMatchPage((page) => page + 1)}
                >
                  Next matches
                </Button>
              </Cluster>
            ) : null}
            {mappingConflicts.length ? (
              <p role="alert" {...stylex.props(styles.error)}>
                These exact matches disagree on asset mapping:{" "}
                {mappingConflicts.map(([instrument]) => instrument).join(", ")}.
              </p>
            ) : null}
          </div>
        ) : null}

        <div {...stylex.props(styles.group)}>
          <h3 {...stylex.props(styles.sectionTitle)}>Match assets</h3>
          <p {...stylex.props(styles.note)}>Confirm the asset symbol for each source instrument.</p>
          <div {...stylex.props(styles.mappings)}>
            {visibleMappings.map((instrument) => (
              <Field
                key={instrument}
                label={`Asset for ${instrument}`}
                required
                hint={
                  matchedAssetByInstrument.get(instrument)?.size
                    ? `This instrument uses matched asset ${mappingAsset(instrument)}.`
                    : undefined
                }
              >
                <input
                  autoComplete="off"
                  value={mappingAsset(instrument)}
                  disabled={
                    disabled || pending || Boolean(matchedAssetByInstrument.get(instrument)?.size)
                  }
                  maxLength={128}
                  onChange={(event) => {
                    edited();
                    setMappingDraft((current) => ({
                      ...current,
                      [instrument]: event.target.value,
                    }));
                  }}
                />
              </Field>
            ))}
          </div>
          {mappingSymbols.length > pageSize ? (
            <Cluster justify="between">
              <Button
                variant="secondary"
                size="compact"
                disabled={mappingPage === 0 || disabled || pending}
                onClick={() => setMappingPage((page) => page - 1)}
              >
                Previous assets
              </Button>
              <span {...stylex.props(styles.meta)}>
                Assets {mappingPage * pageSize + 1}–
                {Math.min((mappingPage + 1) * pageSize, mappingSymbols.length)} of{" "}
                {mappingSymbols.length}
              </span>
              <Button
                variant="secondary"
                size="compact"
                disabled={
                  (mappingPage + 1) * pageSize >= mappingSymbols.length || disabled || pending
                }
                onClick={() => setMappingPage((page) => page + 1)}
              >
                Next assets
              </Button>
            </Cluster>
          ) : null}
        </div>

        {unknownRows.length ? (
          <div {...stylex.props(styles.group)}>
            <h3 {...stylex.props(styles.sectionTitle)}>Unrecognized activity</h3>
            <p {...stylex.props(styles.note)}>Ignored rows will not change shares or cost basis.</p>
            <Stack gap="xs">
              {shownUnknown.map((row) => (
                <UnknownRow
                  key={row.row}
                  row={row}
                  checked={ignored.has(row.row)}
                  disabled={disabled || pending}
                  onChange={(checked) => {
                    edited();
                    setIgnored((current) => {
                      const next = new Set(current);
                      if (checked) next.add(row.row);
                      else next.delete(row.row);
                      return next;
                    });
                  }}
                />
              ))}
            </Stack>
            {unknownRows.length > pageSize ? (
              <Cluster justify="between">
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={unknownPage === 0 || disabled || pending}
                  onClick={() => setUnknownPage((page) => page - 1)}
                >
                  Previous rows
                </Button>
                <span {...stylex.props(styles.meta)}>
                  Rows {unknownPage * pageSize + 1}–
                  {Math.min((unknownPage + 1) * pageSize, unknownRows.length)} of{" "}
                  {unknownRows.length}
                </span>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={
                    (unknownPage + 1) * pageSize >= unknownRows.length || disabled || pending
                  }
                  onClick={() => setUnknownPage((page) => page + 1)}
                >
                  Next rows
                </Button>
              </Cluster>
            ) : null}
          </div>
        ) : null}

        {sells.length ? (
          <div {...stylex.props(styles.group)}>
            <h3 {...stylex.props(styles.sectionTitle)}>Allocate sales</h3>
            <p {...stylex.props(styles.note)}>
              Choose the purchase lots for each sale. Quantities and basis must cover the full sale.
            </p>
            <Cluster align="end">
              <div style={{ flex: 1, minWidth: 0 }}>
                <SelectField
                  label="Sale"
                  value={activeSale?.row.toString() ?? ""}
                  options={visibleSales.map((sale) => ({
                    id: sale.row.toString(),
                    label: `Row ${sale.row} · ${sale.activityOn} · ${sale.instrument} · ${qtyLabel(sale.quantity)} units`,
                  }))}
                  onChange={setSelectedSale}
                  disabled={disabled || pending}
                />
              </div>
              {sells.length > pageSize ? (
                <Cluster>
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={salePage === 0 || disabled || pending}
                    onClick={() => {
                      const next = Math.max(0, salePage - 1);
                      setSalePage(next);
                      setSelectedSale(sells[next * pageSize]?.row.toString() ?? "");
                    }}
                  >
                    Previous sales
                  </Button>
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={(salePage + 1) * pageSize >= sells.length || disabled || pending}
                    onClick={() => {
                      const next = salePage + 1;
                      setSalePage(next);
                      setSelectedSale(sells[next * pageSize]?.row.toString() ?? "");
                    }}
                  >
                    Next sales
                  </Button>
                </Cluster>
              ) : null}
            </Cluster>
            {activeSale && activeDraft ? (
              <Stack gap="sm">
                <p {...stylex.props(styles.meta)}>
                  Sale row {activeSale.row} · {activeSale.activityOn} ·{" "}
                  {qtyLabel(activeSale.quantity)} units
                </p>
                {activeDraft.allocations.map((allocation, index) => (
                  <div key={`${activeSale.row}-${index}`} {...stylex.props(styles.allocation)}>
                    <SelectField
                      label="Purchase lot"
                      value={allocation.target}
                      placeholder={
                        eligibleExistingLots.length
                          ? "Choose a purchase row or holding"
                          : "Choose a purchase row"
                      }
                      options={selectedAllocationOptions.map((option) => ({
                        ...option,
                        disabled: usedTargets.has(option.id) && option.id !== allocation.target,
                      }))}
                      onChange={(value) =>
                        updateSale(activeSale.row, (draft) => ({
                          ...draft,
                          allocations: draft.allocations.map((item, i) =>
                            i === index ? { ...item, target: value } : item,
                          ),
                        }))
                      }
                      disabled={disabled || pending}
                    />
                    <Field label="Quantity">
                      <input
                        inputMode="decimal"
                        maxLength={128}
                        value={allocation.quantityText}
                        disabled={disabled || pending}
                        placeholder="0.00000000"
                        onChange={(event) =>
                          updateSale(activeSale.row, (draft) => ({
                            ...draft,
                            allocations: draft.allocations.map((item, i) =>
                              i === index ? { ...item, quantityText: event.target.value } : item,
                            ),
                          }))
                        }
                      />
                    </Field>
                    <MoneyField
                      label="Allocated cost basis"
                      currency="USD"
                      minor={allocation.allocatedCostBasis}
                      showCurrencyHint={false}
                      disabled={disabled || pending}
                      onChange={(minor) =>
                        updateSale(activeSale.row, (draft) => ({
                          ...draft,
                          allocations: draft.allocations.map((item, i) =>
                            i === index ? { ...item, allocatedCostBasis: minor } : item,
                          ),
                        }))
                      }
                    />
                    <Button
                      variant="quiet"
                      size="compact"
                      disabled={disabled || pending}
                      onClick={() =>
                        updateSale(activeSale.row, (draft) => ({
                          ...draft,
                          allocations: draft.allocations.filter((_, i) => i !== index),
                        }))
                      }
                    >
                      Remove allocation
                    </Button>
                  </div>
                ))}
                <Cluster>
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={
                      disabled ||
                      pending ||
                      !selectedAllocationOptions.some((option) => !usedTargets.has(option.id))
                    }
                    onClick={() =>
                      updateSale(activeSale.row, (draft) => ({
                        ...draft,
                        allocations: [
                          ...draft.allocations,
                          { target: "", quantityText: "", allocatedCostBasis: null },
                        ],
                      }))
                    }
                  >
                    Add lot allocation
                  </Button>
                </Cluster>
              </Stack>
            ) : null}
          </div>
        ) : null}

        <hr {...stylex.props(styles.rule)} />
        <label {...stylex.props(styles.checkbox)}>
          <input
            type="checkbox"
            {...stylex.props(styles.checkboxInput)}
            checked={basisConfirmed}
            disabled={disabled || pending}
            onChange={(event) => {
              edited();
              setBasisConfirmed(event.target.checked);
            }}
          />
          <span>Use each purchase debit as its acquisition cost basis.</span>
        </label>
        {error ? (
          <p role="alert" {...stylex.props(styles.error)}>
            {error}
          </p>
        ) : null}
        <Cluster justify="end">
          <Button
            onClick={activate}
            disabled={
              disabled ||
              pending ||
              !basisConfirmed ||
              (buys.length === 0 && !(context?.events.length || context?.lots.length)) ||
              mappingConflicts.length > 0
            }
          >
            {pending ? "Activating…" : "Activate holdings"}
          </Button>
        </Cluster>
      </Stack>
    </Surface>
  );
}

function UnknownRow({
  row,
  checked,
  disabled,
  onChange,
}: {
  row: RobinhoodActivityRow;
  checked: boolean;
  disabled: boolean;
  onChange(checked: boolean): void;
}) {
  return (
    <label {...stylex.props(styles.checkbox)}>
      <input
        type="checkbox"
        {...stylex.props(styles.checkboxInput)}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        Row {row.row} · {row.activityOn} · {row.code || "Unknown code"} ·{" "}
        {row.description || row.instrument || "Unrecognized event"} — does not change shares or cost
        basis
      </span>
    </label>
  );
}

function isBuy(row: RobinhoodActivityRow): boolean {
  return row.kind === "buy";
}
function isSell(row: RobinhoodActivityRow): boolean {
  return row.kind === "sell";
}
function isTrade(row: RobinhoodActivityRow): boolean {
  return isBuy(row) || isSell(row);
}
function qtyLabel(quantity: FixedQuantityDto | null): string {
  if (!quantity) return "quantity unavailable";
  const digits = quantity.atoms.padStart(quantity.scale + 1, "0");
  if (!quantity.scale) return BigInt(quantity.atoms).toLocaleString("en-US");
  const whole = digits.slice(0, -quantity.scale);
  const fraction = digits.slice(-quantity.scale).replace(/0+$/, "");
  return `${BigInt(whole).toLocaleString("en-US")}${fraction ? `.${fraction}` : ""}`;
}
