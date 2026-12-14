"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import Link from "next/link";
import { Button, Field } from "../../packages/ui";
import { GoalFunding } from "../../packages/ui/goal-funding";
import { SelectField } from "../../packages/ui/select";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { tokens } from "../../packages/ui/tokens.stylex";
import { decimalToMinor, minorToDecimal, formatMoneyValue } from "../../packages/ui/money-input";
import {
  createHouseholdStrategyClient,
  householdStrategyView,
} from "../../packages/data/src/household-strategy-client";
import {
  createSavedInvestmentCoverageClient,
  investmentCoverageView,
  type HouseholdInvestmentCoverageRecord,
} from "../../packages/data/src/saved-investment-coverage-client";
import type { HouseholdStrategy } from "../../packages/domain/src/household-strategy";
import type { InvestmentCoveragePolicy } from "../../packages/domain/src/investment-coverage-policy";

const styles = stylex.create({
  root: {
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
  },
  compact: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
    justifyContent: "space-between",
  },
  compactValue: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.125rem",
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1.1,
  },
  expanded: { gridColumn: "1 / -1" },
  summary: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.space2,
    flexWrap: "wrap",
    cursor: "pointer",
    minHeight: 44,
  },
  title: {
    margin: 0,
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    letterSpacing: "-.04em",
  },
  note: { margin: 0, color: tokens.colorTextMuted, lineHeight: 1.5, fontSize: ".875rem" },
  status: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: ".6875rem",
    textTransform: "uppercase",
    letterSpacing: ".04em",
  },
  content: { display: "grid", gap: tokens.space3, paddingBlockEnd: tokens.space2 },
  fields: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 230px),1fr))",
    gap: tokens.space3,
  },
  rows: { display: "grid", gap: tokens.space4, listStyle: "none", padding: 0, margin: 0 },
  row: {
    display: "grid",
    gap: tokens.space3,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: tokens.colorBorder,
    paddingTop: tokens.space3,
    minWidth: 0,
  },
  check: {
    display: "flex",
    alignItems: "center",
    gap: tokens.space2,
    minHeight: 44,
    fontWeight: 600,
    overflowWrap: "anywhere",
  },
  actions: { display: "flex", gap: tokens.space3, flexWrap: "wrap" },
  link: { color: tokens.colorText, textUnderlineOffset: 3 },
  error: { color: tokens.colorDanger, margin: 0 },
  form: { display: "grid", gap: tokens.space4 },
  fieldset: { border: 0, padding: 0, margin: 0, minWidth: 0, display: "grid", gap: tokens.space4 },
  unavailable: { display: "flex", alignItems: "baseline", gap: tokens.space2, flexWrap: "wrap" },
});
type Line = {
  lotId: string;
  mode: "full-lot" | "sell-rule";
  ruleId: string;
  taxAssumptionsId: string;
  feeText: string;
};
const describe = (reason: string | null | undefined) => {
  const messages: Record<string, string> = {
    "fees-unknown": "Add estimated sale fees to calculate net proceeds.",
    "sell-rule-not-met": "The saved sell condition has not been met.",
    "fees-missing": "Add estimated sale fees to calculate net proceeds.",
    "missing-fees": "Add estimated sale fees to calculate net proceeds.",
    "quote-stale": "A current price observation is needed.",
    "quote-unavailable": "Add a price observation for this holding.",
    "metadata-missing": "Add this holding’s tax details and adjusted basis.",
    "assumptions-unavailable": "Review the selected tax assumptions.",
    "goal-evidence-unavailable":
      "Record the protected reserve shortfall and money already dedicated to this goal.",
    "condition-not-met": "The saved sell condition has not been met.",
    "not-met": "The saved sell condition has not been met.",
  };
  return reason
    ? (messages[reason] ?? `Coverage needs attention: ${reason.replaceAll("-", " ")}.`)
    : "Complete the selected holdings’ price, tax, and goal evidence to calculate coverage.";
};

