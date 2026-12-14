"use client";

import { useId, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";

import type {
  GoalCoverageInputsDto,
  GoalPolicyDto,
  GoalPolicySnapshotDto,
  ReservePolicyDto,
} from "../domain/src/goal-policy";
import type { MoneyDto } from "../domain/src/money";
import { Button } from "./button";
import { CalendarDateField } from "./date-picker";
import { Field } from "./field";
import { MoneyField } from "./money-field";
import { DecisionActions, FieldGroup } from "./setup";
import { SelectField } from "./select";
import { styles } from "./goal-policy-fields.stylex";

export type GoalPolicyEditorGoal = Omit<GoalPolicyDto, "target" | "targetOn"> & {
  target: MoneyDto | null;
  targetOn: string;
};
export type GoalPolicyEditorReserve = Omit<ReservePolicyDto, "minimum"> & {
  minimum: MoneyDto | null;
};
export type GoalPolicyEditorValue = Omit<GoalPolicySnapshotDto, "goals" | "reserves"> & {
  goals: readonly GoalPolicyEditorGoal[];
  reserves: readonly GoalPolicyEditorReserve[];
};

export type GoalPolicyEditorProps = Readonly<{
  value: GoalPolicyEditorValue;
  currency: string;
  onChange(value: GoalPolicyEditorValue): void;
  onSubmit(value: GoalPolicySnapshotDto): Promise<void>;
  pending: boolean;
  readOnly: boolean;
  error?: string;
}>;

const priorityOptions = [
  { id: "1", label: "Priority 1" },
  { id: "2", label: "Priority 2" },
  { id: "3", label: "Priority 3" },
  { id: "4", label: "Priority 4" },
  { id: "5", label: "Priority 5" },
] as const;
const maxGoals = 32;
const maxReserves = 16;

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function textField(
  label: string,
  value: string,
  onChange: (value: string) => void,
  disabled: boolean,
  hint?: string,
) {
  return (
    <Field label={label} hint={hint}>
      <input value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

function message(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

export function GoalPolicyEditor({
  currency,
  error: externalError,
  onChange,
  onSubmit,
  pending,
  readOnly,
  value,
}: GoalPolicyEditorProps) {
  const headingId = useId();
  const [localError, setLocalError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const disabled = readOnly || pending || submitting;
  const error = externalError ?? localError;
  const change = (next: GoalPolicyEditorValue) => {
    setLocalError(undefined);
    onChange(next);
  };
  const update = <K extends keyof GoalPolicyEditorValue>(key: K, next: GoalPolicyEditorValue[K]) =>
    change({ ...value, [key]: next });
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    const goals: GoalPolicyDto[] = value.goals.map((goal) => ({
      ...goal,
      targetOn: goal.targetOn === "" ? null : (goal.targetOn as GoalPolicyDto["targetOn"]),
      target: goal.target as MoneyDto,
    }));
    const reserves: ReservePolicyDto[] = value.reserves.map((reserve) => ({
      ...reserve,
      minimum: reserve.minimum as MoneyDto,
    }));
    if (
      goals.some(
        (goal) =>
          !goal.target || !goal.label || !goal.source || (!goal.targetOn && goal.targetOn !== null),
      ) ||
      reserves.some((reserve) => !reserve.minimum || !reserve.label || !reserve.source) ||
      !value.asOfOn ||
      !currency
    ) {
      setLocalError("Complete each required amount, label, source, and date before saving.");
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ ...value, goals, reserves });
    } catch (reason) {
      setLocalError(message(reason, "Goal policy could not be saved."));
    } finally {
      setSubmitting(false);
    }
  };
  const addGoal = () =>
    update("goals", [
      ...value.goals,
      { id: id("goal"), label: "", target: null, targetOn: "", priority: 1, source: "" },
    ]);
  const addReserve = () =>
    update("reserves", [
      ...value.reserves,
      { id: id("reserve"), label: "", minimum: null, target: null, source: "" },
    ]);

  return (
    <form {...stylex.props(styles.form)} aria-labelledby={headingId} onSubmit={submit}>
      <h2 {...stylex.props(styles.heading)} id={headingId}>
        Goal policy
      </h2>
      <FieldGroup
        legend="Snapshot"
        description="One dated household snapshot keeps targets and coverage evidence together. Unknown amounts stay unknown until sourced."
        state={readOnly ? "readonly" : error ? "invalid" : pending ? "loading" : "default"}
        message={error}
      >
        <div {...stylex.props(styles.fields)}>
          <CalendarDateField
            label="As of"
            value={value.asOfOn}
            onChange={(asOfOn) => update("asOfOn", asOfOn as GoalPolicyEditorValue["asOfOn"])}
            disabled={disabled}
            required
          />
          <p {...stylex.props(styles.meta)}>Currency: {currency || "Not configured"}</p>
        </div>
      </FieldGroup>

      <FieldGroup
        legend="Goals"
        description="Name the outcomes this household is pursuing. No target is filled in for you."
      >
        <div {...stylex.props(styles.section)}>
          {value.goals.map((goal, index) => (
            <div {...stylex.props(styles.row)} key={goal.id}>
              <div {...stylex.props(styles.rowHeader)}>
                <p {...stylex.props(styles.rowLabel)}>GOAL {index + 1}</p>
                <Button
                  variant="quiet"
                  size="compact"
                  disabled={disabled}
                  onClick={() => {
                    change({
                      ...value,
                      goals: value.goals.filter((entry) => entry.id !== goal.id),
                      coverageInputs: value.coverageInputs.filter(
                        (entry) => entry.goalId !== goal.id,
                      ),
                    });
                  }}
                >
                  Remove
                </Button>
              </div>
              <div {...stylex.props(styles.fields)}>
                {textField(
                  "Label",
                  goal.label,
                  (label) =>
                    update(
                      "goals",
                      value.goals.map((entry) =>
                        entry.id === goal.id ? { ...entry, label } : entry,
                      ),
                    ),
                  disabled,
                  "A clear outcome, such as mortgage payoff.",
                )}
                <SelectField
                  label="Priority"
                  value={String(goal.priority)}
                  options={priorityOptions}
                  disabled={disabled}
                  onChange={(priority) =>
                    update(
                      "goals",
                      value.goals.map((entry) =>
                        entry.id === goal.id ? { ...entry, priority: Number(priority) } : entry,
                      ),
                    )
                  }
                />
                <MoneyField
                  label="Target"
                  currency={currency}
                  minor={goal.target?.minor ?? null}
                  disabled={disabled}
                  onChange={(minor) =>
                    update(
                      "goals",
                      value.goals.map((entry) =>
                        entry.id === goal.id
                          ? { ...entry, target: minor === null ? null : { currency, minor } }
                          : entry,
                      ),
                    )
                  }
                />
                <CalendarDateField
                  label="Target date"
                  value={goal.targetOn}
                  disabled={disabled}
                  onChange={(targetOn) =>
                    update(
                      "goals",
                      value.goals.map((entry) =>
                        entry.id === goal.id ? { ...entry, targetOn } : entry,
                      ),
                    )
                  }
                  hint="Optional; leave blank when unknown."
                />
                <div {...stylex.props(styles.full)}>
                  {textField(
                    "Target source",
                    goal.source,
                    (source) =>
                      update(
                        "goals",
                        value.goals.map((entry) =>
                          entry.id === goal.id ? { ...entry, source } : entry,
                        ),
                      ),
                    disabled,
                    "Where this target came from.",
                  )}
                </div>
              </div>
            </div>
          ))}
          <Button
            variant="secondary"
            size="compact"
            disabled={disabled || value.goals.length >= maxGoals}
            onClick={addGoal}
            {...stylex.props(styles.action)}
          >
            Add goal
          </Button>
        </div>
      </FieldGroup>

      <FieldGroup
        legend="Reserves"
        description="Protect obligations with an explicit minimum and optional target. These values are separate from goal coverage evidence."
      >
        <div {...stylex.props(styles.section)}>
          {value.reserves.map((reserve, index) => (
            <div {...stylex.props(styles.row)} key={reserve.id}>
              <div {...stylex.props(styles.rowHeader)}>
                <p {...stylex.props(styles.rowLabel)}>RESERVE {index + 1}</p>
                <Button
                  variant="quiet"
                  size="compact"
                  disabled={disabled}
                  onClick={() =>
                    update(
                      "reserves",
                      value.reserves.filter((entry) => entry.id !== reserve.id),
                    )
                  }
                >
                  Remove
                </Button>
              </div>
              <div {...stylex.props(styles.fields)}>
                {textField(
                  "Label",
                  reserve.label,
                  (label) =>
                    update(
                      "reserves",
                      value.reserves.map((entry) =>
                        entry.id === reserve.id ? { ...entry, label } : entry,
                      ),
                    ),
                  disabled,
                  "For example, emergency reserve.",
                )}
                <MoneyField
                  label="Minimum"
                  currency={currency}
                  minor={reserve.minimum?.minor ?? null}
                  disabled={disabled}
                  onChange={(minor) =>
                    update(
                      "reserves",
                      value.reserves.map((entry) =>
                        entry.id === reserve.id
                          ? { ...entry, minimum: minor === null ? null : { currency, minor } }
                          : entry,
                      ),
                    )
                  }
                />
                <MoneyField
                  label="Target (optional)"
                  currency={currency}
                  minor={reserve.target?.minor ?? null}
                  required={false}
                  disabled={disabled || Boolean(reserve.targetBasis)}
                  onChange={(minor) =>
                    update(
                      "reserves",
                      value.reserves.map((entry) =>
                        entry.id === reserve.id
                          ? { ...entry, target: minor === null ? null : { currency, minor } }
                          : entry,
                      ),
                    )
                  }
                />
                {reserve.targetBasis ? (
                  <>
                    <Field label="Months of essentials" required>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        step={1}
                        value={reserve.targetBasis.months}
                        disabled={disabled}
                        onChange={(event) => {
                          const months = Number(event.target.value);
                          if (!Number.isSafeInteger(months) || months < 1 || months > 120) return;
                          update(
                            "reserves",
                            value.reserves.map((entry) => {
                              if (entry.id !== reserve.id || !entry.targetBasis) return entry;
                              const basis = { ...entry.targetBasis, months };
                              return {
                                ...entry,
                                targetBasis: basis,
                                target: basis.monthlySpending
                                  ? {
                                      currency: basis.monthlySpending.currency,
                                      minor: String(
                                        BigInt(basis.monthlySpending.minor) * BigInt(months),
                                      ),
                                    }
                                  : null,
                              };
                            }),
                          );
                        }}
                      />
                    </Field>
                    <MoneyField
                      label="Monthly essential expenses"
                      currency={currency}
                      minor={reserve.targetBasis.monthlySpending?.minor ?? null}
                      required={false}
                      disabled={disabled}
                      onChange={(minor) => {
                        update(
                          "reserves",
                          value.reserves.map((entry) => {
                            if (entry.id !== reserve.id || !entry.targetBasis) return entry;
                            const monthlySpending = minor === null ? null : { currency, minor };
                            return {
                              ...entry,
                              targetBasis: { ...entry.targetBasis, monthlySpending },
                              target: monthlySpending
                                ? {
                                    currency,
                                    minor: String(
                                      BigInt(monthlySpending.minor) *
                                        BigInt(entry.targetBasis.months),
                                    ),
                                  }
                                : null,
                            };
                          }),
                        );
                      }}
                    />
                  </>
                ) : null}
                <div {...stylex.props(styles.full)}>
                  {textField(
                    "Reserve source",
                    reserve.source,
                    (source) =>
                      update(
                        "reserves",
                        value.reserves.map((entry) =>
                          entry.id === reserve.id ? { ...entry, source } : entry,
                        ),
                      ),
                    disabled,
                    "Where this reserve policy came from.",
                  )}
                </div>
              </div>
            </div>
          ))}
          <Button
            variant="secondary"
            size="compact"
            disabled={disabled || value.reserves.length >= maxReserves}
            onClick={addReserve}
            {...stylex.props(styles.action)}
          >
            Add reserve
          </Button>
        </div>
      </FieldGroup>

      <FieldGroup
        legend="Current coverage evidence"
        description="Record the two sources separately. Empty amounts mean unknown; entering 0 is an explicit zero."
      >
        <div {...stylex.props(styles.section)}>
          {value.goals.map((goal) => {
            const existing =
              value.coverageInputs.find((entry) => entry.goalId === goal.id) ??
              ({
                goalId: goal.id,
                alreadyAllocatedToGoal: null,
                protectedReserveShortfall: null,
                allocationSource: "",
                reserveSource: "",
              } satisfies GoalCoverageInputsDto);
            const setCoverage = (next: GoalCoverageInputsDto) =>
              update("coverageInputs", [
                ...value.coverageInputs.filter((entry) => entry.goalId !== goal.id),
                next,
              ]);
            return (
              <div {...stylex.props(styles.row)} key={goal.id}>
                <p {...stylex.props(styles.rowLabel)}>{goal.label || "Unnamed goal"}</p>
                <div {...stylex.props(styles.fields)}>
                  <MoneyField
                    label="Already allocated"
                    currency={currency}
                    minor={existing.alreadyAllocatedToGoal?.minor ?? null}
                    disabled={disabled}
                    required={false}
                    onChange={(minor) =>
                      setCoverage({
                        ...existing,
                        alreadyAllocatedToGoal: minor === null ? null : { currency, minor },
                      })
                    }
                  />
                  <MoneyField
                    label="Protected reserve shortfall"
                    currency={currency}
                    minor={existing.protectedReserveShortfall?.minor ?? null}
                    disabled={disabled}
                    required={false}
                    onChange={(minor) =>
                      setCoverage({
                        ...existing,
                        protectedReserveShortfall: minor === null ? null : { currency, minor },
                      })
                    }
                  />
                  {textField(
                    "Allocation source",
                    existing.allocationSource,
                    (allocationSource) => setCoverage({ ...existing, allocationSource }),
                    disabled,
                    "Evidence for the allocated amount.",
                  )}
                  {textField(
                    "Reserve source",
                    existing.reserveSource,
                    (reserveSource) => setCoverage({ ...existing, reserveSource }),
                    disabled,
                    "Evidence for the reserve shortfall.",
                  )}
                </div>
              </div>
            );
          })}
          {value.goals.length === 0 ? (
            <p {...stylex.props(styles.unknown)}>Add a goal to record coverage evidence.</p>
          ) : null}
        </div>
      </FieldGroup>

      <DecisionActions
        state={
          readOnly ? "readonly" : error ? "invalid" : pending || submitting ? "loading" : "ready"
        }
        primary={
          <Button type="submit" disabled={disabled}>
            {readOnly ? "Read only" : pending || submitting ? "Saving…" : "Save policy"}
          </Button>
        }
        message={readOnly ? "Only an owner can change this policy." : undefined}
      />
    </form>
  );
}
