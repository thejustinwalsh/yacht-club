"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import {
  createGoalPolicyClient,
  goalPolicyView,
  type HouseholdGoalPolicyRecord,
} from "../../packages/data/src/goal-policy-client";
import {
  validateGoalPolicySnapshot,
  type ReservePolicyDto,
} from "../../packages/domain/src/goal-policy";
import type { MoneyDto } from "../../packages/domain/src/money";
import type { PreparedReserveReviewDraft } from "../../packages/domain/src/prepared-reserve-review";
import { assertCalendarDate } from "../../packages/domain/src/schedules";
import { Button, Field, Surface } from "../../packages/ui";
import { CalendarDateField } from "../../packages/ui/date-picker";
import { MoneyField } from "../../packages/ui/money-field";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { tokens } from "../../packages/ui/tokens.stylex";
import { SelectionProvider } from "./selection";
import { ReserveMeter } from "./reserve-meter";

const styles = stylex.create({
  root: {
    containerName: "plan-reserves",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space4,
    minWidth: 0,
  },
  summaryPanel: { display: "grid", alignContent: "start", gap: tokens.space2, minWidth: 0 },
  header: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: tokens.space3,
  },
  summaryHeader: { gap: tokens.space2 },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.25rem",
    letterSpacing: "-0.04em",
    margin: 0,
  },
  summaryTitle: { fontSize: "1rem" },
  summaryMeters: { display: "grid", gap: tokens.space2, minWidth: 0 },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 22rem), 1fr))",
    gap: tokens.space4,
    minWidth: 0,
  },
  form: { display: "grid", gap: tokens.space4, minWidth: 0 },
  fields: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: tokens.space4,
    "@container plan-reserves (max-width: 36rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  actions: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: tokens.space3 },
  copy: { fontSize: ".875rem", color: tokens.colorTextMuted, margin: 0, lineHeight: 1.45 },
  error: { fontSize: ".875rem", color: tokens.colorDanger, margin: 0 },
  target: { fontFamily: tokens.fontHeading, fontSize: "1.125rem", margin: 0 },
  link: { color: tokens.colorText, fontSize: ".8125rem", textUnderlineOffset: 3 },
});

type ReserveDraft = PreparedReserveReviewDraft & {
  asOfOn: string;
  fixedTarget: MoneyDto | null;
  balanceSource: string;
};

function fromReserve(reserve: ReservePolicyDto, asOfOn: string): ReserveDraft {
  return {
    id: reserve.id,
    label: reserve.label,
    source: reserve.source,
    asOfOn,
    fixedTarget: reserve.targetBasis ? null : reserve.target,
    months: reserve.targetBasis?.months ?? null,
    monthlySpending: reserve.targetBasis?.monthlySpending ?? null,
    minimum: reserve.minimum,
    reportedBalance: reserve.balanceEvidence?.amount ?? null,
    reportedBalanceOn: reserve.balanceEvidence?.asOfOn ?? null,
    balanceSource: reserve.balanceEvidence?.source ?? "",
  };
}

