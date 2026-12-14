"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";

import {
  createGoalPolicyClient,
  goalPolicyView,
  type HouseholdGoalPolicyRecord,
} from "../../packages/data/src/goal-policy-client";
import type { GoalPolicySnapshotDto } from "../../packages/domain/src/goal-policy";
import { Button, FieldGroup, ReviewRow, Status, Surface } from "../../packages/ui";
import { GoalPolicyEditor, type GoalPolicyEditorValue } from "../../packages/ui/goal-policy-fields";
import { SelectField } from "../../packages/ui/select";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { tokens } from "../../packages/ui/tokens.stylex";
import { SignInAction } from "./sign-in-action";

const styles = stylex.create({
  section: { display: "grid", gap: tokens.space4, minWidth: 0 },
  header: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
  },
  heading: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.5rem, 3vw, 2.25rem)",
    letterSpacing: "-0.04em",
    margin: 0,
  },
  summary: { display: "grid", gap: tokens.space2, margin: 0 },
  muted: { color: tokens.colorTextMuted, margin: 0 },
  alert: { color: tokens.colorDanger, margin: 0 },
  actions: { display: "flex", flexWrap: "wrap", gap: tokens.space3 },
});

function draftFromSnapshot(snapshot: GoalPolicySnapshotDto): GoalPolicyEditorValue {
  return {
    ...snapshot,
    goals: snapshot.goals.map((goal) => ({ ...goal, targetOn: goal.targetOn ?? "" })),
  };
}

function blankDraft(householdId: string): GoalPolicyEditorValue {
  return {
    householdId,
    revision: 0,
    asOfOn: "" as GoalPolicySnapshotDto["asOfOn"],
    goals: [],
    reserves: [],
    coverageInputs: [],
  };
}

function snapshotCurrency(snapshot: GoalPolicySnapshotDto | null): string {
  return (
    snapshot?.goals[0]?.target.currency ??
    snapshot?.reserves[0]?.minimum.currency ??
    snapshot?.coverageInputs[0]?.alreadyAllocatedToGoal?.currency ??
    ""
  );
}

function editorCurrency(value: GoalPolicyEditorValue | null): string {
  return (
    value?.goals[0]?.target?.currency ??
    value?.reserves[0]?.minimum?.currency ??
    value?.coverageInputs.find((entry) => entry.alreadyAllocatedToGoal)?.alreadyAllocatedToGoal
      ?.currency ??
    ""
  );
}

function errorText(reason: unknown): string {
  const status =
    typeof reason === "object" && reason !== null && "status" in reason
      ? Number((reason as { status?: unknown }).status)
      : 0;
  if (status === 401) return "Sign in to view your goal policy.";
  if (status === 403) return "Your account does not have access to this household.";
  return reason instanceof Error && reason.message
    ? reason.message
    : "Goal policy is temporarily unavailable.";
}

