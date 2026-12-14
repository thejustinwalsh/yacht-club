"use client";
import { useState } from "react";
import { Button, Cluster, Text } from "../../packages/ui";
import { projectFixedRateMortgage } from "../../packages/domain/src/mortgage-projection";
import { calculateMortgageAssetConvergence } from "../../packages/domain/src/mortgage-asset-convergence";
import { MortgageAssetConvergence } from "./mortgage-asset-convergence";

const mortgage = projectFixedRateMortgage({
  principal: { currency: "USD", minor: "4800000" },
  annualInterestRatePercent: "6.125",
  monthlyPrincipalAndInterest: { currency: "USD", minor: "184208" },
  monthlyEscrow: { currency: "USD", minor: "30000" },
  extraMonthlyPrincipal: { currency: "USD", minor: "0" },
  firstPaymentOn: "2026-10-01",
  maxPayments: 144,
});
export function WorkshopConvergence() {
  const [missing, setMissing] = useState(false);
  const snapshot = calculateMortgageAssetConvergence({
    scenarioId: "workshop-coverage",
    assumptionRevision: missing ? 2 : 1,
    evidenceIds: ["synthetic-mortgage", "synthetic-after-tax-values"],
    samples: mortgage.rows.slice(0, 24).map((row, index) => ({
      date: row.paymentOn,
      mortgagePrincipal: row.closingPrincipal,
      afterTaxAssets:
        missing && index >= 6 && index <= 10
          ? null
          : { currency: "USD", minor: String(2000000n + BigInt(index + 1) * 100000n) },
    })),
  });
  return (
    <section aria-label="Synthetic convergence composition">
      <Cluster>
        <Button
          variant={!missing ? "primary" : "secondary"}
          aria-pressed={!missing}
          onClick={() => setMissing(false)}
        >
          Complete evidence
        </Button>
        <Button
          variant={missing ? "primary" : "secondary"}
          aria-pressed={missing}
          onClick={() => setMissing(true)}
        >
          Missing valuations
        </Button>
      </Cluster>
      <Text tone="muted">
        Synthetic scenario: USD 20,000 after tax plus USD 1,000 monthly contributions; no investment
        growth.
      </Text>
      <MortgageAssetConvergence snapshot={snapshot} />
    </section>
  );
}
