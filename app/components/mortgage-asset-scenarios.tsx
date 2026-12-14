"use client";
import { useEffect, useRef, useState } from "react";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import { Button, Cluster, Surface } from "../../packages/ui";
import { SelectField } from "../../packages/ui/select";
import { tokens } from "../../packages/ui/tokens.stylex";
import { MortgageAssetScenarioEditor } from "../../packages/ui/mortgage-asset-scenario-editor";
import {
  createMortgageAssetScenarioClient,
  mortgageAssetScenariosView,
  mortgageAssetScenarioEvaluationView,
  type HouseholdMortgageAssetScenarioRecord,
  type MortgageAssetScenarioEvaluationRecord,
} from "../../packages/data/src/mortgage-asset-scenario-client";
import {
  createInvestmentClient,
  investmentsView,
  type HouseholdInvestmentsRecord,
} from "../../packages/data/src/investment-client";
import {
  createTaxAssumptionsClient,
  taxAssumptionsView,
  type HouseholdTaxAssumptionsRecord,
} from "../../packages/data/src/tax-assumptions-client";
import {
  parseSaveMortgageAssetScenarioRequest,
  type MortgageAssetScenarioInput,
} from "../../packages/domain/src/mortgage-asset-scenario-input";
import type { StoredMortgageStatement, StoredMortgageTerms } from "../../packages/storage";
import { MortgageAssetConvergence } from "./mortgage-asset-convergence";

const s = stylex.create({
  root: { display: "grid", gap: tokens.space4, minWidth: 0 },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: tokens.space3,
  },
  title: { margin: 0, fontFamily: tokens.fontHeading, fontSize: "1.25rem" },
  note: { margin: 0, fontSize: ".875rem", color: tokens.colorTextMuted, lineHeight: 1.5 },
  error: { margin: 0, color: tokens.colorDanger, fontSize: ".875rem" },
});
const reasonText: Record<string, string> = {
  "mortgage-evidence-changed":
    "The mortgage statement or terms have changed. Review the scenario against the current loan facts.",
  "mismatched-balance": "Reconcile the mortgage balance before comparing it with investments.",
  "scenario-horizon-or-schedule-invalid": "Choose dates covered by the mortgage schedule.",
  "contribution-path-invalid": "Planned withdrawals exceed the available scenario assets.",
  "currency-mismatch": "The scenario and its selected investments need the same currency.",
  "pinned-metadata-unavailable":
    "Review the selected lots’ tax details before estimating after-tax coverage.",
  "no-selected-lots": "Choose the investment lots you want to compare with this mortgage.",
};