/** One owner-reviewed reserve policy, sharing the goal-policy revision used by reviews. */
export function PlanReserves({
  householdId,
  currency,
  asOfOn,
  summaryOnly = false,
}: {
  householdId: string;
  currency: string;
  asOfOn: string;
  summaryOnly?: boolean;
}) {
  const [client] = useState(createGoalPolicyClient);
  const [record, setRecord] = useState<HouseholdGoalPolicyRecord | null>(null);
  const [editor, setEditor] = useState<ReserveDraft | null>(null);
  const [reviewStageId, setReviewStageId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const request = useRef<string | null>(null);
  const discardRequest = useRef<{ stageId: string; id: string } | null>(null);

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const refs = await client.request(
          { goalPolicy: { args: { householdId }, view: goalPolicyView } },
          { mode: "network-only" },
        );
        const result = await client.readView<
          HouseholdGoalPolicyRecord,
          ViewSelection<typeof goalPolicyView>,
          typeof goalPolicyView
        >(goalPolicyView, refs.goalPolicy);
        if (result.data.householdId !== householdId)
          throw new Error("Reserve policy belongs to a different household.");
        if (!signal?.aborted) {
          setRecord(result.data);
          setError(null);
        }
      } catch {
        if (!signal?.aborted) {
          setRecord(null);
          setEditor(null);
          setError("Reserves could not be loaded. Try again.");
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
  useLayoutEffect(() => {
    if (
      summaryOnly ||
      window.location.pathname !== "/budget" ||
      record?.householdId !== householdId ||
      !record.role ||
      window.location.hash !== "#household-reserves"
    )
      return;
    document.getElementById("household-reserves")?.scrollIntoView({ block: "start" });
  }, [householdId, record?.householdId, record?.role, summaryOnly]);
  useEffect(() => {
    if (editor) return;
    const visibility = () => {
      if (!document.hidden) void reload();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [editor, reload]);

  const snapshot = record?.snapshot ?? null;
  const stage = record?.pendingReserveReview ?? null;
  const owner = record?.role === "owner";
  const edit = (value: ReserveDraft, stageId: string | null) => {
    request.current = null;
    setSaved(false);
    setError(null);
    setEditor(value);
    setReviewStageId(stageId);
  };
  const change = <K extends keyof ReserveDraft>(key: K, value: ReserveDraft[K]) => {
    if (!editor || pending) return;
    request.current = null;
    setError(null);
    setEditor({ ...editor, [key]: value });
  };
  const money = (minor: string | null): MoneyDto | null =>
    minor === null ? null : { currency, minor };
  const target =
    typeof editor?.months === "number" &&
    Number.isSafeInteger(editor.months) &&
    editor.months >= 1 &&
    editor.months <= 120 &&
    editor.monthlySpending
      ? {
          currency: editor.monthlySpending.currency,
          minor: String(BigInt(editor.monthlySpending.minor) * BigInt(editor.months)),
        }
      : editor?.months === null
        ? editor.fixedTarget
        : null;

  if (summaryOnly)
    return (
      <Surface
        as="section"
        tone="subtle"
        padding="md"
        id="household-reserves"
        aria-label="Household reserves"
        data-patch-narration-target="reserves"
        {...stylex.props(styles.summaryPanel)}
      >
        <div {...stylex.props(styles.header, styles.summaryHeader)}>
          <h2 {...stylex.props(styles.title, styles.summaryTitle)}>Reserves</h2>
          <Link href="/budget#household-reserves" {...stylex.props(styles.link)}>
            {stage ? "Review reserve" : "Reserve details"}
          </Link>
        </div>
        {!record && !error ? <PendingSignal /> : null}
        {error ? (
          <p role="alert" {...stylex.props(styles.error)}>
            {error}
          </p>
        ) : null}
        {snapshot?.reserves.length ? (
          <div {...stylex.props(styles.summaryMeters)}>
            {snapshot.reserves.map((reserve) => (
              <div key={reserve.id}>
                <SelectionProvider id={`reserve:${householdId}:${reserve.id}`}>
                  <ReserveMeter reserve={reserve} policyAsOfOn={snapshot.asOfOn} compact />
                </SelectionProvider>
              </div>
            ))}
          </div>
        ) : record ? (
          <p {...stylex.props(styles.copy)}>
            {stage ? "Reserve review pending" : "No reserve target"}
          </p>
        ) : null}
      </Surface>
    );

  return (
    <section
      id="household-reserves"
      aria-label="Household reserves"
      data-patch-narration-target="reserves"
      {...stylex.props(styles.root)}
    >
      <div {...stylex.props(styles.header)}>
        <h2 {...stylex.props(styles.title)}>Reserves</h2>
        {owner && !editor ? (
          <Button
            variant="secondary"
            onClick={() =>
              edit(
                {
                  id: `reserve-${crypto.randomUUID()}`,
                  label: "Emergency reserve",
                  months: null,
                  monthlySpending: null,
                  minimum: null,
                  reportedBalance: null,
                  reportedBalanceOn: null,
                  source: "",
                  asOfOn,
                  fixedTarget: null,
                  balanceSource: "",
                },
                null,
              )
            }
          >
            Add reserve
          </Button>
        ) : null}
      </div>
      {!record && !error ? <PendingSignal /> : null}
      {error ? (
        <p role="alert" {...stylex.props(styles.error)}>
          {error}
        </p>
      ) : null}
      {!record && error ? (
        <Button variant="secondary" onClick={() => void reload()}>
          Reload reserves
        </Button>
      ) : null}
      {stage && !editor ? (
        <Surface padding="md">
          <div {...stylex.props(styles.header)}>
            <div>
              <h3 {...stylex.props(styles.target)}>Review {stage.draft.label.toLowerCase()}</h3>
              <p {...stylex.props(styles.copy)}>
                {stage.draft.months
                  ? `${stage.draft.months} months of essential expenses`
                  : "Reserve target needs a basis"}
              </p>
            </div>
            <Button
              onClick={() =>
                edit(
                  (() => {
                    const existing = snapshot?.reserves.find((item) => item.id === stage.draft.id);
                    const balance =
                      stage.draft.reportedBalance ?? existing?.balanceEvidence?.amount ?? null;
                    const months = stage.draft.months ?? existing?.targetBasis?.months ?? null;
                    return {
                      ...stage.draft,
                      months,
                      asOfOn: snapshot?.asOfOn ?? asOfOn,
                      fixedTarget: months === null ? (existing?.target ?? null) : null,
                      minimum: stage.draft.minimum ?? existing?.minimum ?? null,
                      monthlySpending:
                        stage.draft.monthlySpending ??
                        existing?.targetBasis?.monthlySpending ??
                        null,
                      reportedBalance: balance,
                      reportedBalanceOn:
                        stage.draft.reportedBalance === null
                          ? (existing?.balanceEvidence?.asOfOn ?? null)
                          : stage.draft.reportedBalanceOn,
                      balanceSource:
                        stage.draft.reportedBalance === null
                          ? (existing?.balanceEvidence?.source ?? "")
                          : stage.draft.source,
                    };
                  })(),
                  stage.id,
                )
              }
            >
              Review reserve
            </Button>
          </div>
        </Surface>
      ) : null}
      {editor ? (
        <Surface padding="md">
          <form
            aria-label="Reserve policy editor"
            {...stylex.props(styles.form)}
            onSubmit={async (event) => {
              event.preventDefault();
              if (!owner || pending) return;
              setError(null);
              setPending(true);
              try {
                if (!currency || !editor.minimum || !editor.label.trim() || !editor.source.trim())
                  throw new Error("Enter the reserve minimum, label, and source.");
                assertCalendarDate(editor.asOfOn);
                if (
                  editor.months !== null &&
                  (!Number.isSafeInteger(editor.months) || editor.months < 1 || editor.months > 120)
                )
                  throw new Error("Use a whole number of months between 1 and 120.");
                if (
                  reviewStageId &&
                  stage?.draft.months !== null &&
                  editor.months !== stage?.draft.months
                )
                  throw new Error(
                    "Keep the imported reserve's months basis when applying this review.",
                  );
                const reserve: ReservePolicyDto = {
                  id: editor.id,
                  label: editor.label.trim(),
                  minimum: editor.minimum,
                  source: editor.source.trim(),
                  target,
                  ...(editor.months === null
                    ? {}
                    : {
                        targetBasis: {
                          kind: "essential-expenses",
                          months: editor.months,
                          monthlySpending: editor.monthlySpending,
                          source: editor.source.trim(),
                        },
                      }),
                };
                let nextReserve = reserve;
                if (editor.reportedBalance !== null) {
                  if (!editor.reportedBalanceOn)
                    throw new Error("Date the reported reserve balance before saving.");
                  nextReserve = {
                    ...reserve,
                    balanceEvidence: {
                      amount: editor.reportedBalance,
                      asOfOn: editor.reportedBalanceOn,
                      source: editor.balanceSource.trim(),
                    },
                  };
                }
                const reserves = snapshot?.reserves.some((item) => item.id === editor.id)
                  ? snapshot.reserves.map((item) => (item.id === editor.id ? nextReserve : item))
                  : [...(snapshot?.reserves ?? []), nextReserve];
                const policy = {
                  asOfOn: editor.asOfOn,
                  reserves,
                  goals: snapshot?.goals ?? [],
                  coverageInputs: snapshot?.coverageInputs ?? [],
                };
                validateGoalPolicySnapshot({
                  ...policy,
                  householdId,
                  revision: (snapshot?.revision ?? 0) + 1,
                });
                request.current ??= crypto.randomUUID();
                const result = await client.mutations.goalPolicy.save({
                  input: {
                    householdId,
                    policy: {
                      ...policy,
                      expectedRevision: snapshot?.revision ?? 0,
                      requestId: request.current,
                      ...(reviewStageId ? { preparedReserveId: reviewStageId } : {}),
                    },
                  },
                  view: goalPolicyView,
                });
                if (result.error || !result.result)
                  throw new Error(
                    "Save was not confirmed. Your review is still here; retry or reload reserves.",
                  );
                setRecord(result.result);
                setEditor(null);
                setReviewStageId(null);
                setSaved(true);
                request.current = null;
              } catch (reason) {
                setError(reason instanceof Error ? reason.message : "Reserve could not be saved.");
              } finally {
                setPending(false);
              }
            }}
          >
            <h3 {...stylex.props(styles.target)}>
              {reviewStageId ? "Review reserve" : "Edit reserve"}
            </h3>
            <div {...stylex.props(styles.fields)}>
              <Field label="Reserve label" required>
                <input
                  value={editor.label}
                  disabled={pending}
                  onChange={(event) => change("label", event.target.value)}
                />
              </Field>
              <CalendarDateField
                label="Policy as of"
                value={editor.asOfOn}
                disabled={pending}
                required
                onChange={(value) => change("asOfOn", value)}
              />
              <Field
                label="Months of essentials"
                hint="Leave empty for a fixed target."
                required={Boolean(reviewStageId && stage?.draft.months)}
              >
                <input
                  type="number"
                  min={1}
                  max={120}
                  step={1}
                  value={editor.months ?? ""}
                  disabled={pending || Boolean(reviewStageId && stage?.draft.months)}
                  onChange={(event) => {
                    const value = event.target.value;
                    change("months", value === "" ? null : Number(value));
                  }}
                />
              </Field>
              <MoneyField
                label="Monthly essential expenses"
                currency={currency}
                minor={editor.monthlySpending?.minor ?? null}
                required={false}
                disabled={pending || editor.months === null}
                onChange={(minor) => change("monthlySpending", money(minor))}
              />
              {editor.months === null ? (
                <MoneyField
                  label="Fixed reserve target"
                  currency={currency}
                  minor={editor.fixedTarget?.minor ?? null}
                  required={false}
                  disabled={pending}
                  onChange={(minor) => change("fixedTarget", money(minor))}
                />
              ) : null}
              <MoneyField
                label="Protected minimum"
                currency={currency}
                minor={editor.minimum?.minor ?? null}
                disabled={pending}
                onChange={(minor) => change("minimum", money(minor))}
              />
              <MoneyField
                label="Reported reserve balance"
                currency={currency}
                minor={editor.reportedBalance?.minor ?? null}
                required={false}
                disabled={pending}
                onChange={(minor) => {
                  request.current = null;
                  setEditor({
                    ...editor,
                    reportedBalance: money(minor),
                    reportedBalanceOn: minor === null ? null : editor.reportedBalanceOn,
                    balanceSource: minor === null ? "" : editor.balanceSource || editor.source,
                  });
                }}
              />
              {editor.reportedBalance !== null ? (
                <>
                  <CalendarDateField
                    label="Balance as of"
                    value={editor.reportedBalanceOn ?? ""}
                    required
                    disabled={pending}
                    onChange={(value) => {
                      if (value === "") change("reportedBalanceOn", null);
                      else {
                        assertCalendarDate(value);
                        change("reportedBalanceOn", value);
                      }
                    }}
                  />
                  <Field label="Balance source" required>
                    <input
                      value={editor.balanceSource}
                      disabled={pending}
                      onChange={(event) => change("balanceSource", event.target.value)}
                    />
                  </Field>
                </>
              ) : null}
              <Field label="Reserve source" required>
                <input
                  value={editor.source}
                  disabled={pending}
                  onChange={(event) => change("source", event.target.value)}
                />
              </Field>
            </div>
            <p {...stylex.props(styles.target)}>Target {target ? formatMoneyValue(target) : "—"}</p>
            {editor.months !== null && !editor.monthlySpending ? (
              <p {...stylex.props(styles.copy)}>
                The months basis can be saved now. Add monthly essentials to calculate its target.
              </p>
            ) : null}
            <div {...stylex.props(styles.actions)}>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save reserve"}
              </Button>
              <Button
                variant="quiet"
                disabled={pending}
                onClick={() => {
                  setEditor(null);
                  setError(null);
                  request.current = null;
                }}
              >
                Cancel
              </Button>
              {reviewStageId ? (
                <Button
                  variant="quiet"
                  disabled={pending}
                  onClick={async () => {
                    if (!owner || !reviewStageId) return;
                    setPending(true);
                    setError(null);
                    try {
                      if (discardRequest.current?.stageId !== reviewStageId)
                        discardRequest.current = {
                          stageId: reviewStageId,
                          id: crypto.randomUUID(),
                        };
                      const result = await client.mutations.goalPolicy.stageReserve({
                        input: {
                          householdId,
                          expectedStageId: reviewStageId,
                          draft: null,
                          requestId: discardRequest.current.id,
                        },
                        view: goalPolicyView,
                      });
                      if (result.error || !result.result)
                        throw new Error(
                          "Discard was not confirmed. Reload reserves to check the review.",
                        );
                      setRecord(result.result);
                      setEditor(null);
                      setReviewStageId(null);
                      discardRequest.current = null;
                    } catch (reason) {
                      setError(reason instanceof Error ? reason.message : "Discard failed.");
                    } finally {
                      setPending(false);
                    }
                  }}
                >
                  Discard import
                </Button>
              ) : null}
              {error ? (
                <Button variant="secondary" disabled={pending} onClick={() => void reload()}>
                  Reload saved reserves
                </Button>
              ) : null}
            </div>
          </form>
        </Surface>
      ) : null}
      {saved ? (
        <p role="status" {...stylex.props(styles.copy)}>
          Reserve saved.
        </p>
      ) : null}
      {!editor && snapshot?.reserves.length ? (
        <div {...stylex.props(styles.grid)}>
          {snapshot.reserves.map((reserve) => (
            <Surface padding="md" key={reserve.id}>
              <SelectionProvider id={`reserve:${householdId}:${reserve.id}`}>
                <ReserveMeter reserve={reserve} policyAsOfOn={snapshot.asOfOn} />
              </SelectionProvider>
              {owner ? (
                <Button
                  variant="quiet"
                  onClick={() => edit(fromReserve(reserve, snapshot.asOfOn), null)}
                >
                  Edit {reserve.label.toLowerCase()}
                </Button>
              ) : null}
            </Surface>
          ))}
        </div>
      ) : null}
      {record && !editor && !stage && !snapshot?.reserves.length ? (
        <p {...stylex.props(styles.copy)}>No reserve policy saved.</p>
      ) : null}
    </section>
  );
}