export function GoalPolicyPanel({
  currencies,
  householdId,
  onSaved,
}: {
  householdId: string;
  currencies: readonly string[];
  onSaved?: () => void;
}) {
  const [client] = useState(createGoalPolicyClient);
  const [record, setRecord] = useState<HouseholdGoalPolicyRecord | null>(null);
  const [editor, setEditor] = useState<GoalPolicyEditorValue | null>(null);
  const [error, setError] = useState<string>();
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [pending, setPending] = useState(false);
  const [newCurrency, setNewCurrency] = useState("");
  const requestId = useRef<string | null>(null);

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      setError(undefined);
      setNeedsSignIn(false);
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
        if (!signal?.aborted) setRecord(result.data);
      } catch (reason) {
        if (!signal?.aborted) {
          const text = errorText(reason);
          setNeedsSignIn(text.startsWith("Sign in"));
          setRecord(null);
          setError(text);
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

  const snapshot = record?.snapshot ?? null;
  const readOnly = record?.role !== "owner";
  const start = () => {
    requestId.current = null;
    setError(undefined);
    if (!snapshot) setNewCurrency(currencies.length === 1 ? currencies[0] : "");
    setEditor(snapshot ? draftFromSnapshot(snapshot) : blankDraft(householdId));
  };
  const activeCurrency =
    editorCurrency(editor) || (editor ? newCurrency : snapshotCurrency(snapshot));
  const currencyLocked = Boolean(
    editor &&
    (editor.goals.length > 0 || editor.reserves.length > 0 || editor.coverageInputs.length > 0),
  );

  return (
    <Surface padding="md">
      <section
        id="goal-policy"
        tabIndex={-1}
        {...stylex.props(styles.section)}
        aria-label="Goal policy"
      >
        <div {...stylex.props(styles.header)}>
          <h2 {...stylex.props(styles.heading)}>Goals</h2>
          {record && !readOnly && !editor ? (
            <Button variant="secondary" onClick={start}>
              Edit goals
            </Button>
          ) : null}
        </div>
        {error && !editor ? (
          <FieldGroup legend="Let’s reconnect" description={error} state="invalid">
            <div {...stylex.props(styles.actions)}>
              {needsSignIn ? (
                <SignInAction />
              ) : (
                <Button onClick={() => void reload()}>Reload goals</Button>
              )}
            </div>
          </FieldGroup>
        ) : !record ? (
          <p role="status">Opening goals…</p>
        ) : editor ? (
          <>
            {!snapshot ? (
              <SelectField
                label="Policy currency"
                value={newCurrency}
                options={currencies.map((currency) => ({ id: currency, label: currency }))}
                placeholder="Choose an authorized account currency"
                required
                disabled={pending || currencyLocked}
                onChange={(next) => {
                  requestId.current = null;
                  setNewCurrency(next);
                }}
                hint={
                  currencyLocked
                    ? "Currency is locked after adding policy rows."
                    : "Amounts are entered in this currency."
                }
              />
            ) : null}
            <GoalPolicyEditor
              value={editor}
              currency={activeCurrency}
              pending={pending}
              readOnly={readOnly ?? false}
              error={error}
              onChange={(next) => {
                requestId.current = null;
                setError(undefined);
                setEditor(next);
              }}
              onSubmit={async (next) => {
                setPending(true);
                setError(undefined);
                requestId.current ??= crypto.randomUUID();
                try {
                  const { householdId: _householdId, revision: _revision, ...draft } = next;
                  const result = await client.mutations.goalPolicy.save({
                    input: {
                      householdId,
                      policy: {
                        ...draft,
                        expectedRevision: editor.revision,
                        requestId: requestId.current,
                      },
                    },
                    view: goalPolicyView,
                  });
                  if (result.error || !result.result) throw new Error("Save was not confirmed.");
                  setRecord(result.result);
                  setEditor(null);
                  requestId.current = null;
                  onSaved?.();
                } catch (reason) {
                  const text = errorText(reason);
                  setError(
                    text.includes("stale") || text.includes("revision")
                      ? "This policy changed elsewhere. Your draft is still here; reload saved goals before resolving the revision."
                      : "Save was not confirmed. Your draft is still here; try again or reload saved goals.",
                  );
                  throw new Error(text);
                } finally {
                  setPending(false);
                }
              }}
            />
            <div {...stylex.props(styles.actions)}>
              <Button
                variant="quiet"
                disabled={pending}
                onClick={() => {
                  setEditor(null);
                  setError(undefined);
                  requestId.current = null;
                }}
              >
                Close editor
              </Button>
              {error ? (
                <Button variant="secondary" disabled={pending} onClick={() => void reload()}>
                  Reload saved goals
                </Button>
              ) : null}
            </div>
          </>
        ) : snapshot ? (
          <>
            <div {...stylex.props(styles.summary)}>
              <p {...stylex.props(styles.muted)}>
                Revision {snapshot.revision} · as of {snapshot.asOfOn}
              </p>
              <ul>
                {snapshot.goals.map((goal) => (
                  <ReviewRow
                    key={goal.id}
                    title={goal.label}
                    description={goal.targetOn ? `Target ${goal.targetOn}` : "Target date unknown"}
                    amount={formatMoneyValue(goal.target)}
                    status={<Status>Goal</Status>}
                  />
                ))}
                {snapshot.reserves.map((reserve) => (
                  <ReviewRow
                    key={reserve.id}
                    title={reserve.label}
                    description="Protected reserve"
                    amount={formatMoneyValue(reserve.minimum)}
                    status={<Status>Reserve</Status>}
                  />
                ))}
              </ul>
            </div>
            {readOnly ? (
              <p {...stylex.props(styles.muted)}>
                Read-only access: an owner can update these goals.
              </p>
            ) : null}
          </>
        ) : (
          <FieldGroup
            legend="No goal policy saved"
            description="Configure goals and reserves when you have dated sources for the amounts."
          >
            {!readOnly ? (
              <Button variant="secondary" onClick={start}>
                Add goals
              </Button>
            ) : (
              <p {...stylex.props(styles.muted)}>An owner can configure this policy.</p>
            )}
          </FieldGroup>
        )}
      </section>
    </Surface>
  );
}
