import { createHash } from "node:crypto";
import { InvalidAssetContributionScenarioError } from "../domain/src/asset-contribution-scenario.ts";
import { CurrencyMismatchError } from "../domain/src/money.ts";
import type { MortgageAssetConvergenceSnapshot } from "../domain/src/mortgage-asset-convergence.ts";
import type { StoredMortgageAssetScenario } from "../storage/mortgage-asset-scenarios.ts";
import type { MortgageAssetCoverageContext } from "./mortgage-asset-coverage-context.ts";
import {
  projectMortgageAssetScenario,
  InvalidMortgageAssetScenarioProjectionError,
} from "../domain/src/mortgage-asset-scenario-projection.ts";
import { prepareMortgageAssetCoverage } from "./mortgage-asset-coverage-context.ts";
import {
  MortgageScenarioRevisionConflictError,
  type createMortgageService,
} from "./mortgage-service.ts";
import type { createMortgageAssetScenarioService } from "./mortgage-asset-scenario-service.ts";
import type { createInvestmentService } from "./investment-service.ts";
import type { createTaxAssumptionsService } from "./tax-assumptions-service.ts";

export interface MortgageAssetScenarioEvidence {
  readonly key: string;
  readonly kind: string;
  readonly id: string;
  readonly revision: number | null;
}
export interface MortgageAssetScenarioEvaluation {
  readonly evidence: readonly MortgageAssetScenarioEvidence[];
  readonly status: "evaluated" | "unavailable";
  readonly reasons: readonly string[];
  readonly saved: StoredMortgageAssetScenario | null;
  readonly coverage: MortgageAssetCoverageContext | null;
  readonly projection: MortgageAssetConvergenceSnapshot | null;
  readonly evaluatedAt: string | null;
  readonly model: "contributions-only";
}
function unavailable(reasons: readonly string[]): MortgageAssetScenarioEvaluation {
  return {
    status: "unavailable",
    evidence: [],
    reasons,
    saved: null,
    coverage: null,
    projection: null,
    evaluatedAt: null,
    model: "contributions-only",
  };
}

/** Reads authorized evidence; evaluating a saved scenario never updates its pins or the live plan. */
export function createMortgageAssetScenarioApplication(options: {
  scenarios: Pick<ReturnType<typeof createMortgageAssetScenarioService>, "getHistory">;
  mortgages: Pick<ReturnType<typeof createMortgageService>, "getBook" | "comparePayoff">;
  investments: Pick<ReturnType<typeof createInvestmentService>, "getBook">;
  taxes: Pick<ReturnType<typeof createTaxAssumptionsService>, "getBook">;
}) {
  return {
    async evaluate(request: {
      accessToken: string;
      householdId: string;
      scenarioId: string;
      revision: number;
    }): Promise<MortgageAssetScenarioEvaluation> {
      if (!Number.isSafeInteger(request.revision) || request.revision < 1)
        throw new TypeError("Scenario revision must be a positive integer.");
      const history = await options.scenarios.getHistory(request);
      const saved = history.find((entry) => entry.revision === request.revision);
      if (!saved) return unavailable(["scenario-revision-unavailable"]);
      const scenario = saved.scenario;
      const context = { accessToken: request.accessToken, householdId: request.householdId };
      const [mortgages, investments, taxes] = await Promise.all([
        options.mortgages.getBook(context),
        options.investments.getBook(context),
        options.taxes.getBook(context),
      ]);
      const statement = mortgages.statements.find(
        (entry) =>
          entry.statement.id === scenario.mortgageId &&
          entry.revision === scenario.statementRevision,
      );
      if (!statement) return unavailable(["mortgage-evidence-changed"]);
      let mortgage;
      try {
        mortgage = await options.mortgages.comparePayoff({
          ...context,
          input: {
            householdId: request.householdId,
            mortgageId: scenario.mortgageId,
            statementRevision: scenario.statementRevision,
            termsRevision: scenario.termsRevision,
            extraMonthlyPrincipal: scenario.extraMonthlyPrincipal,
          },
        });
      } catch (error) {
        if (error instanceof MortgageScenarioRevisionConflictError)
          return unavailable(["mortgage-evidence-changed"]);
        throw error;
      }
      if (mortgage.status !== "available" || !mortgage.comparison)
        return unavailable(mortgage.unavailableReasons);
      const coverage = prepareMortgageAssetCoverage({
        householdId: request.householdId,
        scenario,
        book: investments.book,
        metadata: investments.book.taxLotMetadata,
        assumptions: taxes.assumptions,
        evaluatedAt: investments.evaluatedAt,
        maxQuoteAgeSeconds: investments.maxQuoteAgeSeconds,
      });
      const openingAfterTaxAssets =
        coverage.status === "evaluated" && coverage.coverage.kind === "estimated"
          ? coverage.coverage.netProceeds
          : null;
      const evidence: MortgageAssetScenarioEvidence[] = [];
      const addEvidence = (kind: string, id: string, revision: number | null) => {
        const key = `${kind}:${createHash("sha256")
          .update(JSON.stringify([request.householdId, kind, id, revision]))
          .digest("hex")}`;
        if (!evidence.some((entry) => entry.key === key))
          evidence.push({ key, kind, id, revision });
      };
      addEvidence("scenario", scenario.id, saved.revision);
      addEvidence("mortgage-statement", scenario.mortgageId, scenario.statementRevision);
      addEvidence("mortgage-terms", scenario.mortgageId, scenario.termsRevision);
      for (const lot of scenario.selectedLots) {
        addEvidence("lot", lot.lotId, null);
        if (lot.quoteId) addEvidence("quote", lot.quoteId, null);
        if (lot.metadataRevision) addEvidence("tax-metadata", lot.lotId, lot.metadataRevision);
        if (lot.taxAssumptionId)
          addEvidence("tax-assumption", lot.taxAssumptionId, lot.taxAssumptionRevision);
      }
      try {
        const projection = projectMortgageAssetScenario({
          scenario,
          revision: saved.revision,
          evidenceIds: evidence.map((entry) => entry.key),
          mortgage: {
            openingPrincipal: statement.statement.principal,
            asOfOn: statement.statement.asOfOn,
            rows: mortgage.comparison.accelerated.rows,
          },
          openingAfterTaxAssets,
        });
        // Membership may have changed while the independent reads were in flight.
        await options.scenarios.getHistory(request);
        return {
          status: "evaluated" as const,
          reasons: [],
          evidence,
          saved,
          coverage,
          projection,
          evaluatedAt: investments.evaluatedAt,
          model: "contributions-only" as const,
        };
      } catch (error) {
        if (error instanceof InvalidAssetContributionScenarioError)
          return unavailable(["contribution-path-invalid"]);
        if (error instanceof CurrencyMismatchError) return unavailable(["currency-mismatch"]);
        if (error instanceof InvalidMortgageAssetScenarioProjectionError)
          return unavailable(["scenario-horizon-or-schedule-invalid"]);
        throw error;
      }
    },
  };
}
