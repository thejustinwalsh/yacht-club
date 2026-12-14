"use client";

import { useMemo } from "react";
import { DebtPayoffChart } from "../../packages/charts/debt-payoff-chart";
import { createDebtPayoffGeometry } from "../../packages/charts/debt-payoff-geometry";
import type { CreditCardBudgetProjectionRow } from "../../packages/domain/src/credit-card-budget-projection";
import type { CreditCardStatement } from "../../packages/domain/src/credit-card-statement";
import { useAppTheme } from "./app-state";
import { useRenderCoordinator } from "./render-coordinator";

export function CreditCardPayoffChart({
  name,
  statement,
  rows,
  density,
}: {
  name: string;
  statement: CreditCardStatement;
  rows: readonly CreditCardBudgetProjectionRow[];
  density?: "default" | "compact";
}) {
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const geometry = useMemo(
    () => createDebtPayoffGeometry({ asOfOn: statement.asOfOn, balance: statement.balance, rows }),
    [statement.asOfOn, statement.balance, rows],
  );
  return (
    <DebtPayoffChart
      geometry={geometry}
      theme={theme}
      scheduler={scheduler}
      ariaLabel={`${name} projected balance`}
      density={density}
    />
  );
}
