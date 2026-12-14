import assert from "node:assert/strict";
import test from "node:test";

import { AccessTokenVerificationError, type AccessIdentityVerifier } from "./access.ts";
import {
  createMortgageAssetScenarioService,
  type MortgageAssetScenarioServiceStore,
  type SaveMortgageAssetScenarioInput,
  type StoredMortgageAssetScenario,
} from "./mortgage-asset-scenario-service.ts";
import { createMortgageAssetScenarioFateApi } from "./mortgage-asset-scenario-fate.ts";

const actor = (subject: string) => ({ issuer: "https://issuer.test", subject });
const verifier: AccessIdentityVerifier = {
  async authenticate(token) {
    if (token === "owner-token") return actor("owner");
    if (token === "editor-token") return actor("editor");
    if (token === "reader-token") return actor("reader");
    if (token === "outsider") return actor("outsider");
    throw new AccessTokenVerificationError("invalid token");
  },
};

function scenario(id = "scenario-1") {
  return {
    id,
    name: "Mortgage freedom",
    mortgageId: "mortgage-1",
    statementRevision: 1,
    termsRevision: 1,
    extraMonthlyPrincipal: { currency: "USD", minor: "10000" },
    startsOn: "2030-01-01",
    endsOn: "2030-12-31",
    selectedLots: [],
    contributions: [],
  } as const;
}

function request(householdId = "home", id = "scenario-1") {
  return {
    householdId,
    requestId: `request-${id}`,
    expectedRevision: 0,
    scenario: scenario(id),
  };
}

function fixture() {
  const records: StoredMortgageAssetScenario[] = [];
  const store: MortgageAssetScenarioServiceStore = {
    getMembership: async ({ householdId, subject }) => {
      if (householdId !== "home") return null;
      if (!["owner", "editor", "reader"].includes(subject)) return null;
      const role = subject === "owner" ? "owner" : subject === "editor" ? "editor" : "read-only";
      return { householdId, role };
    },
    listMortgageAssetScenarios: (householdId) =>
      records.filter((record) => record.householdId === householdId),
    listMortgageAssetScenarioRevisions: (householdId, scenarioId) =>
      records.filter(
        (record) => record.householdId === householdId && record.scenario.id === scenarioId,
      ),
    saveMortgageAssetScenario: async (input: SaveMortgageAssetScenarioInput) => {
      const record: StoredMortgageAssetScenario = {
        householdId: input.householdId,
        scenario: input.scenario,
        revision: input.expectedRevision + 1,
        createdAt: "2030-01-01T00:00:00.000Z",
        actor: input.actor,
      };
      records.push(record);
      return { record, replayed: false };
    },
  };
  return { service: createMortgageAssetScenarioService({ verifier, store }), records };
}

test("authorizes reads by verified identity and household membership", async () => {
  const { service, records } = fixture();
  records.push({
    householdId: "other",
    scenario: scenario(),
    revision: 1,
    createdAt: "2030-01-01T00:00:00.000Z",
    actor: actor("owner"),
  });
  const book = await service.getBook({ accessToken: "reader-token", householdId: "home" });
  assert.equal(book.role, "read-only");
  assert.deepEqual(book.scenarios, []);
  await assert.rejects(
    service.getBook({ accessToken: "owner-token", householdId: "other" }),
    /cannot access this household/,
  );
  await assert.rejects(
    service.getBook({ accessToken: "invalid", householdId: "home" }),
    /invalid token/,
  );
});

test("allows owner/editor saves and derives actor from verified identity", async () => {
  const { service, records } = fixture();
  const owner = await service.save({
    accessToken: "owner-token",
    householdId: "home",
    input: request(),
  });
  assert.equal(owner.record.actor.subject, "owner");
  const editor = await service.save({
    accessToken: "editor-token",
    householdId: "home",
    input: request("home", "scenario-2"),
  });
  assert.equal(editor.record.actor.subject, "editor");
  assert.equal(records.length, 2);
});

test("rejects readonly, malformed, and cross-household saves before storage", async () => {
  const { service, records } = fixture();
  await assert.rejects(
    service.save({ accessToken: "reader-token", householdId: "home", input: request() }),
    /Read-only/,
  );
  await assert.rejects(
    service.save({ accessToken: "owner-token", householdId: "home", input: { nope: true } }),
    /mortgage asset scenario request/,
  );
  await assert.rejects(
    service.save({
      accessToken: "owner-token",
      householdId: "home",
      input: request("other"),
    }),
    /must match the authorized household/,
  );
  assert.equal(records.length, 0);
});

test("validates identifiers before protected reads", async () => {
  const { service } = fixture();
  await assert.rejects(
    service.getBook({ accessToken: "owner-token", householdId: "bad id" }),
    /bounded identifier/,
  );
  await assert.rejects(
    service.getHistory({ accessToken: "owner-token", householdId: "home", scenarioId: "bad id" }),
    /bounded identifier/,
  );
});

test("Fate boundary enforces permissions and strict query arguments", async () => {
  const { service } = fixture();
  const api = createMortgageAssetScenarioFateApi({
    service,
    accessTokenFromRequest: (request) => request.headers.get("x-test") ?? "",
  });
  async function call(operation: Readonly<Record<string, unknown>>, token = "owner-token") {
    const response = await api.handler(
      new Request("https://app.example.test/api/mortgage-asset-scenarios", {
        method: "POST",
        headers: { "content-type": "application/json", "x-test": token },
        body: JSON.stringify({ version: 1, operations: [operation] }),
      }),
    );
    const body = (await response.json()) as {
      results: Array<{ ok: boolean; error?: { code: string } }>;
    };
    return body.results[0]!;
  }
  assert.equal(
    (
      await call(
        {
          id: "query",
          kind: "query",
          name: "mortgageAssetScenarios",
          select: [],
          args: { householdId: "home" },
        },
        "invalid",
      )
    ).error?.code,
    "UNAUTHORIZED",
  );
  assert.equal(
    (
      await call(
        {
          id: "query",
          kind: "query",
          name: "mortgageAssetScenarios",
          select: [],
          args: { householdId: "home" },
        },
        "outsider",
      )
    ).error?.code,
    "FORBIDDEN",
  );
  assert.equal(
    (
      await call({
        id: "query",
        kind: "query",
        name: "mortgageAssetScenarios",
        select: [],
        args: { householdId: "home", extra: true },
      })
    ).error?.code,
    "VALIDATION_ERROR",
  );
  assert.equal(
    (
      await call(
        {
          id: "save",
          kind: "mutation",
          name: "mortgageAssetScenarios.save",
          select: [],
          input: request(),
        },
        "reader-token",
      )
    ).error?.code,
    "FORBIDDEN",
  );
});
