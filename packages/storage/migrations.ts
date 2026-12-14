import { ROBINHOOD_REPORTS_MIGRATION_SQL } from "./robinhood-reports.ts";
import {
  ROBINHOOD_ACTIVATION_MIGRATION_SQL,
  ROBINHOOD_RECONCILIATION_MIGRATION_SQL,
} from "./robinhood-activation.ts";
import { INVESTMENT_REVIEW_SIGNALS_MIGRATION_SQL } from "./investment-review-signals.ts";
import { INVESTMENT_MARKET_SYMBOLS_MIGRATION_SQL } from "./investment-market-symbols.ts";
import {
  INVESTMENT_MARKET_MAPPINGS_MIGRATION_SQL,
  INVESTMENT_MARKET_COLLECTION_STATUS_MIGRATION_SQL,
} from "./investment-market-mappings.ts";
import {
  MONTH_END_REVIEW_MIGRATION_SQL,
  MONTH_END_REVIEW_INTENT_MIGRATION_SQL,
} from "./month-end-reviews.ts";
import { HOUSEHOLD_STRATEGY_MIGRATION_SQL } from "./household-strategy.ts";
import { DURABLE_DISPATCH_SQL } from "./durable-dispatch.ts";
import { PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL } from "./provider-account-mappings.ts";
import { PROVIDER_LEDGER_IMPORT_MIGRATION_SQL } from "./provider-ledger-import.ts";
import { PROVIDER_SYNC_MIGRATION_SQL } from "./provider-sync.ts";
import { PROVIDER_OBSERVATIONS_MIGRATION_SQL } from "./provider-observations.ts";
import { PROVIDER_SYNC_PROGRESS_SQL } from "./provider-sync-commit.ts";
import { PROVIDER_CONNECTIONS_MIGRATION_SQL } from "./provider-connections.ts";
import { PUSH_SUBSCRIPTIONS_MIGRATION_SQL } from "./push-subscriptions.ts";
import { PUSH_DELIVERY_MIGRATION_SQL } from "./push-delivery.ts";
import { GOAL_POLICY_MIGRATION_SQL } from "./goal-policies.ts";
import { PREPARED_RESERVE_REVIEWS_MIGRATION_SQL } from "./prepared-reserve-reviews.ts";
import { PREPARED_INVESTMENT_RULE_REVIEWS_MIGRATION_SQL } from "./prepared-investment-rule-reviews.ts";
import { GENERATED_SALE_COMPARISON_MIGRATION_SQL } from "./generated-sale-comparisons.ts";
import { AGENT_GRANTS_MIGRATION_SQL } from "./agent-grants.ts";
import { AGENT_CREDENTIALS_MIGRATION_SQL } from "./agent-credentials.ts";
import { MORTGAGE_ASSET_SCENARIOS_MIGRATION_SQL } from "./mortgage-asset-scenarios.ts";
import { PREPARED_BUDGET_REVIEWS_MIGRATION_SQL } from "./prepared-budget-reviews.ts";
import { ADVISORY_ORDER_PLANS_MIGRATION_SQL } from "./advisory-order-plans.ts";
import { PATCH_PLANNING_MIGRATION_SQL } from "./patch-planning.ts";
import type { DatabaseSync } from "node:sqlite";
import { HOUSEHOLD_INVITATIONS_MIGRATION_SQL } from "./household-invitations.ts";
import { CHARGE_CATEGORY_SCHEMA_SQL } from "./charge-categories.ts";
import { CHARGE_CATEGORY_JOBS_SCHEMA_SQL } from "./charge-category-jobs.ts";

export interface Migration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
  /** SQLite's documented table-rebuild procedure requires this outside the transaction. */
  readonly rebuildWithForeignKeysDisabled?: boolean;
}

/**
 * The storage schema deliberately keeps financial values as TEXT. SQLite INTEGER
 * values cap at 64 bits while the domain representation must round-trip any
 * canonical decimal minor-unit value.
 */
