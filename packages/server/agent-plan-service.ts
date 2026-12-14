import type { SavedMonthEndReviewBook } from "./saved-month-end-review.ts";
import type { SavedInvestmentCoverageBook } from "./saved-investment-coverage-service.ts";
import {
  answerHouseholdFact,
  householdFactIntents,
  type HouseholdFactIntent,
} from "../agent/household-facts.ts";
import { createAccessAuthorizer, type SecurityLookups } from "../security/access.ts";
import type { CurrentPaycheckAllocation, HouseholdPlanSnapshot } from "../storage/index.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type { AuthenticatedAgent } from "../security/agent-credential.ts";
import type { HouseholdCreditCardBook } from "./credit-card-service.ts";
import type { HouseholdInvestmentBook } from "./investment-service.ts";

export class AgentAuthorizationError extends Error {
  override name = "AgentAuthorizationError";
}

export type AgentPlanRequest = Readonly<{
  accessToken: string;
  householdId: string;
  agentId: string;
  grantId: string;
  intent: HouseholdFactIntent;
}>;

function identifier(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) {
    throw new TypeError("Invalid agent request identifier.");
  }
  return value;
}

function currentDateOn(plan: HouseholdPlanSnapshot, now: Date): string {
  const zone =
    plan.sourceDraft.householdTimeZone.status === "known"
      ? plan.sourceDraft.householdTimeZone.value
      : "UTC";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/** Grants narrow a verified identity; knowing a grant ID never authenticates a caller. */
export function createAgentPlanService(
  options: Readonly<{
    verifier?: AccessIdentityVerifier;
    agentAuthenticator?: Readonly<{ authenticate(token: string): Promise<AuthenticatedAgent> }>;
    lookups: SecurityLookups;
    getHouseholdPlan(
      householdId: string,
    ): HouseholdPlanSnapshot | null | Promise<HouseholdPlanSnapshot | null>;
    getCurrentPaycheckAllocation: (
      householdId: string,
      setupRevision: number,
      asOfOn: string,
    ) => CurrentPaycheckAllocation | null | Promise<CurrentPaycheckAllocation | null>;
    getHouseholdStrategy?: (
      householdId: string,
    ) => HouseholdStrategy | null | Promise<HouseholdStrategy | null>;
    /** Internal read-model callback used only after this service authorizes the caller. */
    getHouseholdCreditCardBook?: (
      householdId: string,
      role: "owner" | "editor" | "read-only",
    ) => HouseholdCreditCardBook | null | Promise<HouseholdCreditCardBook | null>;
    getHouseholdInvestmentCoverage?: (
      householdId: string,
      role: "owner" | "editor" | "read-only",
    ) => SavedInvestmentCoverageBook | Promise<SavedInvestmentCoverageBook>;
    /** Internal read-model callback used only after grant authorization. */
    getHouseholdInvestments?: (
      householdId: string,
      role: "owner" | "editor" | "read-only",
    ) => HouseholdInvestmentBook | null | Promise<HouseholdInvestmentBook | null>;
    getMonthEndReview?: (
      householdId: string,
    ) => SavedMonthEndReviewBook | Promise<SavedMonthEndReviewBook>;
    now?: () => Date;
  }>,
) {
  const authorizer = createAccessAuthorizer(options);
  if (Boolean(options.verifier) === Boolean(options.agentAuthenticator)) {
    throw new TypeError("Configure exactly one agent authentication method.");
  }
  return Object.freeze({
    async answer(request: AgentPlanRequest) {
      // Copy before the first await: a caller cannot change scope while verification runs.
      const householdId = identifier(request.householdId);
      const agent = Object.freeze({
        agentId: identifier(request.agentId),
        grantId: identifier(request.grantId),
      });
      const intent = request.intent;
      const token = request.accessToken;
      if (!householdFactIntents.includes(intent)) throw new TypeError("Invalid plan question.");
      const authenticate = async () => {
        if (options.agentAuthenticator) {
          const principal = await options.agentAuthenticator.authenticate(token);
          if (
            principal.householdId !== householdId ||
            principal.agentId !== agent.agentId ||
            principal.grantId !== agent.grantId
          ) {
            throw new AgentAuthorizationError("Agent access denied.");
          }
          return principal.identity;
        }
        return options.verifier!.authenticate(token);
      };
      const identity = Object.freeze({ ...(await authenticate()) });
      const authorization = Object.freeze({
        identity,
        householdId,
        agent,
        capability: "read" as const,
      });
      const before = await authorizer.authorize(authorization);
      if (!before.allowed) throw new AgentAuthorizationError("Agent access denied.");
      const plan = await options.getHouseholdPlan(householdId);
      if (plan !== null && plan.householdId !== householdId) {
        throw new AgentAuthorizationError("Agent access denied.");
      }
      const currentAllocation =
        plan === null || options.getCurrentPaycheckAllocation === undefined
          ? null
          : await options.getCurrentPaycheckAllocation(
              householdId,
              plan.setupRevision,
              currentDateOn(plan, options.now?.() ?? new Date()),
            );
      const strategy =
        intent === "summary" ||
        intent === "budget" ||
        intent === "debt" ||
        intent === "investment-coverage"
          ? await options.getHouseholdStrategy?.(householdId)
          : null;
      if (strategy !== null && strategy !== undefined && strategy.householdId !== householdId) {
        throw new AgentAuthorizationError("Agent access denied.");
      }
      const creditCards =
        intent === "debt"
          ? await options.getHouseholdCreditCardBook?.(householdId, before.membership.role)
          : null;
      if (
        creditCards !== null &&
        creditCards !== undefined &&
        creditCards.householdId !== householdId
      ) {
        throw new AgentAuthorizationError("Agent access denied.");
      }
      const coverage =
        intent === "investment-coverage"
          ? await options.getHouseholdInvestmentCoverage?.(householdId, before.membership.role)
          : null;
      if (coverage && coverage.householdId !== householdId)
        throw new AgentAuthorizationError("Agent access denied.");
      const investments =
        intent === "investment-signals"
          ? await options.getHouseholdInvestments?.(householdId, before.membership.role)
          : null;
      if (investments && investments.householdId !== householdId)
        throw new AgentAuthorizationError("Agent access denied.");
      const monthEnd =
        intent === "month-end" ? await options.getMonthEndReview?.(householdId) : null;
      if (
        monthEnd &&
        (monthEnd.householdId !== householdId ||
          (monthEnd.record && monthEnd.record.householdId !== householdId))
      )
        throw new AgentAuthorizationError("Agent access denied.");
      const answer = answerHouseholdFact(
        { householdId, role: before.membership.role, plan, currentAllocation },
        intent,
        strategy ?? null,
        creditCards ?? null,
        coverage ?? null,
        monthEnd ?? null,
        investments ?? null,
      );
      // Re-verify expiry and re-read permissions after asynchronous data access.
      const currentIdentity = await authenticate();
      if (
        currentIdentity.issuer !== identity.issuer ||
        currentIdentity.subject !== identity.subject
      ) {
        throw new AgentAuthorizationError("Agent access denied.");
      }
      const after = await authorizer.authorize(authorization);
      if (!after.allowed) throw new AgentAuthorizationError("Agent access denied.");
      return answer;
    },
  });
}
