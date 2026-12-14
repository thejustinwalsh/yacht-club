"use client";
import { PendingSignal } from "../../packages/ui/pending-feedback";

import type { HouseholdStrategy } from "../../packages/domain/src/household-strategy";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import {
  householdLedgerAccountsView,
  mortgagesView,
  type HouseholdLedgerAccountsRecord,
  type HouseholdMortgagesRecord,
} from "../../packages/data/src/mortgage-household-client";
import { Surface } from "../../packages/ui/surface";
import { tokens } from "../../packages/ui/tokens.stylex";
import { Button } from "../../packages/ui";
import { SignInAction } from "./sign-in-action";
import { SelectField } from "../../packages/ui/select";
import { MortgagePayoffExplorer } from "./mortgage-payoff";
import { PlanInvestmentCoverage } from "./plan-investment-coverage";
import { useMortgageHouseholdSession } from "./mortgage-household-session";
import type { HouseholdInvestmentCoverageRecord } from "../../packages/data/src/saved-investment-coverage-client";

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space2, minWidth: 0 },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.space3,
  },
  link: {
    display: "inline-flex",
    alignItems: "center",
    minHeight: 44,
    color: tokens.colorText,
    fontSize: ".8125rem",
    textUnderlineOffset: 3,
  },
  title: {
    margin: 0,
    fontFamily: tokens.fontHeading,
    fontSize: "1.25rem",
    letterSpacing: "-0.04em",
  },
  message: { margin: 0, color: tokens.colorTextMuted, lineHeight: 1.5 },
  error: { margin: 0, color: tokens.colorDanger, lineHeight: 1.5 },
  selector: { display: "grid", gap: tokens.space2, maxWidth: "32rem" },
});

type MortgageStatement = HouseholdMortgagesRecord["statements"][number];
type Evidence = { statement: MortgageStatement; termsRevision: number; accountName: string };

function eligibleEvidence(
  book: HouseholdMortgagesRecord,
  accounts: HouseholdLedgerAccountsRecord["accounts"],
): Evidence[] {
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const latestByAccount = new Map<string, MortgageStatement>();
  for (const statement of book.statements) {
    const accountId = statement.statement.accountId;
    const current = latestByAccount.get(accountId);
    if (!current || statement.statement.asOfOn > current.statement.asOfOn)
      latestByAccount.set(accountId, statement);
  }
  const seenAccounts = new Set<string>();
  return book.eligibility
    .flatMap((entry) => {
      if (
        entry.assessment?.status !== "requires-reconciliation" ||
        entry.balanceComparison?.status !== "matches-contractual-schedule"
      )
        return [];
      const original = book.statements.find(
        (candidate) => candidate.statement.id === entry.mortgageId,
      );
      const statement = original ? latestByAccount.get(original.statement.accountId) : undefined;
      const terms = book.terms.find((candidate) => candidate.terms.mortgageId === entry.mortgageId);
      if (
        !statement ||
        statement.statement.id !== entry.mortgageId ||
        !terms ||
        seenAccounts.has(statement.statement.accountId)
      )
        return [];
      seenAccounts.add(statement.statement.accountId);
      return [
        {
          statement,
          termsRevision: terms.revision,
          accountName: accountNames.get(statement.statement.accountId) ?? "Mortgage account",
        },
      ];
    })
    .sort((left, right) =>
      right.statement.statement.asOfOn.localeCompare(left.statement.statement.asOfOn),
    );
}