export const migrations: readonly Migration[] = [
  {
    version: 1,
    name: "initial-household-ledger",
    sql: `
      CREATE TABLE households (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        currency TEXT NOT NULL,
        external_id TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (id, household_id),
        UNIQUE (household_id, external_id)
      );

      CREATE TABLE import_batches (
        id TEXT PRIMARY KEY,
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        source TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (id, household_id),
        UNIQUE (household_id, idempotency_key)
      );

      CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        account_id TEXT NOT NULL,
        import_batch_id TEXT,
        external_id TEXT NOT NULL,
        posted_at TEXT NOT NULL,
        description TEXT NOT NULL,
        amount_minor TEXT NOT NULL,
        currency TEXT NOT NULL,
        kind TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (account_id, household_id)
          REFERENCES accounts(id, household_id) ON DELETE RESTRICT,
        FOREIGN KEY (import_batch_id, household_id)
          REFERENCES import_batches(id, household_id) ON DELETE RESTRICT,
        UNIQUE (account_id, external_id)
      );

      CREATE TABLE reviews (
        id TEXT PRIMARY KEY,
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        period_start TEXT,
        period_end TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE audit_events (
        id TEXT PRIMARY KEY,
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX transactions_by_household_posted_at
        ON transactions(household_id, posted_at DESC);
      CREATE INDEX reviews_by_household_created_at
        ON reviews(household_id, created_at DESC);
      CREATE INDEX audit_events_by_household_created_at
        ON audit_events(household_id, created_at DESC);
    `,
  },
  {
    version: 2,
    name: "setup-drafts-and-household-memberships",
    sql: `
      ALTER TABLE audit_events ADD COLUMN actor_issuer TEXT;
      ALTER TABLE audit_events ADD COLUMN actor_subject TEXT;

      CREATE TABLE household_memberships (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        issuer TEXT NOT NULL,
        subject TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'read-only')),
        created_at TEXT NOT NULL,
        created_by_issuer TEXT NOT NULL,
        created_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, issuer, subject)
      );

      CREATE INDEX household_memberships_by_identity
        ON household_memberships(issuer, subject);

      CREATE TABLE setup_drafts (
        household_id TEXT PRIMARY KEY REFERENCES households(id) ON DELETE RESTRICT,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        draft_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by_issuer TEXT NOT NULL,
        updated_by_subject TEXT NOT NULL
      );

      CREATE TABLE setup_save_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
        draft_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id)
      );
    `,
  },
  {
    version: 3,
    name: "household-plan-snapshots",
    sql: `
      CREATE TABLE household_plan_snapshots (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        setup_revision INTEGER NOT NULL CHECK (setup_revision >= 1),
        snapshot_json TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        completed_by_issuer TEXT NOT NULL,
        completed_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, setup_revision)
      );

      CREATE INDEX household_plan_snapshots_by_household_revision
        ON household_plan_snapshots(household_id, setup_revision DESC);
    `,
  },
  {
    version: 4,
    name: "ledger-source-observations",
    sql: `
      CREATE TABLE ledger_source_observations (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        source_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        posted_at TEXT NOT NULL,
        amount_minor TEXT NOT NULL,
        currency TEXT NOT NULL,
        posting_status TEXT NOT NULL CHECK (posting_status IN ('pending', 'posted')),
        classification TEXT NOT NULL CHECK (classification IN ('purchase', 'income', 'paycheck', 'opening-balance', 'transfer', 'card-repayment')),
        supersedes_source_id TEXT,
        observed_at TEXT NOT NULL,
        observed_by_issuer TEXT NOT NULL,
        observed_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, source_id),
        FOREIGN KEY (account_id, household_id)
          REFERENCES accounts(id, household_id) ON DELETE RESTRICT
      );

      CREATE INDEX ledger_source_observations_by_household_posted
        ON ledger_source_observations(household_id, posted_at DESC, source_id);

      CREATE TABLE ledger_reconciliation_pairs (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('transfer', 'card-repayment')),
        debit_source_id TEXT NOT NULL,
        credit_source_id TEXT NOT NULL,
        decided_at TEXT NOT NULL,
        decided_by_issuer TEXT NOT NULL,
        decided_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, id),
        UNIQUE (household_id, debit_source_id),
        UNIQUE (household_id, credit_source_id),
        FOREIGN KEY (household_id, debit_source_id)
          REFERENCES ledger_source_observations(household_id, source_id) ON DELETE RESTRICT,
        FOREIGN KEY (household_id, credit_source_id)
          REFERENCES ledger_source_observations(household_id, source_id) ON DELETE RESTRICT
      );

      CREATE TABLE ledger_import_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id)
      );
    `,
  },
  {
    version: 5,
    name: "paycheck-review-inbox",
    sql: `
      -- This inbox records a confirmed immutable source fact. It intentionally
      -- carries neither an inferred income-source mapping nor a savings value.
      CREATE TABLE paycheck_review_inbox (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        source_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'reviewed')),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        review_id TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, source_id),
        UNIQUE (household_id, review_id),
        FOREIGN KEY (household_id, source_id)
          REFERENCES ledger_source_observations(household_id, source_id) ON DELETE RESTRICT
      );

      CREATE INDEX paycheck_review_inbox_by_pending
        ON paycheck_review_inbox(household_id, status, created_at, source_id);

      -- Databases that already hold imported sources receive the same durable
      -- inbox entry that a new import would have produced. The primary key
      -- makes this safe if an operator restores and re-runs migration checks.
      INSERT OR IGNORE INTO paycheck_review_inbox
        (household_id, source_id, status, revision, review_id, created_at)
      SELECT household_id, source_id, 'pending', 1, NULL, observed_at
      FROM ledger_source_observations
      WHERE posting_status = 'posted' AND classification = 'paycheck';
    `,
  },
  {
    version: 6,
    name: "paycheck-review-snapshots",
    sql: `
      CREATE TABLE paycheck_reviews (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        plan_setup_revision INTEGER NOT NULL CHECK (plan_setup_revision >= 1),
        revision INTEGER NOT NULL CHECK (revision >= 0),
        status TEXT NOT NULL CHECK (status IN ('blocked', 'ready', 'estimated', 'shortfall', 'completed')),
        review_json TEXT NOT NULL,
        configured_at TEXT NOT NULL,
        configured_by_issuer TEXT NOT NULL,
        configured_by_subject TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by_issuer TEXT NOT NULL,
        updated_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, id),
        UNIQUE (household_id, source_id),
        FOREIGN KEY (household_id, source_id)
          REFERENCES paycheck_review_inbox(household_id, source_id) ON DELETE RESTRICT,
        FOREIGN KEY (household_id, plan_setup_revision)
          REFERENCES household_plan_snapshots(household_id, setup_revision) ON DELETE RESTRICT
      );

      CREATE INDEX paycheck_reviews_by_open_status
        ON paycheck_reviews(household_id, status, updated_at DESC, id);

      CREATE TABLE paycheck_review_proposals (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        id TEXT NOT NULL,
        source_review_id TEXT NOT NULL,
        review_revision INTEGER NOT NULL CHECK (review_revision >= 1),
        proposal_json TEXT NOT NULL,
        proposed_at TEXT NOT NULL,
        proposed_by_issuer TEXT NOT NULL,
        proposed_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, id),
        UNIQUE (household_id, source_review_id),
        FOREIGN KEY (household_id, source_review_id)
          REFERENCES paycheck_reviews(household_id, id) ON DELETE RESTRICT
      );

      CREATE TABLE paycheck_review_config_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        review_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, review_id)
          REFERENCES paycheck_reviews(household_id, id) ON DELETE RESTRICT
      );

      CREATE TABLE paycheck_review_completion_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        review_id TEXT NOT NULL,
        proposal_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, review_id)
          REFERENCES paycheck_reviews(household_id, id) ON DELETE RESTRICT,
        FOREIGN KEY (household_id, proposal_id)
          REFERENCES paycheck_review_proposals(household_id, id) ON DELETE RESTRICT
      );
    `,
  },
  {
    version: 7,
    name: "investment-book-facts-and-rules",
    sql: `
      CREATE TABLE investment_lots (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        acquired_on TEXT NOT NULL,
        cost_basis_currency TEXT NOT NULL,
        lot_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by_issuer TEXT NOT NULL,
        created_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, id)
      );
      CREATE INDEX investment_lots_by_asset
        ON investment_lots(household_id, asset_id, acquired_on, id);

      CREATE TABLE investment_quotes (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        currency TEXT NOT NULL,
        source TEXT NOT NULL,
        delayed INTEGER NOT NULL CHECK (delayed IN (0, 1)),
        quote_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by_issuer TEXT NOT NULL,
        created_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, id)
      );
      CREATE INDEX investment_quotes_by_asset_observed
        ON investment_quotes(household_id, asset_id, observed_at DESC, id);

      CREATE TABLE investment_rules (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        id TEXT NOT NULL,
        lot_id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        rule_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by_issuer TEXT NOT NULL,
        created_by_subject TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by_issuer TEXT NOT NULL,
        updated_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, id),
        FOREIGN KEY (household_id, lot_id)
          REFERENCES investment_lots(household_id, id) ON DELETE RESTRICT
      );
      CREATE INDEX investment_rules_by_lot
        ON investment_rules(household_id, lot_id, updated_at DESC, id);

      CREATE TABLE investment_lot_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        lot_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, lot_id)
          REFERENCES investment_lots(household_id, id) ON DELETE RESTRICT
      );
      CREATE TABLE investment_quote_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        quote_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, quote_id)
          REFERENCES investment_quotes(household_id, id) ON DELETE RESTRICT
      );
      CREATE TABLE investment_rule_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        rule_id TEXT NOT NULL,
        result_revision INTEGER NOT NULL CHECK (result_revision >= 1),
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, rule_id)
          REFERENCES investment_rules(household_id, id) ON DELETE RESTRICT
      );
    `,
  },
  {
    version: 8,
    name: "investment-decision-evidence",
    sql: `
      -- A decision preserves the exact reviewed rule and quote evidence. It is
      -- deliberation material only: no order, holding, cash, or transfer state
      -- can be changed through this table.
      CREATE TABLE investment_decisions (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        id TEXT NOT NULL,
        rule_id TEXT NOT NULL,
        rule_revision INTEGER NOT NULL CHECK (rule_revision >= 1),
        quote_id TEXT,
        recorded_at TEXT NOT NULL,
        decision_json TEXT NOT NULL,
        recorded_by_issuer TEXT NOT NULL,
        recorded_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, id),
        FOREIGN KEY (household_id, rule_id)
          REFERENCES investment_rules(household_id, id) ON DELETE RESTRICT,
        FOREIGN KEY (household_id, quote_id)
          REFERENCES investment_quotes(household_id, id) ON DELETE RESTRICT
      );
      CREATE INDEX investment_decisions_by_rule_recorded
        ON investment_decisions(household_id, rule_id, recorded_at DESC, id);

      -- Receipts bind retry identity to both the public request payload and the
      -- authenticated actor. The persisted decision is returned unchanged on a
      -- valid replay even after rule or quote facts later change.
      CREATE TABLE investment_decision_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        decision_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, decision_id)
          REFERENCES investment_decisions(household_id, id) ON DELETE RESTRICT
      );
    `,
  },
  {
    version: 9,
    name: "tax-lot-metadata-overlay-history",
    sql: `
      -- Metadata is an account-linked, versioned overlay. It never rewrites the
      -- immutable investment lot or silently changes its original basis fact.
      CREATE TABLE tax_lot_metadata_revisions (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        lot_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        account_id TEXT NOT NULL,
        asset_tax_profile TEXT NOT NULL,
        adjusted_basis_currency TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by_issuer TEXT NOT NULL,
        created_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, lot_id, revision),
        FOREIGN KEY (household_id, lot_id)
          REFERENCES investment_lots(household_id, id) ON DELETE RESTRICT,
        FOREIGN KEY (account_id, household_id)
          REFERENCES accounts(id, household_id) ON DELETE RESTRICT
      );
      CREATE INDEX tax_lot_metadata_current
        ON tax_lot_metadata_revisions(household_id, lot_id, revision DESC);

      CREATE TABLE tax_lot_metadata_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        lot_id TEXT NOT NULL,
        result_revision INTEGER NOT NULL CHECK (result_revision >= 1),
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, lot_id, result_revision)
          REFERENCES tax_lot_metadata_revisions(household_id, lot_id, revision) ON DELETE RESTRICT
      );
    `,
  },
  {
    version: 10,
    name: "mortgage-statement-snapshots",
    sql: `
      -- A mortgage statement is immutable evidence for a named mortgage. A
      -- correction appends a revision; it never changes a completed plan or
      -- creates a budget reservation.
      CREATE TABLE mortgage_statement_revisions (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        mortgage_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        account_id TEXT NOT NULL,
        obligation_id TEXT NOT NULL,
        plan_setup_revision INTEGER NOT NULL CHECK (plan_setup_revision >= 1),
        currency TEXT NOT NULL,
        statement_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by_issuer TEXT NOT NULL,
        created_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, mortgage_id, revision),
        FOREIGN KEY (account_id, household_id)
          REFERENCES accounts(id, household_id) ON DELETE RESTRICT,
        FOREIGN KEY (household_id, plan_setup_revision)
          REFERENCES household_plan_snapshots(household_id, setup_revision) ON DELETE RESTRICT
      );
      CREATE INDEX mortgage_statement_current
        ON mortgage_statement_revisions(household_id, mortgage_id, revision DESC);
      CREATE INDEX mortgage_statement_current_links
        ON mortgage_statement_revisions(household_id, account_id, obligation_id, revision DESC);

      -- Receipts bind a retry to the authenticated actor and original public
      -- payload. They are checked before current-plan revision validation so a
      -- completed request remains replayable after later plan changes.
      CREATE TABLE mortgage_statement_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        mortgage_id TEXT NOT NULL,
        result_revision INTEGER NOT NULL CHECK (result_revision >= 1),
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, mortgage_id, result_revision)
          REFERENCES mortgage_statement_revisions(household_id, mortgage_id, revision) ON DELETE RESTRICT
      );
    `,
  },
  {
    version: 11,
    name: "mortgage-terms-snapshots",
    sql: `
      CREATE TABLE mortgage_terms_revisions (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        mortgage_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        statement_revision INTEGER NOT NULL CHECK (statement_revision >= 1),
        account_id TEXT NOT NULL,
        currency TEXT NOT NULL,
        terms_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by_issuer TEXT NOT NULL,
        created_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, mortgage_id, revision),
        FOREIGN KEY (household_id, mortgage_id, statement_revision)
          REFERENCES mortgage_statement_revisions(household_id, mortgage_id, revision) ON DELETE RESTRICT,
        FOREIGN KEY (account_id, household_id)
          REFERENCES accounts(id, household_id) ON DELETE RESTRICT
      );
      CREATE INDEX mortgage_terms_current
        ON mortgage_terms_revisions(household_id, mortgage_id, revision DESC);
      CREATE TABLE mortgage_terms_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        mortgage_id TEXT NOT NULL,
        result_revision INTEGER NOT NULL CHECK (result_revision >= 1),
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, mortgage_id, result_revision)
          REFERENCES mortgage_terms_revisions(household_id, mortgage_id, revision) ON DELETE RESTRICT
      );
    `,
  },
  {
    version: 12,
    name: "tax-assumption-revision-history",
    sql: `
      CREATE TABLE tax_assumption_revisions (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        assumption_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        effective_from TEXT NOT NULL,
        effective_through TEXT,
        status TEXT NOT NULL CHECK (status IN ('draft', 'approved')),
        asset_tax_profile TEXT NOT NULL,
        assumptions_json TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        recorded_by_issuer TEXT NOT NULL,
        recorded_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, assumption_id, revision)
      );
      CREATE INDEX tax_assumption_current
        ON tax_assumption_revisions(household_id, assumption_id, revision DESC);
      CREATE INDEX tax_assumption_approved_profile
        ON tax_assumption_revisions(household_id, status, asset_tax_profile, effective_from, effective_through);

      CREATE TABLE tax_assumption_accounts (
        household_id TEXT NOT NULL,
        assumption_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        account_id TEXT NOT NULL,
        PRIMARY KEY (household_id, assumption_id, revision, account_id),
        FOREIGN KEY (household_id, assumption_id, revision)
          REFERENCES tax_assumption_revisions(household_id, assumption_id, revision) ON DELETE RESTRICT,
        FOREIGN KEY (account_id, household_id)
          REFERENCES accounts(id, household_id) ON DELETE RESTRICT
      );
      CREATE INDEX tax_assumption_accounts_by_account
        ON tax_assumption_accounts(household_id, account_id);

      CREATE TABLE tax_assumption_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        assumption_id TEXT NOT NULL,
        result_revision INTEGER NOT NULL CHECK (result_revision >= 1),
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, assumption_id, result_revision)
          REFERENCES tax_assumption_revisions(household_id, assumption_id, revision) ON DELETE RESTRICT
      );
    `,
  },
  {
    version: 13,
    name: "provider-connections",
    sql: PROVIDER_CONNECTIONS_MIGRATION_SQL,
  },
  {
    version: 14,
    name: "provider-sync-observations",
    sql:
      PROVIDER_SYNC_MIGRATION_SQL +
      PROVIDER_OBSERVATIONS_MIGRATION_SQL +
      PROVIDER_SYNC_PROGRESS_SQL,
  },
  { version: 15, name: "durable-dispatch", sql: DURABLE_DISPATCH_SQL },
  {
    version: 16,
    name: "provider-account-mappings",
    sql: PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL,
  },
  {
    version: 17,
    name: "ledger-refund-classification",
    rebuildWithForeignKeysDisabled: true,
    sql: `
      CREATE TABLE ledger_source_observations_new (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        source_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        posted_at TEXT NOT NULL,
        amount_minor TEXT NOT NULL,
        currency TEXT NOT NULL,
        posting_status TEXT NOT NULL CHECK (posting_status IN ('pending', 'posted')),
        classification TEXT NOT NULL CHECK (classification IN ('purchase', 'refund', 'income', 'paycheck', 'opening-balance', 'transfer', 'card-repayment')),
        supersedes_source_id TEXT,
        observed_at TEXT NOT NULL,
        observed_by_issuer TEXT NOT NULL,
        observed_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, source_id),
        FOREIGN KEY (account_id, household_id)
          REFERENCES accounts(id, household_id) ON DELETE RESTRICT
      );
      INSERT INTO ledger_source_observations_new SELECT * FROM ledger_source_observations;
      DROP TABLE ledger_source_observations;
      ALTER TABLE ledger_source_observations_new RENAME TO ledger_source_observations;
      CREATE INDEX ledger_source_observations_by_household_posted
        ON ledger_source_observations(household_id, posted_at DESC, source_id);
    `,
  },
  {
    version: 18,
    name: "reviewed-provider-ledger-import",
    sql: PROVIDER_LEDGER_IMPORT_MIGRATION_SQL,
  },
  {
    version: 19,
    name: "push-subscriptions",
    sql: PUSH_SUBSCRIPTIONS_MIGRATION_SQL,
  },
  {
    version: 20,
    name: "push-notification-delivery",
    sql: PUSH_DELIVERY_MIGRATION_SQL,
  },
  {
    version: 21,
    name: "goal-policy-snapshots",
    sql: GOAL_POLICY_MIGRATION_SQL,
  },
  {
    version: 22,
    name: "generated-sale-comparisons",
    sql: GENERATED_SALE_COMPARISON_MIGRATION_SQL,
  },
  { version: 23, name: "agent-grants", sql: AGENT_GRANTS_MIGRATION_SQL },
  {
    version: 24,
    name: "agent-credentials",
    sql: AGENT_CREDENTIALS_MIGRATION_SQL,
  },
  {
    version: 25,
    name: "agent-audit-provenance",
    sql: `
      ALTER TABLE audit_events ADD COLUMN actor_agent_id TEXT;
      ALTER TABLE audit_events ADD COLUMN actor_grant_id TEXT;
      ALTER TABLE audit_events ADD COLUMN actor_credential_id TEXT;
    `,
  },
  {
    version: 26,
    name: "paycheck-attributions",
    sql: `
      CREATE TABLE paycheck_attributions (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        review_id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        splits_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by_issuer TEXT NOT NULL,
        updated_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, review_id, source_id),
        FOREIGN KEY (household_id, review_id)
          REFERENCES paycheck_reviews(household_id, id) ON DELETE RESTRICT,
        FOREIGN KEY (household_id, source_id)
          REFERENCES ledger_source_observations(household_id, source_id) ON DELETE RESTRICT
      );
      CREATE INDEX paycheck_attributions_by_review
        ON paycheck_attributions(household_id, review_id, source_id);
      CREATE TABLE paycheck_attribution_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id)
      );
    `,
  },
  {
    version: 27,
    name: "household-change-versions",
    sql: `
      CREATE TABLE household_change_versions (
        household_id TEXT PRIMARY KEY REFERENCES households(id) ON DELETE RESTRICT,
        version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version >= 0)
      );
      INSERT INTO household_change_versions (household_id, version)
        SELECT id, 0 FROM households;
      CREATE TRIGGER audit_events_increment_household_change_version
      AFTER INSERT ON audit_events
      BEGIN
        INSERT INTO household_change_versions (household_id, version)
          VALUES (NEW.household_id, 1)
          ON CONFLICT(household_id) DO UPDATE SET version = household_change_versions.version + 1;
      END;
    `,
  },
  {
    version: 28,
    name: "mortgage-asset-scenario-revisions",
    sql: MORTGAGE_ASSET_SCENARIOS_MIGRATION_SQL,
  },
  { version: 29, name: "household-strategy", sql: HOUSEHOLD_STRATEGY_MIGRATION_SQL },
  {
    version: 30,
    name: "paycheck-strategy-proposals",
    sql: `
      CREATE TABLE paycheck_review_strategy_proposals (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        id TEXT NOT NULL,
        source_review_id TEXT NOT NULL,
        review_revision INTEGER NOT NULL CHECK (review_revision >= 1),
        strategy_revision INTEGER NOT NULL CHECK (strategy_revision >= 1),
        proposal_json TEXT NOT NULL,
        proposed_at TEXT NOT NULL,
        proposed_by_issuer TEXT NOT NULL,
        proposed_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, id),
        FOREIGN KEY (household_id, source_review_id)
          REFERENCES paycheck_reviews(household_id, id) ON DELETE RESTRICT
      );
      CREATE TABLE paycheck_review_strategy_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        review_id TEXT NOT NULL,
        proposal_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, review_id)
          REFERENCES paycheck_reviews(household_id, id) ON DELETE RESTRICT,
        FOREIGN KEY (household_id, proposal_id)
          REFERENCES paycheck_review_strategy_proposals(household_id, id) ON DELETE RESTRICT
      );
    `,
  },
  {
    version: 31,
    name: "credit-card-statement-revisions",
    sql: `
      CREATE TABLE credit_card_statement_revisions (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        account_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        statement_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by_issuer TEXT NOT NULL,
        created_by_subject TEXT NOT NULL,
        PRIMARY KEY (household_id, account_id, revision),
        FOREIGN KEY (account_id, household_id) REFERENCES accounts(id, household_id) ON DELETE RESTRICT
      );
      CREATE INDEX credit_card_statement_current ON credit_card_statement_revisions(household_id, account_id, revision DESC);
      CREATE TABLE credit_card_statement_requests (
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        request_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_issuer TEXT NOT NULL,
        actor_subject TEXT NOT NULL,
        account_id TEXT NOT NULL,
        result_revision INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (household_id, request_id),
        FOREIGN KEY (household_id, account_id, result_revision) REFERENCES credit_card_statement_revisions(household_id, account_id, revision) ON DELETE RESTRICT
      );
    `,
  },
  { version: 32, name: "month-end-review-snapshots", sql: MONTH_END_REVIEW_MIGRATION_SQL },
  { version: 33, name: "month-end-service-intent", sql: MONTH_END_REVIEW_INTENT_MIGRATION_SQL },
  {
    version: 34,
    name: "investment-market-mappings",
    sql: INVESTMENT_MARKET_MAPPINGS_MIGRATION_SQL,
  },
  { version: 35, name: "investment-review-signals", sql: INVESTMENT_REVIEW_SIGNALS_MIGRATION_SQL },
  {
    version: 36,
    name: "investment-market-symbols",
    sql: INVESTMENT_MARKET_SYMBOLS_MIGRATION_SQL,
    rebuildWithForeignKeysDisabled: true,
  },
  { version: 37, name: "robinhood-pending-source-reports", sql: ROBINHOOD_REPORTS_MIGRATION_SQL },
  { version: 38, name: "robinhood-reviewed-holdings", sql: ROBINHOOD_ACTIVATION_MIGRATION_SQL },
  {
    version: 39,
    name: "robinhood-report-event-reconciliation",
    sql: ROBINHOOD_RECONCILIATION_MIGRATION_SQL,
  },
  {
    version: 40,
    name: "investment-market-collection-status",
    sql: INVESTMENT_MARKET_COLLECTION_STATUS_MIGRATION_SQL,
  },
  {
    version: 41,
    name: "prepared-budget-reviews",
    sql: PREPARED_BUDGET_REVIEWS_MIGRATION_SQL,
  },
  { version: 42, name: "prepared-reserve-reviews", sql: PREPARED_RESERVE_REVIEWS_MIGRATION_SQL },
  {
    version: 43,
    name: "prepared-investment-rule-reviews",
    sql: PREPARED_INVESTMENT_RULE_REVIEWS_MIGRATION_SQL,
  },
  { version: 44, name: "advisory-investment-order-plans", sql: ADVISORY_ORDER_PLANS_MIGRATION_SQL },
  {
    version: 45,
    name: "patch-planning-proposals-and-session-grants",
    sql: PATCH_PLANNING_MIGRATION_SQL,
  },
  {
    version: 46,
    name: "household-sharing-and-charge-categories",
    sql:
      HOUSEHOLD_INVITATIONS_MIGRATION_SQL +
      CHARGE_CATEGORY_SCHEMA_SQL +
      CHARGE_CATEGORY_JOBS_SCHEMA_SQL +
      `
CREATE TABLE charge_category_automation (
 household_id TEXT PRIMARY KEY REFERENCES households(id), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 authorized_issuer TEXT NOT NULL, authorized_subject TEXT NOT NULL, updated_at TEXT NOT NULL
);`,
  },
];

