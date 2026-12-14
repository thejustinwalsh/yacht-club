"use client";

import type { StoredTaxAssumptions } from "../../packages/storage/index";
import {
  TaxLotMetadataEditor,
  type TaxLotAccountOption,
  type TaxLotHoldingPeriodOption,
  type TaxLotMetadataEditorProps,
} from "../../packages/ui/tax-lot-fields";

/**
 * Builds holding-period choices only from the authorized assumption snapshot.
 * The editor still requires the user to enter the lot's eligibility date; this
 * adapter supplies the policy revision and source evidence identity.
 */
export function holdingPeriodOptionsForTaxLot(
  assumptions: readonly StoredTaxAssumptions[],
  input: Readonly<{
    accountId: string;
    assetTaxProfile: string;
  }>,
): readonly TaxLotHoldingPeriodOption[] {
  const options: TaxLotHoldingPeriodOption[] = [];
  for (const stored of assumptions) {
    const set = stored.assumptions;
    if (
      set.status !== "approved" ||
      set.assetTaxProfile !== input.assetTaxProfile ||
      !set.accountIds.includes(input.accountId)
    ) {
      continue;
    }
    for (const source of set.sourceEvidence) {
      options.push({
        id: `${set.id}:${stored.revision}:${source.id}`,
        label: `${set.id} · revision ${stored.revision} · ${source.title}`,
        policyId: set.id,
        policyRevision: stored.revision,
        sourceEvidenceId: source.id,
      });
    }
  }
  return options;
}

export type TaxLotDetailsProps = Omit<TaxLotMetadataEditorProps, "holdingPeriodOptions"> &
  Readonly<{
    assumptions: readonly StoredTaxAssumptions[];
  }>;

/** Connected composition for the tax-lot editor; facts remain server-owned. */
export function TaxLotDetails({ assumptions, ...props }: TaxLotDetailsProps) {
  return (
    <TaxLotMetadataEditor
      {...props}
      holdingPeriodOptions={holdingPeriodOptionsForTaxLot(assumptions, {
        accountId: props.value.accountId,
        assetTaxProfile: props.value.assetTaxProfile,
      })}
    />
  );
}

export type { TaxLotAccountOption };
