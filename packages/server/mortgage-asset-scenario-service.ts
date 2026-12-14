import { parseSaveMortgageAssetScenarioRequest } from "../domain/src/mortgage-asset-scenario-input.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import {
  householdRoles,
  type HouseholdRole,
  type VerifiedAccessIdentity,
} from "../security/access.ts";

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

import type {
  StoredMortgageAssetScenario,
  SaveMortgageAssetScenarioInput,
  SaveMortgageAssetScenarioResult,
} from "../storage/mortgage-asset-scenarios.ts";
export type {
  StoredMortgageAssetScenario,
  SaveMortgageAssetScenarioInput,
  SaveMortgageAssetScenarioResult,
} from "../storage/mortgage-asset-scenarios.ts";

type MaybePromise<T> = T | Promise<T>;

export type MortgageAssetScenarioServiceStore = Readonly<{
  getMembership(
    input: Readonly<{
      householdId: string;
      issuer: string;
      subject: string;
    }>,
  ): MaybePromise<Readonly<{ householdId: string; role: HouseholdRole }> | null>;
  listMortgageAssetScenarios(
    householdId: string,
  ): MaybePromise<readonly StoredMortgageAssetScenario[]>;
  listMortgageAssetScenarioRevisions(
    householdId: string,
    scenarioId: string,
  ): MaybePromise<readonly StoredMortgageAssetScenario[]>;
  saveMortgageAssetScenario(
    input: SaveMortgageAssetScenarioInput,
  ): MaybePromise<SaveMortgageAssetScenarioResult>;
}>;

export class MortgageAssetScenarioAuthorizationError extends Error {
  override name = "MortgageAssetScenarioAuthorizationError";
}

type RequestContext = Readonly<{ accessToken: string; householdId: string }>;

export function createMortgageAssetScenarioService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    store: MortgageAssetScenarioServiceStore;
  }>,
) {
  async function authorize(
    request: RequestContext,
  ): Promise<Readonly<{ actor: VerifiedAccessIdentity; role: HouseholdRole }>> {
    identifier(request.householdId, "householdId");
    const actor = await options.verifier.authenticate(request.accessToken);
    const membership = await options.store.getMembership({
      householdId: request.householdId,
      issuer: actor.issuer,
      subject: actor.subject,
    });
    if (
      !membership ||
      membership.householdId !== request.householdId ||
      !householdRoles.includes(membership.role)
    ) {
      throw new MortgageAssetScenarioAuthorizationError(
        "The authenticated identity cannot access this household.",
      );
    }
    return { actor, role: membership.role };
  }

  return Object.freeze({
    async getBook(request: RequestContext) {
      const { role } = await authorize(request);
      return {
        householdId: request.householdId,
        role,
        scenarios: await options.store.listMortgageAssetScenarios(request.householdId),
      };
    },
    async getHistory(request: RequestContext & { scenarioId: string }) {
      identifier(request.scenarioId, "scenarioId");
      await authorize(request);
      return options.store.listMortgageAssetScenarioRevisions(
        request.householdId,
        request.scenarioId,
      );
    },
    async save(request: RequestContext & { input: unknown }) {
      const authorized = await authorize(request);
      if (authorized.role !== "owner" && authorized.role !== "editor") {
        throw new MortgageAssetScenarioAuthorizationError(
          "Read-only household access cannot save scenarios.",
        );
      }
      const input = parseSaveMortgageAssetScenarioRequest(request.input);
      if (input.householdId !== request.householdId) {
        throw new MortgageAssetScenarioAuthorizationError(
          "The scenario household must match the authorized household.",
        );
      }
      return options.store.saveMortgageAssetScenario({
        ...input,
        actor: authorized.actor,
      });
    },
  });
}

function identifier(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || !IDENTIFIER.test(value)) {
    throw new TypeError(`${label} must be a bounded identifier.`);
  }
}
