import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStorage } from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import { createInvestmentFateApi } from "./investment-fate.ts";
import { createInvestmentService } from "./investment-service.ts";
import { createRobinhoodReportService } from "./robinhood-report-service.ts";

const activity =
  "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n1/2/2028,1/2/2028,1/3/2028,AAPL,Example buy,buy,1,10,-10\n";
const owner = { issuer: "https://access.example.test", subject: "owner" };

test("Robinhood report service and Fate preserve private source behind household permissions", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-robinhood-report-service-"));
  const storage = openStorage({ path: join(directory, "facts.sqlite") });
  try {
    storage.createHousehold({ id: "home", name: "Synthetic" });
    storage.createHousehold({ id: "other-home", name: "Other synthetic" });
    for (const [subject, role] of [
      ["owner", "owner"],
      ["reader", "read-only"],
    ] as const)
      storage.bootstrapMembership({
        householdId: "home",
        issuer: owner.issuer,
        subject,
        role,
        actor: owner,
      });
    storage.forHousehold("home").createAccount({
      id: "brokerage-usd",
      name: "Synthetic brokerage",
      kind: "investment",
      currency: "USD",
      actor: owner,
    });
    storage.forHousehold("home").createAccount({
      id: "brokerage-eur",
      name: "Synthetic euro brokerage",
      kind: "investment",
      currency: "EUR",
      actor: owner,
    });
    storage.forHousehold("other-home").createAccount({
      id: "other-brokerage",
      name: "Other brokerage",
      kind: "investment",
      currency: "USD",
      actor: owner,
    });

    const verifier = {
      async authenticate(token: string) {
        if (!["owner", "reader", "outsider"].includes(token))
          throw new AccessTokenVerificationError("Invalid");
        return { ...owner, subject: token };
      },
    };
    const investmentService = createInvestmentService({
      store: storage,
      verifier,
      clock: () => new Date().toISOString(),
    });
    const reportService = createRobinhoodReportService({
      verifier,
      memberships: storage,
      reports: storage.robinhoodReports(),
      activations: storage.robinhoodActivations(),
      clock: () => new Date().toISOString(),
    });
    const { handler } = createInvestmentFateApi({
      service: investmentService,
      reports: reportService,
      accessTokenFromRequest: (request) => request.headers.get("x-test") ?? "",
    });

    async function call(name: string, input: unknown, token = "owner", query = false) {
      const response = await handler(
        new Request("https://yacht.test/api/investments", {
          method: "POST",
          headers: { "content-type": "application/json", "x-test": token },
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
      const body = (await response.json()) as {
        results: Array<{ ok: boolean; error?: { code: string; message?: string }; data?: any }>;
      };
      return { response, result: body.results[0]! };
    }

    const saveInput = {
      householdId: "home",
      accountId: "brokerage-usd",
      requestId: "report-save",
      fileName: "activity.csv",
      csvText: activity,
    };
    const saved = await call("investment.saveRobinhoodReport", saveInput);
    assert.equal(saved.result.ok, true);
    assert.equal(saved.result.data.report.csvText, activity);
    const replay = await call("investment.saveRobinhoodReport", saveInput);
    assert.equal(replay.result.ok, true);
    assert.equal(replay.result.data.report.id, saved.result.data.report.id);

    const listed = await call("robinhoodReports", { householdId: "home" }, "owner", true);
    assert.equal(listed.result.ok, true);
    const meta = listed.result.data.reports[0];
    assert.equal(meta.id, saved.result.data.report.id);
    assert.equal(Object.hasOwn(meta, "csvText"), false);
    const detail = await call(
      "robinhoodReport",
      { householdId: "home", reportId: meta.id },
      "owner",
      true,
    );
    assert.equal(detail.result.ok, true);
    assert.equal(detail.result.data.report.csvText, activity);

    assert.equal(
      (await call("robinhoodReports", { householdId: "other-home" }, "owner", true)).result.error
        ?.code,
      "FORBIDDEN",
    );
    assert.equal(
      (await call("robinhoodReports", { householdId: "home" }, "reader", true)).result.ok,
      true,
    );
    assert.equal(
      (
        await call(
          "investment.saveRobinhoodReport",
          { ...saveInput, requestId: "reader-save" },
          "reader",
        )
      ).result.error?.code,
      "FORBIDDEN",
    );
    assert.equal(
      (await call("investment.saveRobinhoodReport", { ...saveInput, householdId: "other-home" }))
        .result.error?.code,
      "FORBIDDEN",
    );

    for (const [name, args] of [
      ["robinhoodReports", {}, true],
      ["robinhoodReport", { householdId: "home" }, true],
    ] as const) {
      const failed = await call(name, args, "owner", true);
      assert.equal(failed.result.ok, false);
      assert.equal(failed.result.error?.code, "VALIDATION_ERROR");
    }

    const privateMarker = "PRIVATE-RAW-CSV-MARKER";
    const invalidAccount = await call("investment.saveRobinhoodReport", {
      ...saveInput,
      requestId: "bad-account",
      accountId: "brokerage-eur",
      csvText: activity.replace("Example buy", privateMarker),
    });
    assert.equal(invalidAccount.result.error?.code, "VALIDATION_ERROR");
    const ineligible = await call("investment.saveRobinhoodReport", {
      ...saveInput,
      requestId: "ineligible",
      csvText: `${privateMarker}\n`,
    });
    assert.equal(ineligible.result.error?.code, "VALIDATION_ERROR");
    assert.doesNotMatch(JSON.stringify(invalidAccount.result), new RegExp(privateMarker));
    assert.doesNotMatch(JSON.stringify(ineligible.result), new RegExp(privateMarker));
    assert.doesNotMatch(JSON.stringify(ineligible.result), new RegExp(privateMarker));

    const conflict = await call("investment.saveRobinhoodReport", {
      ...saveInput,
      csvText: activity.replace("Example buy", "Different buy"),
    });
    assert.equal(conflict.result.error?.code, "BAD_REQUEST");
    assert.equal(conflict.response.status, 200);
    const activationInput = {
      householdId: "home",
      reportId: meta.id,
      requestId: "activate-source",
      assetMappings: [{ instrument: "AAPL", assetId: "AAPL" }],
      ignoredRows: [],
      sales: [],
      confirmAcquisitionBasis: true,
    };
    const readerActivation = await call(
      "investment.activateRobinhoodReport",
      activationInput,
      "reader",
    );
    assert.equal(readerActivation.result.error?.code, "FORBIDDEN");
    assert.equal(storage.getInvestmentBook("home").lots.length, 0);
    const activated = await call("investment.activateRobinhoodReport", activationInput);
    assert.equal(activated.result.ok, true);
    assert.equal(activated.result.data.activation.activeLotCount, 1);
    assert.deepEqual(storage.getInvestmentBook("home").lots[0]?.lot.quantity, {
      atoms: "1",
      scale: 0,
    });
    assert.equal(storage.listTaxLotMetadata("home")[0]?.metadata.accountId, "brokerage-usd");
    const reopened = await call(
      "robinhoodReport",
      { householdId: "home", reportId: meta.id },
      "owner",
      true,
    );
    assert.equal(reopened.result.data.activation.reportId, meta.id);
    assert.equal(reopened.result.data.report.csvText, activity);
    assert.equal(
      (
        await call("investment.activateRobinhoodReport", {
          ...activationInput,
          requestId: "activate-replay",
        })
      ).result.ok,
      true,
    );
    assert.equal(
      (
        await call("investment.activateRobinhoodReport", {
          ...activationInput,
          assetMappings: [{ instrument: "AAPL", assetId: "OTHER" }],
        })
      ).result.error?.code,
      "BAD_REQUEST",
    );
    assert.equal(
      (
        await call("investment.activateRobinhoodReport", {
          ...activationInput,
          confirmAcquisitionBasis: false,
        })
      ).result.error?.code,
      "VALIDATION_ERROR",
    );
    const updatedActivity =
      activity +
      "1/4/2028,1/4/2028,1/5/2028,AAPL,New purchase,Buy,2,20,-40\n" +
      "1/6/2028,1/6/2028,1/7/2028,AAPL,Later sale,Sell,0.5,30,15\n";
    const nextSaved = await call("investment.saveRobinhoodReport", {
      ...saveInput,
      requestId: "report-update",
      fileName: "updated.csv",
      csvText: updatedActivity,
    });
    assert.equal(nextSaved.result.ok, true);
    const nextDetail = await call(
      "robinhoodReport",
      { householdId: "home", reportId: nextSaved.result.data.report.id },
      "owner",
      true,
    );
    assert.equal(nextDetail.result.data.context.events.length, 1);
    assert.equal(nextDetail.result.data.context.events[0].reportId, meta.id);
    const nextReview = {
      ...activationInput,
      reportId: nextSaved.result.data.report.id,
      requestId: "activate-update",
      matchedRows: [{ row: 2, reportId: meta.id, sourceRow: 2 }],
      distinctRows: [],
      sales: [
        {
          row: 4,
          allocations: [
            {
              existingLotId: `${meta.id}:row:2`,
              quantity: { atoms: "5", scale: 1 },
              allocatedCostBasis: { currency: "USD", minor: "500" },
            },
          ],
        },
      ],
    };
    assert.equal(
      (await call("investment.activateRobinhoodReport", nextReview, "reader")).result.error?.code,
      "FORBIDDEN",
    );
    const nextActivated = await call("investment.activateRobinhoodReport", nextReview);
    assert.equal(nextActivated.result.ok, true);
    assert.equal(nextActivated.result.data.activation.sourceLotCount, 1);
    assert.equal(nextActivated.result.data.activation.saleCount, 1);
    const after = storage.getInvestmentBook("home").lots.map((entry) => entry.lot);
    assert.equal(after.length, 2);
    assert.deepEqual(after.find((lot) => lot.id === `${meta.id}:row:2`)?.quantity, {
      atoms: "5",
      scale: 1,
    });
    assert.deepEqual(after.find((lot) => lot.id === `${meta.id}:row:2`)?.costBasis, {
      currency: "USD",
      minor: "500",
    });
    assert.equal(storage.getOriginalInvestmentLots("home").length, 2);
    assert.equal(
      (
        await call(
          "robinhoodReport",
          { householdId: "other-home", reportId: nextSaved.result.data.report.id },
          "owner",
          true,
        )
      ).result.error?.code,
      "FORBIDDEN",
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
