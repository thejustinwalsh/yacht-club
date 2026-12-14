"use client";
import { DataTableHeader } from "../../packages/ui/data-table-control";
import { paycheckProposalBaseline } from "../../packages/domain/src/paycheck-proposal-baseline";
import * as stylex from "@stylexjs/stylex";
import type { SetupPayPeriodPreviewDto } from "../../packages/domain/src/setup";
import type { HouseholdStrategyPreview } from "../../packages/domain/src/household-strategy-preview";
import type { HouseholdPaycheckAggregate } from "../../packages/domain/src/household-paycheck-aggregate";
import { AllocationFlow } from "../../packages/charts";
import { Button, ChartFrame, AllocationKey, Text } from "../../packages/ui";
import { tokens } from "../../packages/ui/tokens.stylex";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { SelectionProvider, useInspection, useSelection } from "./selection";
import { useRenderCoordinator } from "./render-coordinator";
import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useAppTheme } from "./app-state";
import {
  createAllocationExpansionScope,
  type AllocationExpansionScope as ExpansionScope,
  type AllocationExpansionSnapshot,
} from "../../packages/behaviors/allocation-expansion";
import {
  buildPaycheckAllocationBreakdown,
  type PaycheckAllocationChild,
} from "./paycheck-allocation-breakdown";
const styles = stylex.create({
  frame: {
    containerName: "plan-allocation",
    containerType: "inline-size",
    "@media (min-width: 56.001rem)": {
      height: "100%",
      gridTemplateRows: "auto 1fr auto",
    },
  },
  composition: {
    display: "grid",
    alignItems: "center",
    gap: tokens.space2,
    minWidth: 0,
  },
  standardComposition: {
    gridTemplateColumns: {
      default: "minmax(0, 1fr) minmax(0, 10.5rem)",
      "@container plan-allocation (max-width: 26rem)": "minmax(0, 1fr)",
    },
  },
  keys: {
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
  },
  standardKeys: {
    gridTemplateColumns: {
      default: "minmax(0, 1fr)",
      "@container plan-allocation (max-width: 26rem)":
        "repeat(auto-fit, minmax(min(100%, 8rem), 1fr))",
    },
  },
  compactComposition: {
    gridTemplateColumns: {
      default: "minmax(0, 1fr)",
      "@container plan-allocation (min-width: 18rem) and (max-width: 26rem)":
        "minmax(0, 1fr) minmax(9rem, 9.5rem)",
      "@container plan-allocation (min-width: 26.001rem)": "minmax(0, 1fr) minmax(10rem, 12rem)",
    },
  },
  compactKeys: {
    gap: tokens.space1,
    gridTemplateColumns: {
      default: "minmax(0, 1fr)",
      "@container plan-allocation (max-width: 17.999rem)":
        "repeat(auto-fit, minmax(min(100%, 8rem), 1fr))",
    },
  },
  table: {
    width: "100%",
    textAlign: "start",
    fontVariantNumeric: "tabular-nums",
  },
  key: { minHeight: 44 },
  source: { display: "grid", gap: tokens.space1, minWidth: 0 },
  sourceLabel: { color: tokens.colorTextMuted, fontSize: "0.75rem" },
  sourceAmount: {
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    fontVariantNumeric: "tabular-nums",
  },
  back: { minHeight: 44 },
});
function AllocationChoice({
  id,
  label,
  amount,
  color,
  onActivate,
  actionLabel,
  minHeight,
}: {
  id: string;
  label: string;
  amount: string;
  color: string;
  onActivate?: () => void;
  actionLabel?: string;
  minHeight?: number;
}) {
  const behavior = useInspection(id);
  return (
    <AllocationKey
      layout="stacked"
      label={label}
      amount={amount}
      color={color}
      selected={behavior.selected}
      {...behavior.props}
      aria-label={actionLabel}
      onClick={onActivate ?? behavior.props.onClick}
      aria-pressed={behavior.pinned}
      className={stylex.props(minHeight === 44 && styles.key).className}
    />
  );
}

const emptySubscribe = () => () => {};
const emptySnapshot: AllocationExpansionSnapshot = {
  scopeId: "",
  parentId: null,
  sourceKey: "",
  revision: 0,
};

