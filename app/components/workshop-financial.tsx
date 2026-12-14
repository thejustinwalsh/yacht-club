"use client";

import { useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";

import { MortgageStatementSummary } from "../../packages/ui/mortgage-statement-summary";
import { MortgagePayoffChart } from "../../packages/charts/mortgage-payoff-chart";
import { projectFixedRateMortgage } from "../../packages/domain/src/mortgage-projection";
import { calculateLotSaleEconomics } from "../../packages/domain/src/lot-sale-economics";
import { calculateSaleTaxEstimate } from "../../packages/domain/src/sale-tax-estimate";
import {
  evaluateSellRule,
  summarizeInvestmentLot,
  type InvestmentLotDto,
  type InvestmentQuoteDto,
  type SellRuleDto,
} from "../../packages/domain/src/investment-rules";
import { Button, MoneyField, SaleOutcome, Surface, Text } from "../../packages/ui";
import { InvestmentDecision } from "../../packages/ui/investment-decision";
import { InvestmentPriceLadder } from "./investment-price-ladder";
import { useAppTheme } from "./app-state";
import { useRenderCoordinator } from "./render-coordinator";
import { s } from "./workshop-financial.stylex";
import { WorkshopConvergence } from "./workshop-convergence";

const mortgageInput = {
  principal: { currency: "USD", minor: "4800000" },
  annualInterestRatePercent: "6.125",
  monthlyPrincipalAndInterest: { currency: "USD", minor: "184208" },
  monthlyEscrow: { currency: "USD", minor: "30000" },
  firstPaymentOn: "2026-10-01",
  paymentAnchorDay: 1,
  maxPayments: 144,
} as const;

const lot: InvestmentLotDto = {
  id: "workshop-lot",
  assetId: "example-fund",
  acquiredOn: "2023-04-12",
  quantity: { atoms: "12", scale: 0 },
  costBasis: { currency: "USD", minor: "120000" },
};

const quote: InvestmentQuoteDto = {
  assetId: lot.assetId,
  unitPrice: { currency: "USD", minorAtoms: "15000", scale: 0 },
  observedAt: "2026-09-29T14:00:00Z",
  source: "Manual quote",
  delayed: false,
};

const rule: SellRuleDto = {
  id: "workshop-threshold",
  lotId: lot.id,
  kind: "price-above",
  threshold: { currency: "USD", minorAtoms: "20000", scale: 0 },
  sellFractionBps: 2500,
};

function MortgageReserveSpecimen() {
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const [extra, setExtra] = useState("15000");
  const [selected, setSelected] = useState<"baseline" | "accelerated" | null>("accelerated");
  const [showAssumptions, setShowAssumptions] = useState(false);
  const projections = useMemo(
    () => ({
      baseline: projectFixedRateMortgage({
        ...mortgageInput,
        extraMonthlyPrincipal: { currency: "USD", minor: "0" },
      }),
      accelerated: projectFixedRateMortgage({
        ...mortgageInput,
        extraMonthlyPrincipal: { currency: "USD", minor: extra === "" ? "0" : extra },
      }),
    }),
    [extra],
  );

  return (
    <Surface as="section" padding="lg" aria-labelledby="workshop-mortgage-title">
      <div {...stylex.props(s.lead)}>
        <div {...stylex.props(s.leadHeader)}>
          <div>
            <h2 id="workshop-mortgage-title" {...stylex.props(s.heading)}>
              Mortgage payoff
            </h2>
          </div>
        </div>

        <MortgageStatementSummary
          revision={1}
          statement={{
            id: "workshop-mortgage",
            accountId: "workshop-loan",
            obligationId: "workshop-bill",
            planSetupRevision: 1,
            principal: mortgageInput.principal,
            asOfOn: "2026-09-29",
            nextPaymentOn: mortgageInput.firstPaymentOn,
            annualInterestRatePercent: mortgageInput.annualInterestRatePercent,
            monthlyPrincipalAndInterest: mortgageInput.monthlyPrincipalAndInterest,
            monthlyEscrow: mortgageInput.monthlyEscrow,
            monthlyMortgageInsurance: null,
            monthlyOtherCharges: null,
            totalMonthlyPayment: null,
            source: "Synthetic statement",
          }}
        />
        <div {...stylex.props(s.chart)}>
          <MortgagePayoffChart
            baseline={projections.baseline}
            accelerated={projections.accelerated}
            theme={theme}
            scheduler={scheduler}
            selected={selected}
            className={stylex.props(s.chartSurface).className}
            ariaLabel="Scheduled and accelerated mortgage principal projections"
          />
          <div {...stylex.props(s.series)}>
            <Button
              variant={selected === "baseline" ? "primary" : "secondary"}
              onClick={() => setSelected(selected === "baseline" ? null : "baseline")}
              aria-pressed={selected === "baseline"}
            >
              Scheduled payments
            </Button>
            <Button
              variant={selected === "accelerated" ? "primary" : "secondary"}
              onClick={() => setSelected(selected === "accelerated" ? null : "accelerated")}
              aria-pressed={selected === "accelerated"}
            >
              With extra principal
            </Button>
          </div>
        </div>

        <MoneyField
          label="Extra principal each month"
          currency="USD"
          minor={extra}
          onChange={(value) => setExtra(value ?? "0")}
        />
        <Button
          type="button"
          variant="quiet"
          size="compact"
          onClick={() => setShowAssumptions(!showAssumptions)}
          aria-expanded={showAssumptions}
        >
          {showAssumptions ? "Hide calculation assumptions" : "Show calculation assumptions"}
        </Button>
        {showAssumptions ? (
          <p {...stylex.props(s.note)}>
            Fixed note rate, monthly principal and interest, and separate escrow are projected from
            the saved statement. This is a scenario, not a servicer payoff quote.
          </p>
        ) : null}
      </div>
    </Surface>
  );
}

function InvestmentTaxSpecimen() {
  const summary = useMemo(
    () =>
      summarizeInvestmentLot({
        lot,
        quote,
        evaluatedAt: "2026-09-30T12:00:00Z",
        maxAgeSeconds: 172800,
      }),
    [],
  );
  const evaluation = useMemo(
    () =>
      evaluateSellRule({
        rule,
        lot,
        quote,
        evaluatedAt: "2026-09-30T12:00:00Z",
        maxAgeSeconds: 172800,
      }),
    [],
  );
  const economics = useMemo(
    () =>
      calculateLotSaleEconomics({
        lotId: lot.id,
        lotQuantity: lot.quantity,
        saleQuantity: { atoms: "3", scale: 0 },
        basis: lot.costBasis,
        unitPrice: quote.unitPrice,
        fees: { currency: "USD", minor: "5000" },
      }),
    [],
  );
  const taxEstimate = useMemo(
    () =>
      calculateSaleTaxEstimate({
        economics,
        assumptions: null,
        accountId: "workshop-account",
        assetTaxProfile: "taxable-security",
        saleOn: "2026-10-01",
        holdingPeriod: "unknown",
      }),
    [economics],
  );
  return (
    <Surface as="section" padding="lg" aria-labelledby="workshop-investment-title">
      <div {...stylex.props(s.lead)}>
        <div {...stylex.props(s.leadHeader)}>
          <div>
            <h2 id="workshop-investment-title" {...stylex.props(s.heading)}>
              Investment decision
            </h2>
          </div>
          <Text tone="muted">Manual quote · Sep 29, 2026</Text>
        </div>
        <InvestmentDecision
          lot={lot}
          summary={summary}
          instrumentLabel="Example fund"
          evaluation={evaluation}
          rule={rule}
          chart={<InvestmentPriceLadder lot={lot} quote={quote} rule={rule} />}
        />
        <SaleOutcome economics={economics} estimate={taxEstimate} title="Sale outcome" />
      </div>
    </Surface>
  );
}

/** A complete domain-backed financial specimen for the development workshop. */
export function WorkshopFinancial() {
  return (
    <section {...stylex.props(s.section)} aria-label="Financial composition specimens">
      <header {...stylex.props(s.header)}>
        <div>
          <h1 {...stylex.props(s.title)}>Financial decisions</h1>
        </div>
      </header>
      <WorkshopConvergence />
      <div {...stylex.props(s.grid)}>
        <MortgageReserveSpecimen />
        <InvestmentTaxSpecimen />
      </div>
    </section>
  );
}
