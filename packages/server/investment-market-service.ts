import type { StorageDatabase } from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import { householdRoles } from "../security/access.ts";
import { supportedInvestmentMarketSources } from "./investment-market-source.ts";

export class InvestmentMarketAuthorizationError extends Error {}

export function createInvestmentMarketService(options: {
  verifier: AccessIdentityVerifier;
  storage: StorageDatabase;
  now?: () => number;
}) {
  async function authorize(accessToken: string, householdId: string, write: boolean) {
    const actor = await options.verifier.authenticate(accessToken);
    const membership = options.storage.getMembership({ ...actor, householdId });
    if (
      !membership ||
      membership.householdId !== householdId ||
      !householdRoles.includes(membership.role) ||
      (write && membership.role !== "owner")
    )
      throw new InvestmentMarketAuthorizationError(
        "Household owner access is required to change market sources.",
      );
    return { actor, role: membership.role };
  }
  return {
    async read(request: { accessToken: string; householdId: string; assetId?: string }) {
      const { accessToken, householdId, assetId } = request;
      const { role } = await authorize(accessToken, householdId, false);
      const result = {
        role,
        sources: supportedInvestmentMarketSources,
        mappings: options.storage.investmentMarketMappings().list(householdId),
      };
      if (assetId === undefined) return result;
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(assetId))
        throw new TypeError("Invalid asset id.");
      const asOf = new Date(options.now?.() ?? Date.now()).toISOString();
      const stored = options.storage.investmentMarketMappings().history(householdId, assetId, asOf);
      const collectionStatus = options.storage
        .investmentMarketMappings()
        .collectionStatus(householdId, assetId);
      if (!stored) return { ...result, history: null, collectionStatus };
      const source = supportedInvestmentMarketSources.find(({ id }) => id === stored.sourceId);
      if (!source) throw new Error("Stored market source policy is unavailable.");
      return {
        ...result,
        history: { ...stored, maxAgeSeconds: source.maxAgeSeconds },
        collectionStatus,
      };
    },
    async save(request: { accessToken: string; householdId: string; input: unknown }) {
      // Project primitives before authentication; never retain mutable caller input over await.
      const { accessToken, householdId } = request;
      const raw = request.input;
      if (!raw || typeof raw !== "object" || Array.isArray(raw))
        throw new TypeError("Invalid market mapping.");
      const rawSymbol = "symbol" in raw ? raw.symbol : undefined;
      const keys = [
        "assetId",
        "sourceId",
        "symbol",
        "currency",
        "enabled",
        "expectedRevision",
        "requestId",
      ];
      if (
        Object.keys(raw).some((key) => !keys.includes(key)) ||
        !("assetId" in raw) ||
        typeof raw.assetId !== "string" ||
        !("sourceId" in raw) ||
        typeof raw.sourceId !== "string" ||
        (rawSymbol !== undefined && typeof rawSymbol !== "string") ||
        !("currency" in raw) ||
        typeof raw.currency !== "string" ||
        !("enabled" in raw) ||
        typeof raw.enabled !== "boolean" ||
        !("expectedRevision" in raw) ||
        typeof raw.expectedRevision !== "number" ||
        !("requestId" in raw) ||
        typeof raw.requestId !== "string"
      )
        throw new TypeError("Invalid market mapping.");
      const input = {
        householdId,
        assetId: raw.assetId,
        sourceId: raw.sourceId,
        ...(typeof rawSymbol === "string" ? { symbol: rawSymbol } : {}),
        currency: raw.currency,
        enabled: raw.enabled,
        expectedRevision: raw.expectedRevision,
        requestId: raw.requestId,
      };
      const { actor } = await authorize(accessToken, householdId, true);
      return options.storage.investmentMarketMappings().save({ ...input, actor });
    },
  };
}
