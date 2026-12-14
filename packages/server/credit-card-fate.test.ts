import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStorage } from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import { createCreditCardFateApi } from "./credit-card-fate.ts";
import { createCreditCardService } from "./credit-card-service.ts";
import { createCreditCardClient, creditCardsView } from "../data/src/credit-card-client.ts";
import type { ViewSelection } from "@nkzw/fate";

const issuer = "https://access.example.test";
const actor = { issuer, subject: "owner" };

test("credit card Fate handler reads the selected household book, saves, and enforces its input boundary", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-credit-card-fate-"));
  const storage = openStorage({ path: join(directory, "facts.sqlite") });
  try {
    storage.createHousehold({ id: "home", name: "Synthetic" });
    storage.bootstrapMembership({ householdId: "home", ...actor, role: "owner", actor });
    storage.bootstrapMembership({
      householdId: "home",
      issuer,
      subject: "reader",
      role: "read-only",
      actor,
    });
    storage
      .forHousehold("home")
      .createAccount({ id: "card", name: "Everyday card", kind: "credit", currency: "USD", actor });
    const service = createCreditCardService({
      store: storage,
      verifier: {
        async authenticate(token) {
          if (token === "owner" || token === "reader") return { issuer, subject: token };
          throw new AccessTokenVerificationError("Invalid assertion.");
        },
      },
    });
    const { handler } = createCreditCardFateApi({
      service,
      accessTokenFromRequest: (request) => request.headers.get("x-access") ?? "",
    });
    async function call(name: string, input: unknown, token = "owner", query = false) {
      const response = await handler(
        new Request("https://yacht.test/api/credit-cards", {
          method: "POST",
          headers: { "content-type": "application/json", "x-access": token },
          body: JSON.stringify({
            version: 1,
            operations: [
              {
                id: "op",
                kind: query ? "query" : "mutation",
                name,
                select: [],
                ...(query ? { args: input } : { input }),
              },
            ],
          }),
        }),
      );
      return (
        (await response.json()) as {
          results: Array<{ ok: boolean; error?: { code: string }; data?: any }>;
        }
      ).results[0]!;
    }
    const query = await call("creditCards", { householdId: "home" }, "owner", true);
    assert.equal(query.ok, true);
    assert.equal(query.data.__typename, "HouseholdCreditCards");
    assert.equal(query.data.cards[0].account.id, "card");
    const input = {
      householdId: "home",
      expectedRevision: 0,
      requestId: "statement-1",
      statement: {
        accountId: "card",
        asOfOn: "2028-03-01",
        balance: { currency: "USD", minor: "100000" },
        annualAprPercent: "19.99",
        minimumPayment: { currency: "USD", minor: "2500" },
        nextPaymentOn: "2028-03-15",
        source: "synthetic statement",
      },
    };
    const saved = await call("creditCard.save", input);
    assert.equal(saved.ok, true);
    assert.equal(saved.data.cards[0].statement.revision, 1);
    assert.equal(saved.data.saved.createdBy.subject, "owner");
    assert.equal((await call("creditCard.save", input, "reader")).error?.code, "FORBIDDEN");
    assert.equal(
      (await call("creditCard.save", { ...input, actor })).error?.code,
      "VALIDATION_ERROR",
    );
    assert.equal(
      (await call("creditCards", { householdId: "home" }, "unverified", true)).error?.code,
      "UNAUTHORIZED",
    );

    let accessToken = "owner";
    const client = createCreditCardClient({
      url: "https://yacht.test/api/credit-cards",
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const headers = new Headers(request.headers);
        headers.set("x-access", accessToken);
        return handler(new Request(request, { headers }));
      },
    });
    const refs = await client.request(
      { creditCards: { args: { householdId: "home" }, view: creditCardsView } },
      { mode: "network-only" },
    );
    const snapshot = await client.readView<
      import("../data/src/credit-card-client.ts").HouseholdCreditCardsRecord,
      ViewSelection<typeof creditCardsView>,
      typeof creditCardsView
    >(creditCardsView, refs.creditCards);
    assert.equal(snapshot.data.householdId, "home");
    assert.equal(snapshot.data.cards[0]?.statement?.revision, 1);
    accessToken = "reader";
    await assert.rejects(
      () =>
        client.mutations.creditCard.save({
          input: { ...input, expectedRevision: 1, requestId: "reader-save" },
          view: creditCardsView,
        }),
      /cannot access these household card records/i,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