export function PlanMortgageScenario({
  householdId,
  strategy,
  onStrategyChange,
}: {
  householdId: string;
  strategy?: HouseholdStrategy | null;
  onStrategyChange(snapshot: HouseholdStrategy | null): void;
}) {
  const session = useMortgageHouseholdSession();
  const [book, setBook] = useState<HouseholdMortgagesRecord | null>(null);
  const [accounts, setAccounts] = useState<HouseholdLedgerAccountsRecord["accounts"]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedMortgageId, setSelectedMortgageId] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<HouseholdInvestmentCoverageRecord | null>(null);

  useEffect(() => {
    if (session.loading) return;
    if (!session.client || session.householdId !== householdId) {
      setBook(null);
      setState("error");
      setError("Sign in to view your mortgage.");
      return;
    }
    let active = true;
    setState("loading");
    void (async () => {
      const refs = await session.client!.request(
        {
          mortgages: { args: { householdId }, view: mortgagesView },
          ledger: { args: { householdId }, view: householdLedgerAccountsView },
        },
        { mode: "network-only" },
      );
      const [result, ledger] = await Promise.all([
        session.client!.readView<
          HouseholdMortgagesRecord,
          ViewSelection<typeof mortgagesView>,
          typeof mortgagesView
        >(mortgagesView, refs.mortgages),
        session.client!.readView<
          HouseholdLedgerAccountsRecord,
          ViewSelection<typeof householdLedgerAccountsView>,
          typeof householdLedgerAccountsView
        >(householdLedgerAccountsView, refs.ledger),
      ]);
      if (!active) return;
      setBook(result.data);
      setAccounts(ledger.data.accounts);
      setSelectedMortgageId(null);
      setState("ready");
    })().catch((cause: unknown) => {
      if (!active) return;
      setBook(null);
      setState("error");
      setNeedsSignIn(
        typeof cause === "object" &&
          cause !== null &&
          "code" in cause &&
          cause.code === "UNAUTHORIZED",
      );
      setError(cause instanceof Error ? cause.message : "Your mortgage could not be loaded.");
    });
    return () => {
      active = false;
    };
  }, [householdId, session.client, session.householdId, session.loading]);

  if (state === "loading") return <PendingSignal />;
  if (state === "error")
    return (
      <Surface as="section" aria-label="Mortgage freedom" padding="md">
        <h2 {...stylex.props(styles.title)}>Mortgage freedom</h2>
        <p role="alert" {...stylex.props(styles.error)}>
          {error}
        </p>
        {needsSignIn || !session.client ? (
          <SignInAction />
        ) : (
          <Button onClick={() => location.reload()}>Try again</Button>
        )}
      </Surface>
    );

  const evidence =
    book?.householdId === householdId && book ? eligibleEvidence(book, accounts) : [];
  if (evidence.length === 0)
    return (
      <Surface as="section" aria-label="Mortgage freedom" padding="md">
        <h2 {...stylex.props(styles.title)}>Mortgage freedom</h2>
        <p {...stylex.props(styles.message)}>
          Payoff unavailable. <a href="/mortgages">Open Mortgage</a>
        </p>
      </Surface>
    );
  const selected =
    evidence.find(({ statement }) => statement.statement.id === selectedMortgageId) ?? evidence[0];
  return (
    <Surface as="section" aria-label="Mortgage freedom" padding="md">
      <div {...stylex.props(styles.root)}>
        <div {...stylex.props(styles.header)}>
          <h2 {...stylex.props(styles.title)}>Mortgage freedom</h2>
          <Link href="/mortgages" {...stylex.props(styles.link)} aria-label="Mortgage details">
            Details →
          </Link>
        </div>
        {evidence.length > 1 ? (
          <div {...stylex.props(styles.selector)}>
            <SelectField
              label="Mortgage"
              value={selected.statement.statement.id}
              options={evidence.map(({ statement, accountName }) => ({
                id: statement.statement.id,
                label: accountName,
              }))}
              onChange={setSelectedMortgageId}
            />
          </div>
        ) : null}
        <MortgagePayoffExplorer
          planMode
          savedStrategyRevision={strategy?.revision ?? 0}
          coverageEvidence={coverage}
          statementOn={selected.statement.statement.asOfOn}
          openingPrincipal={selected.statement.statement.principal}
          coverageControls={
            <PlanInvestmentCoverage
              key={selected.statement.statement.id}
              householdId={householdId}
              strategyRevision={strategy?.revision ?? 0}
              mortgageId={selected.statement.statement.id}
              compact
              onSnapshot={onStrategyChange}
              onEvidence={setCoverage}
            />
          }
          key={`${selected.statement.statement.id}:${selected.statement.revision}:${selected.termsRevision}`}
          request={{
            householdId,
            mortgageId: selected.statement.statement.id,
            statementRevision: selected.statement.revision,
            termsRevision: selected.termsRevision,
            currency: selected.statement.statement.principal.currency,
          }}
        />
      </div>
    </Surface>
  );
}
