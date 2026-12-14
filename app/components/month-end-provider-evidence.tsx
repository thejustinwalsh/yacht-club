"use client";

import * as stylex from "@stylexjs/stylex";
import type { ProviderMonthEndEvidenceProjection } from "../../packages/storage/provider-month-end-evidence";
import { Button, Stack, Text } from "../../packages/ui";
import {
  DataTableDisclosure,
  DataTableHeader,
  dataTableStyles,
} from "../../packages/ui/data-table-control";
import { formatMoneyValue } from "../../packages/ui/money-input";

type Props = {
  evidence: ProviderMonthEndEvidenceProjection | null | undefined;
  currency: string;
  timezone: string;
  canEdit: boolean;
  onUse(amountMinor: string, source: string): void;
};

/** Imported observations assist an owner's reconciliation; they never certify coverage. */
export function MonthEndProviderEvidence({ evidence, currency, timezone, canEdit, onUse }: Props) {
  if (!evidence) return null;
  const total = evidence.candidateTotal?.currency === currency ? evidence.candidateTotal : null;
  const timestamp = (value: string | null) =>
    value
      ? new Intl.DateTimeFormat(undefined, {
          timeZone: timezone,
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(value))
      : "—";
  const status = (value: string) => {
    switch (value) {
      case "same-day":
        return "Observed on closing day";
      case "earlier":
        return "Earlier observation";
      case "ambiguous":
        return "Review account mapping";
      case "invalid":
        return "Unusable observation";
      case "partial":
        return "Incomplete provider snapshot";
      case "missing":
        return "No observation";
      default:
        return "Needs review";
    }
  };
  const useObserved = () => {
    if (!total) return;
    const sources = evidence.accounts
      .map(
        (account) =>
          `${account.accountId}: ${account.provenance?.localConnectionId ?? "missing"}/${account.provenance?.snapshotId ?? "missing"}, mapping ${account.provenance?.mappingRevision ?? "unknown"}, observed ${account.balanceObservedAt ?? "unknown"}`,
      )
      .join("; ");
    onUse(total.minor, `Reviewed SimpleFIN observations for ${evidence.closingOn}. ${sources}`);
  };
  return (
    <DataTableDisclosure label="Review imported balances">
      <Stack gap="md">
        <Text size="sm" tone="muted">
          Observations are shown in {timezone}. Check them against closing statements; they may
          precede the final transactions of the day.
        </Text>
        {evidence.accounts.length ? (
          <table
            aria-label="Imported month-end balance observations"
            {...stylex.props(dataTableStyles.table)}
          >
            <DataTableHeader>
              {["Account", "Observed balance", "Observed at", "Status"].map((label) => (
                <th
                  key={label}
                  scope="col"
                  {...stylex.props(
                    dataTableStyles.cell,
                    dataTableStyles.header,
                    label === "Account" && dataTableStyles.rowLabel,
                  )}
                >
                  {label}
                </th>
              ))}
            </DataTableHeader>
            <tbody>
              {evidence.accounts.map((account) => (
                <tr key={account.accountId}>
                  <th scope="row" {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                    {account.name}
                  </th>
                  <td {...stylex.props(dataTableStyles.cell)}>
                    {account.amount ? formatMoneyValue(account.amount) : "—"}
                  </td>
                  <td {...stylex.props(dataTableStyles.cell)}>
                    {timestamp(account.balanceObservedAt)}
                  </td>
                  <td {...stylex.props(dataTableStyles.cell)}>{status(account.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Text size="sm">No cash accounts are available for this review.</Text>
        )}
        {total ? (
          <>
            <Text size="sm">Observed total: {formatMoneyValue(total)}</Text>
            {canEdit ? (
              <Button variant="secondary" onClick={useObserved}>
                Use observed total for review
              </Button>
            ) : null}
          </>
        ) : (
          <Text size="sm" tone="muted">
            A total is unavailable until all cash accounts have usable closing-day observations in{" "}
            {currency}. Enter reconciled closing cash below.
          </Text>
        )}
      </Stack>
    </DataTableDisclosure>
  );
}
