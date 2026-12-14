import { parseImportLedgerRequestInput } from "../domain/src/ledger-validation.ts";
import type { LedgerImportResult, StorageDatabase, AuditActor } from "../storage/index.ts";
import { authorizeAgentWrite } from "../security/agent-write-authorization.ts";

type StoragePort = Pick<
  StorageDatabase,
  "transaction" | "agentCredentials" | "agentGrants" | "getMembership" | "importLedger"
>;

export type AgentLedgerImportRequest = Readonly<{
  accessToken: string;
  input: unknown;
}>;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Ledger import input is invalid.");
  }
  return value as Record<string, unknown>;
}

function exactInput(value: unknown): Readonly<{
  requestId: unknown;
  transactions: unknown;
  pairs: unknown;
}> {
  const input = record(value);
  const keys = Object.keys(input);
  if (
    keys.length !== 3 ||
    keys.some((key) => key !== "requestId" && key !== "transactions" && key !== "pairs")
  ) {
    throw new TypeError("Ledger import input contains unsupported fields.");
  }
  return Object.freeze({
    requestId: input.requestId,
    transactions: input.transactions,
    pairs: input.pairs,
  });
}

function freezeSnapshot<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    if (Array.isArray(value)) {
      for (const item of value) freezeSnapshot(item);
    } else {
      for (const item of Object.values(value as Record<string, unknown>)) freezeSnapshot(item);
    }
    Object.freeze(value);
  }
  return value;
}

function auditActor(authorization: ReturnType<typeof authorizeAgentWrite>): AuditActor {
  return {
    ...authorization.identity,
    agentId: authorization.agentId,
    grantId: authorization.grantId,
    credentialId: authorization.credentialId,
  };
}

/** Imports an already normalized ledger snapshot for an explicitly scoped agent. */
export function createAgentLedgerImportService(
  options: Readonly<{
    storage: StoragePort;
    householdId: string;
    now?: () => Date;
  }>,
) {
  const now = options.now ?? (() => new Date());

  return Object.freeze({
    import(request: AgentLedgerImportRequest): LedgerImportResult {
      const input = exactInput(request.input);
      // The household is trusted configuration, while all other fields are parsed as untrusted.
      const parsed = freezeSnapshot(
        parseImportLedgerRequestInput({
          householdId: options.householdId,
          requestId: input.requestId,
          transactions: input.transactions,
          pairs: input.pairs,
        }),
      );
      if (parsed.transactions.length === 0 && parsed.pairs.length === 0) {
        throw new TypeError("Ledger import must contain transactions or pairs.");
      }
      for (const transaction of parsed.transactions) {
        if (transaction.amount.minor.length > 80) {
          throw new TypeError("Ledger import amounts are too large.");
        }
      }
      return options.storage.transaction(() => {
        const authorization = authorizeAgentWrite({
          token: request.accessToken,
          householdId: options.householdId,
          capability: "import:write",
          now: now(),
          lookups: {
            getByDigest: (digest) => options.storage.agentCredentials().getByDigest(digest),
            getGrant: (id) => options.storage.agentGrants().get(id),
            getMembership: (value) => options.storage.getMembership(value),
          },
        });
        return options.storage.importLedger({
          householdId: parsed.householdId,
          requestId: parsed.requestId,
          transactions: parsed.transactions,
          pairs: parsed.pairs,
          actor: auditActor(authorization),
        });
      });
    },
  });
}
