import { parseSaveTaxAssumptionsRequest } from "../domain/src/tax-assumptions.ts";
import { householdRoles } from "../security/access.ts";
import type { StorageDatabase } from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";

type Store = Pick<
  StorageDatabase,
  | "getMembership"
  | "listTaxAssumptions"
  | "listTaxAssumptionRevisions"
  | "saveTaxAssumptions"
>;
type RequestContext = Readonly<{ accessToken: string; householdId: string }>;

export class TaxAssumptionsAuthorizationError extends Error {
  override name = "TaxAssumptionsAuthorizationError";
}

/** Household declarations only: approval records review, not tax-law correctness. */
export function createTaxAssumptionsService(options: {
  verifier: AccessIdentityVerifier;
  store: Store;
}) {
  async function authorize(request: RequestContext) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request.householdId))
      throw new TypeError("Invalid household identifier.");
    const identity = await options.verifier.authenticate(request.accessToken);
    const membership = options.store.getMembership({
      ...identity,
      householdId: request.householdId,
    });
    if (
      !membership ||
      membership.householdId !== request.householdId ||
      !householdRoles.includes(membership.role)
    ) {
      throw new TaxAssumptionsAuthorizationError(
        "Household access is required.",
      );
    }
    return { identity, role: membership.role };
  }

  return Object.freeze({
    async getBook(request: RequestContext) {
      const { role } = await authorize(request);
      return {
        householdId: request.householdId,
        role,
        assumptions: options.store.listTaxAssumptions(request.householdId),
      };
    },
    async getHistory(request: RequestContext & { id: string }) {
      await authorize(request);
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request.id))
        throw new TypeError("Invalid assumption identifier.");
      return options.store.listTaxAssumptionRevisions(
        request.householdId,
        request.id,
      );
    },
    async save(request: RequestContext & { input: unknown }) {
      const { identity, role } = await authorize(request);
      const input = parseSaveTaxAssumptionsRequest(request.input);
      if (
        input.householdId !== request.householdId ||
        role === "read-only" ||
        (input.assumptions.status === "approved" && role !== "owner")
      ) {
        throw new TaxAssumptionsAuthorizationError(
          "An owner must approve tax assumptions; readers cannot edit them.",
        );
      }
      return options.store.saveTaxAssumptions({ ...input, actor: identity });
    },
  });
}