export function MortgageAssetScenarios({
  householdId,
  statement,
  terms,
  readOnly,
}: {
  householdId: string;
  statement: StoredMortgageStatement;
  terms: StoredMortgageTerms;
  readOnly: boolean;
}) {
  const [client] = useState(createMortgageAssetScenarioClient);
  const [investmentsClient] = useState(createInvestmentClient);
  const [taxClient] = useState(createTaxAssumptionsClient);
  const [book, setBook] = useState<HouseholdMortgageAssetScenarioRecord | null>(null);
  const [investments, setInvestments] = useState<HouseholdInvestmentsRecord | null>(null);
  const [taxes, setTaxes] = useState<HouseholdTaxAssumptionsRecord | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MortgageAssetScenarioInput | null>(null);
  const [evaluationState, setEvaluation] = useState<{
    key: string;
    value: MortgageAssetScenarioEvaluationRecord["evaluation"];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const requestId = useRef<string | null>(null);
  const alive = useRef(true);
  const scenarios =
    book?.scenarios.filter((entry) => entry.scenario.mortgageId === statement.statement.id) ?? [];
  const selected = scenarios.find((entry) => entry.scenario.id === selectedId) ?? scenarios[0];
  const evaluationKey = selected
    ? `${householdId}:${selected.scenario.id}:${selected.revision}`
    : null;
  const evaluation = evaluationState?.key === evaluationKey ? evaluationState?.value : null;
  const evaluating = Boolean(selected && !evaluation && !error);
  useEffect(() => {
    let active = true;
    alive.current = true;
    const load = async () => {
      const [refs, investmentRefs, taxRefs] = await Promise.all([
        client.request(
          { mortgageAssetScenarios: { args: { householdId }, view: mortgageAssetScenariosView } },
          { mode: "network-only" },
        ),
        investmentsClient.request(
          { investments: { args: { householdId }, view: investmentsView } },
          { mode: "network-only" },
        ),
        taxClient.request(
          { taxAssumptions: { args: { householdId }, view: taxAssumptionsView } },
          { mode: "network-only" },
        ),
      ]);
      const [saved, assets, assumptions] = await Promise.all([
        client.readView<
          HouseholdMortgageAssetScenarioRecord,
          ViewSelection<typeof mortgageAssetScenariosView>,
          typeof mortgageAssetScenariosView
        >(mortgageAssetScenariosView, refs.mortgageAssetScenarios),
        investmentsClient.readView<
          HouseholdInvestmentsRecord,
          ViewSelection<typeof investmentsView>,
          typeof investmentsView
        >(investmentsView, investmentRefs.investments),
        taxClient.readView<
          HouseholdTaxAssumptionsRecord,
          ViewSelection<typeof taxAssumptionsView>,
          typeof taxAssumptionsView
        >(taxAssumptionsView, taxRefs.taxAssumptions),
      ]);
      if (active) {
        setBook(saved.data);
        setInvestments(assets.data);
        setTaxes(assumptions.data);
      }
    };
    void load().catch(() => {
      if (active)
        setError(
          "Scenario evidence could not be loaded. Reload to check your connection and sign-in.",
        );
    });
    return () => {
      active = false;
      alive.current = false;
    };
  }, [client, investmentsClient, taxClient, householdId]);
  useEffect(() => {
    let active = true;
    if (!selected) return;
    const load = async () => {
      const refs = await client.request(
        {
          mortgageAssetScenarioProjection: {
            args: { householdId, scenarioId: selected.scenario.id, revision: selected.revision },
            view: mortgageAssetScenarioEvaluationView,
          },
        },
        { mode: "network-only" },
      );
      const result = await client.readView<
        MortgageAssetScenarioEvaluationRecord,
        ViewSelection<typeof mortgageAssetScenarioEvaluationView>,
        typeof mortgageAssetScenarioEvaluationView
      >(mortgageAssetScenarioEvaluationView, refs.mortgageAssetScenarioProjection);
      if (active && evaluationKey)
        setEvaluation({ key: evaluationKey, value: result.data.evaluation });
    };
    void load().catch(() => {
      if (active)
        setError("The scenario could not be evaluated. Reload to check the saved evidence.");
    });
    return () => {
      active = false;
    };
  }, [client, householdId, selected, evaluationKey]);
  const availableLots = (investments?.book.lots ?? []).map(({ lot }) => {
    const metadata = investments?.book.taxLotMetadata.find(
      (entry) => entry.metadata.lotId === lot.id,
    );
    const quote = investments?.book.quotes
      .filter((entry) => entry.quote.assetId === lot.assetId)
      .sort((a, b) => b.quote.observedAt.localeCompare(a.quote.observedAt))[0];
    const date = draft?.startsOn ?? statement.statement.asOfOn;
    const candidates =
      taxes?.assumptions.filter(
        (entry) =>
          entry.assumptions.status === "approved" &&
          entry.assumptions.assetTaxProfile === metadata?.metadata.assetTaxProfile &&
          entry.assumptions.accountIds.includes(metadata?.metadata.accountId ?? "") &&
          entry.assumptions.effectiveFrom <= date &&
          (entry.assumptions.effectiveThrough === null ||
            date <= entry.assumptions.effectiveThrough),
      ) ?? [];
    const tax = candidates.length === 1 ? candidates[0] : null;
    return {
      id: lot.id,
      label: `${lot.assetId} · ${lot.acquiredOn}`,
      quoteId: quote?.id ?? null,
      metadataRevision: metadata?.revision ?? null,
      taxAssumptionId: tax?.assumptions.id ?? null,
      taxAssumptionRevision: tax?.revision ?? null,
    };
  });
  const startNew = () => {
    const startsOn = statement.statement.asOfOn;
    requestId.current = null;
    setError(null);
    setDraft({
      id: crypto.randomUUID(),
      name: "Mortgage freedom",
      mortgageId: statement.statement.id,
      statementRevision: statement.revision,
      termsRevision: terms.revision,
      startsOn,
      endsOn: `${Number(startsOn.slice(0, 4)) + 1}-12-31`,
      extraMonthlyPrincipal: { currency: statement.statement.principal.currency, minor: "0" },
      selectedLots: [],
      contributions: [],
    });
  };
  const save = async () => {
    if (!draft || pending || readOnly) return;
    setError(null);
    setPending(true);
    try {
      requestId.current ??= crypto.randomUUID();
      const input = parseSaveMortgageAssetScenarioRequest({
        householdId,
        requestId: requestId.current,
        expectedRevision: scenarios.find((entry) => entry.scenario.id === draft.id)?.revision ?? 0,
        scenario: draft,
      });
      const result = await client.mutations.mortgageAssetScenarios.save({
        input,
        view: mortgageAssetScenariosView,
      });
      if (result.error) throw result.error;
      if (!result.result) throw new Error("Save was not confirmed.");
      if (!alive.current) return;
      setBook(result.result);
      setSelectedId(draft.id);
      setDraft(null);
      requestId.current = null;
    } catch (reason) {
      if (alive.current)
        setError(reason instanceof Error ? reason.message : "Scenario could not be saved.");
    } finally {
      if (alive.current) setPending(false);
    }
  };
  return (
    <Surface
      as="section"
      padding="md"
      aria-label="Investment coverage scenario"
      {...stylex.props(s.root)}
    >
      <div {...stylex.props(s.header)}>
        <h2 {...stylex.props(s.title)}>{selected?.scenario.name ?? "Investment coverage"}</h2>
        {!readOnly && !draft && book && (
          <Cluster>
            {selected && (
              <Button
                variant="quiet"
                onClick={() => {
                  requestId.current = null;
                  setError(null);
                  setDraft(selected.scenario);
                }}
              >
                Edit scenario
              </Button>
            )}
            <Button variant="secondary" onClick={startNew}>
              New scenario
            </Button>
          </Cluster>
        )}
      </div>
      {error && !draft && (
        <p role="alert" {...stylex.props(s.error)}>
          {error}
        </p>
      )}
      {!book && !error && (
        <p role="status" {...stylex.props(s.note)}>
          Loading scenarios…
        </p>
      )}
      {draft &&
        (draft.statementRevision !== statement.revision ||
          draft.termsRevision !== terms.revision) && (
          <Cluster>
            <p {...stylex.props(s.note)}>This scenario uses earlier loan facts.</p>
            <Button
              variant="secondary"
              onClick={() => {
                requestId.current = null;
                setDraft({
                  ...draft,
                  statementRevision: statement.revision,
                  termsRevision: terms.revision,
                });
              }}
            >
              Use current loan facts
            </Button>
          </Cluster>
        )}
      {draft ? (
        <MortgageAssetScenarioEditor
          value={draft}
          onChange={(next) => {
            requestId.current = null;
            setDraft(next);
          }}
          onSubmit={save}
          onCancel={() => {
            setDraft(null);
            setError(null);
          }}
          pending={pending}
          availableLots={availableLots}
          error={error ?? undefined}
          readOnly={readOnly}
        />
      ) : (
        <>
          {scenarios.length > 1 && (
            <SelectField
              label="Scenario"
              value={selected?.scenario.id ?? ""}
              onChange={(id) => {
                setError(null);
                setSelectedId(id);
              }}
              options={scenarios.map((entry) => ({
                id: entry.scenario.id,
                label: entry.scenario.name,
              }))}
            />
          )}
          {book && !selected && (
            <p {...stylex.props(s.note)}>
              Compare selected investments after tax with your mortgage and planned contributions.
            </p>
          )}
          {evaluating && (
            <p role="status" {...stylex.props(s.note)}>
              Calculating saved scenario…
            </p>
          )}
          {evaluation?.projection && <MortgageAssetConvergence snapshot={evaluation.projection} />}
          {evaluation && (
            <p {...stylex.props(s.note)}>
              {evaluation.status === "unavailable"
                ? (reasonText[evaluation.reasons[0] ?? ""] ??
                  "Review the saved loan inputs before calculating this scenario.")
                : evaluation.coverage?.status === "unavailable"
                  ? (reasonText[evaluation.coverage.reasons[0] ?? ""] ??
                    "Some selected investment evidence needs review.")
                  : evaluation.coverage?.coverage.kind === "blocked"
                    ? "After-tax coverage needs current quotes and reviewed tax details for every selected lot."
                    : "Uses saved prices, tax assumptions and planned contributions. Investment growth is not included."}
            </p>
          )}
        </>
      )}
    </Surface>
  );
}