/** Applies each schema change once, atomically, in version order. */
export function runMigrations(database: DatabaseSync): readonly number[] {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = database
    .prepare("SELECT version FROM schema_migrations ORDER BY version")
    .all();
  const applied = new Set(
    appliedRows.map((row) => {
      const version = row.version;
      if (typeof version !== "number") {
        throw new Error("Invalid schema migration version.");
      }
      return version;
    }),
  );

  for (const migration of migrations) {
    if (applied.has(migration.version)) {
      continue;
    }

    if (database.isTransaction) throw new Error("Migrations require their own transaction.");
    const foreignKeys = database.prepare("PRAGMA foreign_keys").get()?.foreign_keys === 1;
    if (migration.rebuildWithForeignKeysDisabled) database.exec("PRAGMA foreign_keys=OFF");
    try {
      database.exec("BEGIN IMMEDIATE");
      database.exec(migration.sql);
      if (
        migration.rebuildWithForeignKeysDisabled &&
        database.prepare("PRAGMA foreign_key_check").all().length
      ) {
        throw new Error("Migration failed foreign-key validation.");
      }
      database
        .prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
        .run(migration.version, migration.name, new Date().toISOString());
      database.exec("COMMIT");
    } catch (error) {
      if (database.isTransaction) {
        database.exec("ROLLBACK");
      }
      throw error;
    } finally {
      if (migration.rebuildWithForeignKeysDisabled)
        database.exec(`PRAGMA foreign_keys=${foreignKeys ? "ON" : "OFF"}`);
    }
  }

  return migrationVersions(database);
}

export function migrationVersions(database: DatabaseSync): readonly number[] {
  return database
    .prepare("SELECT version FROM schema_migrations ORDER BY version")
    .all()
    .map((row) => {
      if (typeof row.version !== "number") {
        throw new Error("Invalid schema migration version.");
      }
      return row.version;
    });
}