export function PlanInvestmentCoverage({
  householdId,
  strategyRevision,
  onSnapshot,
  onEvidence,
  mortgageId: selectedMortgageId,
  compact = false,
}: {
  householdId: string;
  strategyRevision: number;
  mortgageId: string;
  onSnapshot(snapshot: HouseholdStrategy | null): void;
  onEvidence?(evidence: HouseholdInvestmentCoverageRecord | null): void;
  compact?: boolean;
}) {
  const [client] = useState(createSavedInvestmentCoverageClient);
  const [strategyClient] = useState(createHouseholdStrategyClient);
  const [book, setBook] = useState<HouseholdInvestmentCoverageRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expired, setExpired] = useState(false);
  const [editBase, setEditBase] = useState<HouseholdStrategy | null>(null);
  const [mortgageId, setMortgageId] = useState("");
  const [goalId, setGoalId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const serial = useRef(0);
  const request = useRef<{ fingerprint: string; id: string } | null>(null);
  const current = book?.householdId === householdId ? book : null;
  const load = useCallback(async () => {
    const ticket = ++serial.current;
    setLoading(true);
    try {
      const refs = await client.request(
        { investmentCoverage: { args: { householdId }, view: investmentCoverageView } },
        { mode: "network-only" },
      );
      const result = await client.readView<
        HouseholdInvestmentCoverageRecord,
        ViewSelection<typeof investmentCoverageView>,
        typeof investmentCoverageView
      >(investmentCoverageView, refs.investmentCoverage);
      if (ticket !== serial.current) return;
      if (result.data.householdId !== householdId)
        throw new Error("The household changed. Reload the plan.");
      setBook(result.data);
      const stale =
        result.data.expiresAt !== null && Date.parse(result.data.expiresAt) <= Date.now();
      const future =
        result.data.result.provenance.evaluatedAt !== null &&
        Date.parse(result.data.result.provenance.evaluatedAt) > Date.now();
      setExpired(stale);
      onEvidence?.(stale || future ? null : result.data);
      setError(null);
    } catch (cause) {
      if (ticket === serial.current) {
        onEvidence?.(null);
        setError(cause instanceof Error ? cause.message : "Coverage could not be loaded.");
      }
    } finally {
      if (ticket === serial.current) setLoading(false);
    }
  }, [client, householdId, onEvidence]);
  useEffect(() => {
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      serial.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      onEvidence?.(null);
    };
  }, [load, strategyRevision, onEvidence]);
  useEffect(() => {
    if (!current?.expiresAt) return;
    const deadline = Date.parse(current.expiresAt);
    const timer = window.setTimeout(
      () => {
        setExpired(true);
        onEvidence?.(null);
      },
      Math.max(0, deadline - Date.now() + 1),
    );
    return () => window.clearTimeout(timer);
  }, [current, onEvidence]);
  const begin = () => {
    if (!current) return;
    const savedPolicy = current.snapshot?.investmentCoverage;
    const policy = savedPolicy?.mortgageId === selectedMortgageId ? savedPolicy : undefined;
    setMortgageId(selectedMortgageId);
    setGoalId(policy?.goalId ?? "");
    setLines(
      policy?.selections.map((s) => ({
        lotId: s.lotId,
        mode: s.quantity.kind,
        ruleId: s.quantity.kind === "sell-rule" ? s.quantity.ruleId : "",
        taxAssumptionsId: s.taxAssumptionsId,
        feeText: s.fees ? minorToDecimal(s.fees.minor, s.fees.currency) : "",
      })) ?? [],
    );
    setEditBase(current.snapshot);
    setEditing(true);
    setError(null);
    request.current = null;
  };
  const update = (lotId: string, patch: Partial<Line>) =>
    setLines((previous) =>
      previous.map((line) => (line.lotId === lotId ? { ...line, ...patch } : line)),
    );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!current?.snapshot || !editBase || saving || current.role !== "owner") return;
    const snapshot = editBase;
    try {
      const policy: InvestmentCoveragePolicy = {
        mortgageId,
        goalId,
        selections: lines.map((line) => ({
          lotId: line.lotId,
          quantity:
            line.mode === "full-lot"
              ? { kind: "full-lot" }
              : { kind: "sell-rule", ruleId: line.ruleId },
          taxAssumptionsId: line.taxAssumptionsId,
          fees: line.feeText.trim()
            ? {
                currency: snapshot.currency,
                minor: decimalToMinor(line.feeText.trim(), snapshot.currency),
              }
            : null,
        })),
      };
      const draft = {
        currency: snapshot.currency,
        allocations: snapshot.allocations,
        categories: snapshot.categories ?? [],
        investmentCoverage: policy,
        expectedRevision: snapshot.revision,
      };
      const fingerprint = JSON.stringify(draft);
      if (request.current?.fingerprint !== fingerprint)
        request.current = { fingerprint, id: crypto.randomUUID() };
      setSaving(true);
      setError(null);
      serial.current++;
      const response = await strategyClient.mutations.householdStrategy.save({
        input: { householdId, strategy: { ...draft, requestId: request.current.id } },
        view: householdStrategyView,
      });
      if (response.error || !response.result)
        throw response.error ?? new Error("Saving coverage was not confirmed.");
      const next = response.result.snapshot;
      onSnapshot(next);
      setEditing(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Coverage could not be saved.");
    } finally {
      setSaving(false);
    }
  };
  if (!current)
    return loading ? (
      <PendingSignal />
    ) : (
      <p role="alert">
        {error}
        <Button onClick={() => void load()}>Retry coverage</Button>
      </p>
    );
  if (!current.choices.mortgages.length)
    return (
      <section
        aria-label="Investment mortgage coverage"
        {...stylex.props(compact ? styles.compact : styles.root)}
        aria-busy={loading || saving}
      >
        <div {...stylex.props(styles.unavailable)}>
          <strong>After-tax investment coverage</strong>
          <span {...stylex.props(styles.status)}>Unavailable</span>
          <Link href="/mortgages" {...stylex.props(styles.link)}>
            {compact ? "Mortgage details" : "Review mortgage records"}
          </Link>
        </div>
      </section>
    );
  const result = current.result;
  const coverageMatchesMortgage =
    current.snapshot?.investmentCoverage?.mortgageId === selectedMortgageId;
  const estimateIsCurrent =
    coverageMatchesMortgage &&
    result.status === "estimated" &&
    !!result.coverage &&
    !expired &&
    !error;
  const summaryStatus = error
    ? "Needs attention"
    : estimateIsCurrent
      ? "Estimate available"
      : expired
        ? "Price evidence expired"
        : !current.snapshot
          ? "Saved plan required"
          : !coverageMatchesMortgage
            ? current.snapshot.investmentCoverage
              ? "Different mortgage selected"
              : "Needs coverage setup"
            : "Needs attention";
  if (compact)
    return (
      <section
        aria-label="After-tax investment coverage"
        {...stylex.props(styles.compact)}
        aria-busy={loading || saving}
      >
        <span {...stylex.props(styles.title)}>After-tax assets</span>
        <span {...stylex.props(styles.status)}>
          {error
            ? error
            : current.role === "owner"
              ? summaryStatus === "Needs coverage setup"
                ? "Not configured"
                : summaryStatus
              : `Read only · ${summaryStatus}`}
        </span>
        {estimateIsCurrent && result.coverage ? (
          <span>
            <span {...stylex.props(styles.status)}>Toward mortgage </span>
            <strong {...stylex.props(styles.compactValue)}>
              {result.coverage.allocatedToGoal
                ? formatMoneyValue(result.coverage.allocatedToGoal)
                : "Unknown"}
            </strong>
          </span>
        ) : null}
        {estimateIsCurrent && result.provenance.evaluatedAt ? (
          <time {...stylex.props(styles.status)} dateTime={result.provenance.evaluatedAt}>
            As of {new Date(result.provenance.evaluatedAt).toLocaleDateString()}
          </time>
        ) : null}
        {error ? (
          <Button variant="quiet" onClick={() => void load()}>
            Retry
          </Button>
        ) : null}
      </section>
    );
  return (
    <section
      aria-label="Investment mortgage coverage"
      {...stylex.props(styles.root, open && styles.expanded)}
      aria-busy={loading || saving}
    >
      <details
        open={open}
        onToggle={(event) => {
          const isOpen = event.currentTarget.open;
          setOpen(isOpen);
          if (!isOpen) setEditing(false);
        }}
      >
        <summary {...stylex.props(styles.summary)}>
          <span {...stylex.props(styles.title)}>After-tax investment coverage</span>
          <span {...stylex.props(styles.status)}>
            {current.role === "owner" ? summaryStatus : `Read only · ${summaryStatus}`}
          </span>
        </summary>
        <div {...stylex.props(styles.content)}>
          {error ? (
            <p role="alert" {...stylex.props(styles.error)}>
              {error} <Button onClick={() => void load()}>Retry coverage</Button>
            </p>
          ) : null}
          {!editing ? (
            <>
              {estimateIsCurrent && result.coverage ? (
                <>
                  <GoalFunding
                    coverage={result.coverage}
                    goalLabel={
                      current.choices.goals.find(
                        (goal) => goal.id === current.snapshot?.investmentCoverage?.goalId,
                      )?.label ?? "Mortgage freedom"
                    }
                    targetOn={
                      current.choices.goals.find(
                        (goal) => goal.id === current.snapshot?.investmentCoverage?.goalId,
                      )?.targetOn
                    }
                  />
                  <p {...stylex.props(styles.note)}>
                    Estimated from selected holdings after tax, fees, and the protected reserve.
                    Mortgage principal{" "}
                    {result.mortgagePrincipal
                      ? formatMoneyValue(result.mortgagePrincipal)
                      : "unavailable"}
                    .
                  </p>
                </>
              ) : (
                <p {...stylex.props(styles.note)}>
                  {!current.snapshot
                    ? "Save your household budget before choosing coverage holdings."
                    : !coverageMatchesMortgage
                      ? current.snapshot.investmentCoverage
                        ? "Saved coverage belongs to another mortgage. Choose holdings for this mortgage."
                        : "Choose holdings to estimate coverage after tax and protected reserves."
                      : expired
                        ? "Price evidence has expired. Refresh the observations in Investments."
                        : describe(result.reason)}
                </p>
              )}
              {current.role === "owner" && current.snapshot ? (
                <Button variant="secondary" onClick={begin}>
                  {coverageMatchesMortgage ? "Edit coverage" : "Choose eligible holdings"}
                </Button>
              ) : null}
              {current.role !== "owner" ? (
                <p {...stylex.props(styles.note)}>
                  Coverage settings can be changed by a household owner.
                </p>
              ) : null}
              {coverageMatchesMortgage && result.entries.length ? (
                <details>
                  <summary {...stylex.props(styles.check)}>Coverage holdings</summary>
                  <ul {...stylex.props(styles.rows)}>
                    {result.entries.map((entry) => (
                      <li key={entry.lotId} {...stylex.props(styles.row)}>
                        <Link
                          {...stylex.props(styles.link)}
                          href={`/investments?lot=${encodeURIComponent(entry.lotId)}`}
                        >
                          {current.choices.lots.find((l) => l.id === entry.lotId)?.label ??
                            "Selected holding"}
                        </Link>
                        <p {...stylex.props(styles.note)}>
                          {entry.status === "estimated"
                            ? "Included in this estimate."
                            : describe(entry.reason)}
                        </p>
                        {entry.provenance ? (
                          <p {...stylex.props(styles.note)}>
                            Price observed{" "}
                            <time dateTime={entry.provenance.quoteObservedAt}>
                              {new Date(entry.provenance.quoteObservedAt).toLocaleString()}
                            </time>
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </>
          ) : (
            <form onSubmit={save} {...stylex.props(styles.form)}>
              <fieldset disabled={saving} {...stylex.props(styles.fieldset)}>
                <div {...stylex.props(styles.fields)}>
                  <SelectField
                    label="Mortgage goal"
                    required
                    value={goalId}
                    onChange={setGoalId}
                    options={current.choices.goals.map((g) => ({ id: g.id, label: g.label }))}
                    hint="Uses this goal’s saved reserve protection and dedicated funds."
                  />
                </div>
                {!current.choices.goals.length ? (
                  <Link href="/investments" {...stylex.props(styles.link)}>
                    Add a goal in Investments
                  </Link>
                ) : null}
                <ul {...stylex.props(styles.rows)}>
                  {current.choices.lots.map((lot) => {
                    const line = lines.find((l) => l.lotId === lot.id);
                    return (
                      <li key={lot.id} {...stylex.props(styles.row)}>
                        <label {...stylex.props(styles.check)}>
                          <input
                            type="checkbox"
                            checked={!!line}
                            onChange={(e) =>
                              setLines((old) =>
                                e.target.checked
                                  ? [
                                      ...old,
                                      {
                                        lotId: lot.id,
                                        mode: "full-lot",
                                        ruleId: "",
                                        taxAssumptionsId: "",
                                        feeText: "",
                                      },
                                    ]
                                  : old.filter((l) => l.lotId !== lot.id),
                              )
                            }
                          />
                          {lot.label}
                        </label>
                        {line ? (
                          <div {...stylex.props(styles.fields)}>
                            <SelectField
                              label={`Quantity for ${lot.label}`}
                              value={line.mode === "full-lot" ? "full-lot" : line.ruleId}
                              onChange={(value) =>
                                update(
                                  lot.id,
                                  value === "full-lot"
                                    ? { mode: "full-lot", ruleId: "" }
                                    : { mode: "sell-rule", ruleId: value },
                                )
                              }
                              options={[
                                { id: "full-lot", label: "Entire holding" },
                                ...current.choices.rules
                                  .filter((r) => r.lotId === lot.id)
                                  .map((r) => ({
                                    id: r.id,
                                    label: `When ${r.kind.replaceAll("-", " ")} condition is met · ${r.sellFractionBps / 100}%`,
                                  })),
                              ]}
                            />
                            <SelectField
                              label={`Tax assumptions for ${lot.label}`}
                              required
                              value={line.taxAssumptionsId}
                              onChange={(value) => update(lot.id, { taxAssumptionsId: value })}
                              options={current.choices.taxes.map((t) => ({
                                id: t.id,
                                label: `${t.label} · ${t.profile} · ${t.status}`,
                              }))}
                            />
                            <Field
                              label={`Sale fees for ${lot.label}`}
                              hint={`Amount in ${current.snapshot?.currency}. Blank means unknown; enter 0 only if fee-free.`}
                            >
                              <input
                                inputMode="decimal"
                                value={line.feeText}
                                onChange={(e) => update(lot.id, { feeText: e.target.value })}
                              />
                            </Field>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {!current.choices.lots.length ? (
                  <Link href="/investments" {...stylex.props(styles.link)}>
                    Add a holding in Investments
                  </Link>
                ) : null}
              </fieldset>
              <div {...stylex.props(styles.actions)}>
                <Button
                  type="submit"
                  disabled={
                    saving ||
                    !lines.length ||
                    !goalId ||
                    !mortgageId ||
                    lines.some((l) => !l.taxAssumptionsId)
                  }
                >
                  {saving ? "Saving…" : "Save coverage"}
                </Button>
                <Button variant="secondary" disabled={saving} onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </div>
      </details>
    </section>
  );
}