function useAllocationExpansion(scopeId: string, sourceKey: string, parentIds: readonly string[]) {
  const { world } = useSelection();
  const [scope, setScope] = useState<ExpansionScope | null>(null);
  useEffect(() => {
    if (!world?.isInitialized) {
      setScope(null);
      return;
    }
    const next = createAllocationExpansionScope(scopeId, world);
    setScope(next);
    return () => {
      next.dispose();
    };
  }, [scopeId, world]);
  useEffect(() => {
    scope?.setSource(sourceKey, parentIds);
  }, [scope, sourceKey, parentIds]);
  const snapshot = useSyncExternalStore(
    scope?.subscribe ?? emptySubscribe,
    scope?.getSnapshot ?? (() => emptySnapshot),
    () => emptySnapshot,
  );
  return {
    parentId:
      snapshot.sourceKey === sourceKey && parentIds.includes(snapshot.parentId ?? "")
        ? snapshot.parentId
        : null,
    expand: (id: string) => scope?.expand(id) ?? false,
    collapse: () => scope?.collapse() ?? false,
  };
}
function Content({
  allocations: values,
  currency,
  title,
  detail,
  drilldowns,
  density = "standard",
  showData = true,
  scopeId,
}: {
  density?: "standard" | "compact";
  showData?: boolean;
  allocations: readonly {
    id: string;
    label: string;
    minor: string;
    color: string;
  }[];
  currency: string;
  title: string;
  detail?: string;
  scopeId: string;
  drilldowns?: Readonly<
    Record<
      string,
      readonly {
        id: string;
        label: string;
        minor: string;
        color: string;
        detail?: string;
      }[]
    >
  >;
}) {
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const selection = useSelection();
  const total = values.reduce((sum, item) => sum + BigInt(item.minor), 0n);
  const chartColor = (color: string) =>
    theme === "dark"
      ? color
      : ({ "#ff784f": "#ed4b18", "#b49aff": "#6435d7", "#d9ef24": "#718000" }[color] ?? color);
  const allocations = values.map((item) => ({
    ...item,
    color: chartColor(item.color),
  }));
  const sourceKey = JSON.stringify([
    values.map(({ id, label, minor, color }) => [id, label, minor, color]),
    Object.entries(drilldowns ?? {}).map(([id, children]) => [
      id,
      children.map(({ id: childId, label, minor, color, detail }) => [
        childId,
        label,
        minor,
        color,
        detail,
      ]),
    ]),
  ]);
  const initialParentIds = Object.keys(drilldowns ?? {}).filter((id) =>
    allocations.some((item) => item.id === id),
  );
  const branchByParent = new Map<string, ReturnType<typeof buildPaycheckAllocationBreakdown>>();
  for (const parentId of initialParentIds) {
    const parent = allocations.find((item) => item.id === parentId);
    const children = drilldowns?.[parentId];
    if (!parent || !children) continue;
    const branch = buildPaycheckAllocationBreakdown(
      parentId,
      parent.minor,
      children.map((item) => ({ ...item, color: chartColor(item.color) })),
    );
    if (!branch) continue;
    branchByParent.set(parentId, branch);
  }
  const parentIds = [...branchByParent.keys()];
  const expansion = useAllocationExpansion(scopeId, sourceKey, parentIds);
  if (values.some((item) => BigInt(item.minor) < 0n))
    return <Text>Review the shortfall before assigning more money.</Text>;
  if (total === 0n) return <Text>No funds are assigned in this snapshot yet.</Text>;
  const activeParentId = parentIds.includes(expansion.parentId ?? "") ? expansion.parentId : null;
  const activeBranch = activeParentId ? branchByParent.get(activeParentId) : null;
  const displayed = activeBranch?.children ?? allocations;
  const fullDisplayed = activeBranch?.allChildren ?? allocations;
  const activate = (id: string) => {
    if (branchByParent.has(id)) {
      expansion.expand(id);
      selection.pin(id);
      return;
    }
    selection.pin(id);
  };
  const collapse = () => {
    expansion.collapse();
    selection.pin(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    if (activeParentId) {
      event.preventDefault();
      collapse();
    } else {
      selection.clear();
    }
  };
  return (
    <ChartFrame
      density={density}
      title={title}
      data-patch-narration-target="paycheck"
      detail={detail}
      onKeyDown={onKeyDown}
      action={
        activeParentId ? (
          <Button
            variant="quiet"
            size="compact"
            onClick={collapse}
            aria-label={`Collapse ${title} allocation branch`}
            className={stylex.props(styles.back).className}
          >
            ← Back
          </Button>
        ) : undefined
      }
      className={stylex.props(styles.frame).className}
      dataTable={
        showData ? (
          <table aria-label="Paycheck allocation amounts" {...stylex.props(styles.table)}>
            <caption hidden>Exact allocation amounts</caption>
            <DataTableHeader>
              <th scope="col">Category</th>
              <th scope="col">Amount</th>
            </DataTableHeader>
            <tbody>
              {fullDisplayed.map((item) => (
                <tr key={item.id}>
                  <th scope="row">{item.label}</th>
                  <td>
                    {formatMoneyValue({
                      currency,
                      minor: item.minor,
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : undefined
      }
    >
      <div
        {...stylex.props(
          styles.composition,
          density === "compact" ? styles.compactComposition : styles.standardComposition,
        )}
      >
        <div {...stylex.props(styles.source)} data-allocation-source="">
          <span {...stylex.props(styles.sourceLabel)}>Allocated</span>
          <strong {...stylex.props(styles.sourceAmount)}>
            {formatMoneyValue({ currency, minor: String(total) })}
          </strong>
          <AllocationFlow
            height={density === "compact" ? 120 : 200}
            allocations={allocations}
            totalMinor={String(total)}
            breakdown={
              activeBranch
                ? { parentId: activeBranch.parentId, children: activeBranch.children }
                : null
            }
            selectedId={selection.selectedId ?? null}
            theme={theme}
            ariaLabel={`${title} flow`}
            scheduler={scheduler}
            onHover={selection.hover}
            onFocus={selection.focus}
            onActivate={activate}
          />
        </div>
        <div
          {...stylex.props(
            styles.keys,
            density === "compact" ? styles.compactKeys : styles.standardKeys,
          )}
        >
          {displayed.map((item) => (
            <AllocationChoice
              key={item.id}
              {...item}
              amount={formatMoneyValue({
                currency,
                minor: item.minor,
              })}
              onActivate={() => activate(item.id)}
              actionLabel={branchByParent.has(item.id) ? `Expand ${item.label}` : item.label}
              minHeight={44}
            />
          ))}
        </div>
      </div>
    </ChartFrame>
  );
}
export function PlanAllocation({
  preview,
  title = "This period",
  density,
  showData = true,
  obligationLabels,
  strategyPreview,
  allocationLabels,
}: {
  density?: "standard" | "compact";
  showData?: boolean;
  preview: SetupPayPeriodPreviewDto;
  title?: string;
  obligationLabels?: ReadonlyMap<string, string>;
  allocationLabels?: ReadonlyMap<string, string>;
  strategyPreview?: HouseholdStrategyPreview | null;
}) {
  const targets =
    strategyPreview?.strategyAllocations.filter(
      (entry) => entry.funding === "available-cash" && entry.target.kind !== "obligation",
    ) ?? [];
  const protectedAmount = strategyPreview?.committedCash;
  return (
    <SelectionProvider id="household-plan-allocation">
      {preview.reserved && preview.safeToSpend ? (
        <Content
          density={density}
          showData={showData}
          currency={preview.reserved.currency}
          title={title}
          scopeId="household-plan-allocation"
          drilldowns={{
            "plan-targets": targets.flatMap((entry) =>
              entry.amount
                ? [
                    {
                      id: `${entry.allocationId}:${entry.on}`,
                      label: allocationLabels?.get(entry.allocationId) ?? "Budget target",
                      minor: entry.amount.minor,
                      color: "#d9ef24",
                      detail: entry.on,
                    },
                  ]
                : [],
            ),
            "plan-reserved": preview.reservations.map((entry) => ({
              id: `${entry.obligationId}:${entry.dueOn}`,
              label: `${obligationLabels?.get(entry.obligationId) ?? "Commitment"} · ${entry.dueOn}`,
              minor: entry.amount.minor,
              color: "#ff784f",
            })),
          }}
          allocations={[
            {
              id: "plan-reserved",
              label: "Commitments",
              minor: preview.reserved.minor,
              color: "#ff784f",
            },
            ...(protectedAmount && BigInt(protectedAmount.minor) > 0n
              ? [
                  {
                    id: "plan-targets",
                    label: "Budget targets",
                    minor: protectedAmount.minor,
                    color: "#d9ef24",
                  },
                ]
              : []),
            {
              id: "plan-remaining",
              label: "Remaining",
              minor: preview.safeToSpend.minor,
              color: "#b49aff",
            },
          ]}
        />
      ) : null}
    </SelectionProvider>
  );
}

export function PaycheckAllocation({
  review,
  activity,
  proposal,
  aggregate,
  density,
  showData = true,
  obligationLabels,
  allocationLabels,
  categoryLabels,
}: {
  density?: "standard" | "compact";
  showData?: boolean;
  obligationLabels?: ReadonlyMap<string, string>;
  allocationLabels?: ReadonlyMap<string, string>;
  categoryLabels?: ReadonlyMap<string, string>;
  review: import("../../packages/domain/src/paycheck-review").PaycheckReviewDto;
  proposal?: import("../../packages/domain/src/paycheck-review").PayPeriodPlanProposalDto;
  activity?:
    | import("../../packages/domain/src/pay-period-activity").PayPeriodActivitySnapshot
    | null;
  aggregate?: HouseholdPaycheckAggregate | null;
}) {
  if (aggregate) {
    if (aggregate.status === "mixed-currencies" || aggregate.status === "unavailable") {
      return (
        <Text>
          A combined household allocation is unavailable until every reviewed paycheck has a
          compatible currency and complete allocation details.
        </Text>
      );
    }
    if (
      !aggregate.actualIncome ||
      !aggregate.savings ||
      !aggregate.reserved ||
      !aggregate.strategyProtected ||
      !aggregate.flexibleRemainder
    ) {
      return <Text>Household allocation totals are not available for this period.</Text>;
    }
    const groupedStrategy = new Map<
      string,
      { id: string; label: string; minor: string; color: string }
    >();
    const groupedStrategyChildren = new Map<string, PaycheckAllocationChild[]>();
    const strategyLabels: Record<string, string> = {
      debt: "Debt payments",
      "mortgage-principal": "Extra principal",
      reserve: "Reserves",
      investment: "Investing",
      "budget-category": "Budget targets",
    };
    for (const occurrence of aggregate.strategyOccurrences) {
      if (occurrence.funding !== "available-cash" || occurrence.targetKind === "obligation")
        continue;
      const current = groupedStrategy.get(occurrence.targetKind);
      groupedStrategy.set(occurrence.targetKind, {
        id: `household-${occurrence.targetKind}`,
        label: strategyLabels[occurrence.targetKind] ?? "Protected targets",
        minor: String(BigInt(current?.minor ?? "0") + BigInt(occurrence.amount.minor)),
        color: occurrence.targetKind === "budget-category" ? "#d9ef24" : "#b49aff",
      });
      const childKind = strategyLabels[occurrence.targetKind] ?? "Protected target";
      const children = groupedStrategyChildren.get(occurrence.targetKind) ?? [];
      children.push({
        id: `${occurrence.allocationId}:${occurrence.targetId}:${occurrence.on}`,
        label:
          (occurrence.targetKind === "budget-category"
            ? categoryLabels?.get(occurrence.targetId)
            : allocationLabels?.get(occurrence.allocationId)) ?? `${childKind} · ${occurrence.on}`,
        minor: occurrence.amount.minor,
        color: occurrence.targetKind === "budget-category" ? "#d9ef24" : "#b49aff",
        detail: "Saved strategy occurrence",
      });
      groupedStrategyChildren.set(occurrence.targetKind, children);
    }
    const groupedStrategyMinor = [...groupedStrategy.values()].reduce(
      (sum, item) => sum + BigInt(item.minor),
      0n,
    );
    const strategyProtectedMinor = BigInt(aggregate.strategyProtected.minor);
    const strategyAllocations =
      groupedStrategyMinor === strategyProtectedMinor && groupedStrategy.size > 0
        ? [...groupedStrategy.values()]
        : [
            {
              id: "household-protected",
              label: "Protected targets",
              minor: aggregate.strategyProtected.minor,
              color: "#b49aff",
            },
          ];
    const strategyDrilldowns =
      groupedStrategyMinor === strategyProtectedMinor && groupedStrategy.size > 0
        ? Object.fromEntries(
            [...groupedStrategy.entries()].flatMap(([kind, item]) => {
              const children = groupedStrategyChildren.get(kind);
              return children ? [[item.id, children]] : [];
            }),
          )
        : {};
    const commitmentDetails = aggregate.reservationOccurrences.map((entry) => ({
      id: `${entry.obligationId}:${entry.dueOn}`,
      label: `${obligationLabels?.get(entry.obligationId) ?? "Commitment"} · ${entry.dueOn}`,
      minor: entry.amount.minor,
      color: "#ff784f",
      detail: `Due ${entry.dueOn}`,
    }));
    return (
      <SelectionProvider id={`household-paycheck-allocation-${review.id}`}>
        <Content
          density={density}
          showData={showData}
          currency={aggregate.actualIncome.currency}
          title="Household allocation"
          detail={`${formatMoneyValue(aggregate.actualIncome)} across ${aggregate.reviewIds.length} reviewed paycheck${aggregate.reviewIds.length === 1 ? "" : "s"}`}
          allocations={[
            {
              id: "household-commitments",
              label: "Commitments",
              minor: aggregate.reserved.minor,
              color: "#ff784f",
            },
            {
              id: "household-savings",
              label: "Additional savings",
              minor: aggregate.savings.minor,
              color: "#b49aff",
            },
            ...strategyAllocations,
            {
              id: "household-flexible",
              label: "Flexible",
              minor: aggregate.flexibleRemainder.minor,
              color: "#d9ef24",
            },
          ]}
          drilldowns={{
            "household-commitments": commitmentDetails,
            ...strategyDrilldowns,
          }}
          scopeId={`household-paycheck-allocation-${review.id}`}
        />
      </SelectionProvider>
    );
  }
  const { reserved, savings, flexibleRemainder } = paycheckProposalBaseline(review, proposal);
  const protectedGroups = new Map<
    string,
    { id: string; label: string; minor: string; color: string }
  >();
  const protectedDetails = new Map<string, PaycheckAllocationChild[]>();
  const labels = {
    debt: "Debt payments",
    "mortgage-principal": "Extra principal",
    reserve: "Reserves",
    investment: "Investing",
    "budget-category": "Budget",
  };
  for (const entry of proposal?.strategyAllocations ?? []) {
    if (
      entry.funding !== "available-cash" ||
      entry.target.kind === "obligation" ||
      (activity && entry.target.kind === "budget-category")
    )
      continue;
    const kind = entry.target.kind;
    const prior = protectedGroups.get(kind);
    protectedGroups.set(kind, {
      id: `paycheck-${kind}`,
      label: labels[kind],
      minor: String(BigInt(prior?.minor ?? "0") + BigInt(entry.amount.minor)),
      color: kind === "debt" || kind === "mortgage-principal" ? "#ff784f" : "#b49aff",
    });
    const children = protectedDetails.get(kind) ?? [];
    children.push({
      id: `${entry.allocationId}:${entry.target.id}:${entry.on}`,
      label:
        (entry.target.kind === "budget-category"
          ? categoryLabels?.get(entry.target.id)
          : allocationLabels?.get(entry.allocationId)) ?? `${labels[kind]} · ${entry.on}`,
      minor: entry.amount.minor,
      color:
        kind === "budget-category"
          ? "#d9ef24"
          : kind === "debt" || kind === "mortgage-principal"
            ? "#ff784f"
            : "#b49aff",
      detail: `Saved target · ${entry.on}`,
    });
    protectedDetails.set(kind, children);
  }
  if (!reserved || !savings || !flexibleRemainder) return null;
  const commitmentDetails = activity
    ? activity.reservations.map((entry) => ({
        id: `${entry.obligationId}:${entry.dueOn}`,
        label: `${obligationLabels?.get(entry.obligationId) ?? "Commitment"} · ${entry.dueOn}`,
        minor: entry.remaining.minor,
        color: "#ff784f",
        detail: `Due ${entry.dueOn}`,
      }))
    : review.reservations.map((entry) => ({
        id: `${entry.obligationId}:${entry.dueOn}`,
        label: `${obligationLabels?.get(entry.obligationId) ?? "Commitment"} · ${entry.dueOn}`,
        minor: entry.amount.minor,
        color: "#ff784f",
        detail: `Due ${entry.dueOn}`,
      }));
  const protectedDrilldowns = Object.fromEntries(
    [...protectedGroups.values()].flatMap((group) => {
      const children = protectedDetails.get(group.id.replace("paycheck-", ""));
      return children?.length ? [[group.id, children]] : [];
    }),
  );
  return (
    <SelectionProvider id={`paycheck-allocation-${review.id}`}>
      <Content
        density={density}
        showData={showData}
        currency={review.actualIncome.currency}
        scopeId={`paycheck-allocation-${review.id}`}
        title="This paycheck"
        detail={`${formatMoneyValue(review.actualIncome)} received · ${review.deposit.confirmedOn}`}
        allocations={[
          {
            id: "paycheck-obligations",
            label: "Commitments",
            minor: activity?.remainingReserved.minor ?? reserved.minor,
            color: "#ff784f",
          },
          {
            id: "paycheck-savings",
            label: "Additional savings",
            minor: savings.minor,
            color: "#b49aff",
          },
          ...protectedGroups.values(),
          {
            id: "paycheck-flexible",
            label:
              activity &&
              proposal?.strategyAllocations?.some(
                (entry) => entry.target.kind === "budget-category",
              )
                ? "Budget & flexible"
                : "Flexible",
            minor: activity?.availableSpending.minor ?? flexibleRemainder.minor,
            color: "#d9ef24",
          },
        ]}
        drilldowns={{
          "paycheck-obligations": commitmentDetails,
          ...protectedDrilldowns,
        }}
      />
    </SelectionProvider>
  );
}
