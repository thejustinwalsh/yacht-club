import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "../storage/index.ts";
import {
  createTaxAssumptionsService,
  TaxAssumptionsAuthorizationError,
} from "./tax-assumptions-service.ts";
import { createTaxAssumptionsFateApi } from "./tax-assumptions-fate.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "yacht-tax-service-"));
  const store = openStorage({ path: join(dir, "db.sqlite") });
  store.createHousehold({ id: "household", name: "Synthetic" });
  for (const [subject, role] of [
    ["owner", "owner"],
    ["editor", "editor"],
    ["reader", "read-only"],
  ] as const) {
    store.bootstrapMembership({
      householdId: "household",
      issuer,
      subject,
      role,
      actor: owner,
    });
  }
  store
    .forHousehold("household")
    .createAccount({
      id: "brokerage",
      name: "Synthetic account",
      kind: "investment",
      currency: "USD",
      actor: owner,
    });
  const service = createTaxAssumptionsService({
    store,
    verifier: {
      async authenticate(token) {
        if (token === "invalid") throw new Error("Invalid assertion");
        return { issuer, subject: token };
      },
    },
  });
  return {
    store,
    service,
    close() {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
function request(status: "draft" | "approved" = "draft", revision = 0) {
  return {
    householdId: "household",
    requestId: `request-${status}-${revision}`,
    expectedRevision: revision,
    assumptions: {
      id: "synthetic-policy",
      effectiveFrom: "2028-01-01",
      effectiveThrough: "2028-12-31",
      status,
      assetTaxProfile: "taxable-security",
      accountIds: ["brokerage"],
      sourceEvidence: [
        {
          id: "source",
          title: "Synthetic policy evidence",
          url: "https://authority.example.test/policy",
          retrievedOn: "2028-01-01",
          effectiveFrom: "2028-01-01",
          effectiveThrough: "2028-12-31",
        },
      ],
      components: [
        {
          id: "component",
          jurisdiction: "Synthetic jurisdiction",
          treatment: "supported",
          sourceEvidenceId: "source",
          shortTermRateBps: 1000,
          longTermRateBps: 500,
        },
      ],
    },
  };
}

test("editors draft, only owners approve, and readers inspect immutable assumption history", async () => {
  const f = fixture();
  try {
    const draft = await f.service.save({
      accessToken: "editor",
      householdId: "household",
      input: request(),
    });
    assert.equal(draft.revision, 1);
    await assert.rejects(
      f.service.save({
        accessToken: "editor",
        householdId: "household",
        input: request("approved", 1),
      }),
      TaxAssumptionsAuthorizationError,
    );
    assert.equal(
      f.store.listTaxAssumptionRevisions("household", "synthetic-policy")
        .length,
      1,
    );
    const approved = await f.service.save({
      accessToken: "owner",
      householdId: "household",
      input: request("approved", 1),
    });
    assert.equal(approved.revision, 2);
    const history = await f.service.getHistory({
      accessToken: "reader",
      householdId: "household",
      id: "synthetic-policy",
    });
    assert.deepEqual(
      history.map((entry) => entry.assumptions.status),
      ["draft", "approved"],
    );
    const book = await f.service.getBook({
      accessToken: "reader",
      householdId: "household",
    });
    assert.equal(book.role, "read-only");
    assert.equal(book.assumptions[0]?.revision, 2);
    await assert.rejects(
      f.service.save({
        accessToken: "reader",
        householdId: "household",
        input: request("draft", 2),
      }),
      TaxAssumptionsAuthorizationError,
    );
    assert.equal(
      f.store
        .forHousehold("household")
        .listAuditEvents()
        .filter((event) => event.action === "tax-assumptions.saved").length,
      2,
    );
  } finally {
    f.close();
  }
});

test("tax assumptions reject foreign households, unverified callers and injected actors without mutation", async () => {
  const f = fixture();
  try {
    await assert.rejects(
      f.service.getBook({ accessToken: "outsider", householdId: "household" }),
      TaxAssumptionsAuthorizationError,
    );
    await assert.rejects(
      f.service.getHistory({
        accessToken: "owner",
        householdId: "other",
        id: "synthetic-policy",
      }),
      TaxAssumptionsAuthorizationError,
    );
    await assert.rejects(
      f.service.getBook({ accessToken: "invalid", householdId: "household" }),
      /Invalid assertion/,
    );
    await assert.rejects(
      f.service.save({
        accessToken: "owner",
        householdId: "household",
        input: { ...request(), householdId: "other" },
      }),
      TaxAssumptionsAuthorizationError,
    );
    await assert.rejects(
      f.service.save({
        accessToken: "owner",
        householdId: "household",
        input: { ...request(), actor: owner },
      }),
    );
    assert.equal(f.store.listTaxAssumptions("household").length, 0);
  } finally {
    f.close();
  }
});

test("Fate tax boundary translates permission, stale revision and strict validation failures", async () => {
  const f = fixture();
  try {
    const api = createTaxAssumptionsFateApi({
      service: f.service,
      accessTokenFromRequest: (req) => req.headers.get("x-test") ?? "",
    });
    async function call(input: unknown, token = "owner", query = false) {
      const response = await api.handler(
        new Request("https://app.example.test/api/tax-assumptions", {
          method: "POST",
          headers: { "content-type": "application/json", "x-test": token },
          body: JSON.stringify({
            version: 1,
            operations: [
              {
                id: "op",
                kind: query ? "query" : "mutation",
                name: query ? "taxAssumptions" : "taxAssumptions.save",
                select: [],
                ...(query ? { args: input } : { input }),
              },
            ],
          }),
        }),
      );
      const body = (await response.json()) as {
        results: Array<{ ok: boolean; error?: { code: string } }>;
      };
      return body.results[0]!;
    }
    assert.equal(
      (await call(request("approved"), "editor")).error?.code,
      "FORBIDDEN",
    );
    assert.equal((await call(request("approved"))).ok, true);
    assert.equal(
      (await call({ ...request("approved"), requestId: "stale" })).error?.code,
      "BAD_REQUEST",
    );
    assert.equal(
      (await call({ ...request(), actor: owner })).error?.code,
      "VALIDATION_ERROR",
    );
    assert.equal(
      (await call({ householdId: "household" }, "reader", true)).ok,
      true,
    );
    assert.equal(
      (await call({ householdId: "household" }, "outsider", true)).error?.code,
      "FORBIDDEN",
    );
    assert.equal(
      (
        await call(
          { householdId: "household", accountId: "injected" },
          "owner",
          true,
        )
      ).error?.code,
      "VALIDATION_ERROR",
    );
    assert.equal(
      f.store.listTaxAssumptionRevisions("household", "synthetic-policy")
        .length,
      1,
    );
  } finally {
    f.close();
  }
});
