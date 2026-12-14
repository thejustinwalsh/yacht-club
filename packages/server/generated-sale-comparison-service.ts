import type {
  GeneratedSaleComparisonActor,
  GeneratedSaleComparisonDto,
  GeneratedSaleComparisonEvidence,
  GeneratedSaleComparisonInput,
  GeneratedSaleComparisonResult,
} from "../domain/src/generated-sale-comparison.ts";
import { validateGeneratedSaleComparisonInput } from "../domain/src/generated-sale-comparison.ts";
import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";

export class GeneratedSaleComparisonAuthorizationError extends Error {
  override name = "GeneratedSaleComparisonAuthorizationError";
}

export type GeneratedSaleComparisonServiceStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
  record(
    input: Readonly<{
      input: GeneratedSaleComparisonInput;
      actor: GeneratedSaleComparisonActor;
      evidence: GeneratedSaleComparisonEvidence;
      result: GeneratedSaleComparisonResult;
      recordedAt: string;
      calculationVersion: string;
    }>,
  ): Readonly<{ comparison: GeneratedSaleComparisonDto; replayed: boolean }>;
  replay(
    input: GeneratedSaleComparisonInput,
    actor: GeneratedSaleComparisonActor,
  ): GeneratedSaleComparisonDto | null;
  list(householdId: string): readonly GeneratedSaleComparisonDto[];
}>;

export type GeneratedSaleComparisonCalculation = (
  input: GeneratedSaleComparisonInput,
  accessToken: string,
) =>
  | Readonly<{ evidence: GeneratedSaleComparisonEvidence; result: GeneratedSaleComparisonResult }>
  | Promise<
      Readonly<{ evidence: GeneratedSaleComparisonEvidence; result: GeneratedSaleComparisonResult }>
    >;

export function createGeneratedSaleComparisonService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    store: GeneratedSaleComparisonServiceStore;
    clock(): string;
    calculationVersion: string;
    calculate: GeneratedSaleComparisonCalculation;
  }>,
) {
  async function authorize(
    accessToken: string,
    householdId: string,
    write: boolean,
  ): Promise<Readonly<{ actor: VerifiedAccessIdentity; role: HouseholdRole }>> {
    const actor = await options.verifier.authenticate(accessToken);
    const membership = await options.store.getMembership({
      issuer: actor.issuer,
      subject: actor.subject,
      householdId,
    });
    if (!membership || membership.householdId !== householdId)
      throw new GeneratedSaleComparisonAuthorizationError(
        "The authenticated identity cannot access this household.",
      );
    if (write && membership.role === "read-only")
      throw new GeneratedSaleComparisonAuthorizationError(
        "Read-only household access cannot retain comparisons.",
      );
    return { actor, role: membership.role };
  }

  return {
    async evaluate(
      input: Readonly<{ accessToken: string; comparison: GeneratedSaleComparisonInput }>,
    ) {
      validateGeneratedSaleComparisonInput(input.comparison);
      const authorized = await authorize(input.accessToken, input.comparison.householdId, false);
      if (authorized.role !== "read-only") {
        const prior = options.store.replay(input.comparison, authorized.actor);
        if (prior)
          return {
            comparison: prior,
            evidence: prior.evidence,
            result: prior.result,
            replayed: true,
          };
      }
      const calculated = await options.calculate(input.comparison, input.accessToken);
      await authorize(
        input.accessToken,
        input.comparison.householdId,
        authorized.role !== "read-only",
      );
      if (authorized.role === "read-only")
        return { comparison: null, ...calculated, replayed: false };
      const saved = options.store.record({
        input: input.comparison,
        actor: authorized.actor,
        ...calculated,
        recordedAt: options.clock(),
        calculationVersion: options.calculationVersion,
      });
      return { ...saved, evidence: saved.comparison.evidence, result: saved.comparison.result };
    },
    async generate(
      input: Readonly<{ accessToken: string; comparison: GeneratedSaleComparisonInput }>,
    ) {
      validateGeneratedSaleComparisonInput(input.comparison);
      const authorized = await authorize(input.accessToken, input.comparison.householdId, true);
      const replay = options.store.replay(input.comparison, authorized.actor);
      if (replay) return { comparison: replay, replayed: true };
      const calculated = await options.calculate(input.comparison, input.accessToken);
      await authorize(
        input.accessToken,
        input.comparison.householdId,
        authorized.role !== "read-only",
      );
      return options.store.record({
        input: input.comparison,
        actor: authorized.actor,
        ...calculated,
        recordedAt: options.clock(),
        calculationVersion: options.calculationVersion,
      });
    },
    async calculate(
      input: Readonly<{ accessToken: string; comparison: GeneratedSaleComparisonInput }>,
    ) {
      validateGeneratedSaleComparisonInput(input.comparison);
      await authorize(input.accessToken, input.comparison.householdId, false);
      const calculated = await options.calculate(input.comparison, input.accessToken);
      await authorize(input.accessToken, input.comparison.householdId, false);
      return calculated;
    },
    async list(input: Readonly<{ accessToken: string; householdId: string }>) {
      await authorize(input.accessToken, input.householdId, false);
      return options.store.list(input.householdId);
    },
  };
}
