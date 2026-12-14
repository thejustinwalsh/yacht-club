import { openStorage } from "../../packages/storage/index.ts";
import { DatabaseSync } from "node:sqlite";
import { ProviderObservationsStore } from "../../packages/storage/provider-observations.ts";
if (process.env.YACHT_ENVIRONMENT !== "synthetic" || !process.env.YACHT_TEST_FIXTURE_DIR)
  throw new Error("Synthetic fixture required.");
const householdId = "synthetic-household",
  issuer = process.env.YACHT_ACCESS_ISSUER!;
const path = process.env.YACHT_DATABASE_PATH!;
const storage = openStorage({ path });
const actor = { issuer, subject: "synthetic-owner" };
try {
  const draft =
    storage.getSetupDraft(householdId) ??
    storage.saveSetupDraft({
      householdId,
      expectedRevision: 0,
      actor,
      draft: {
        baseCurrency: { status: "known", value: "USD" },
        householdTimeZone: { status: "known", value: "America/Detroit" },
        asOfOn: { status: "known", value: "2026-10-01" },
        availableFunds: { status: "known", value: { currency: "USD", minor: "500000" } },
        incomeSources: {
          status: "known",
          value: [
            {
              id: "salary",
              label: "Synthetic salary",
              schedule: { kind: "fortnightly", anchorOn: "2026-10-01" },
              pay: {
                mode: "net",
                takeHome: { status: "known", value: { currency: "USD", minor: "250000" } },
              },
            },
          ],
        },
        obligations: { status: "known", value: [] },
        emptyObligationsAcknowledged: true,
      },
    });
  if (!storage.getHouseholdPlan(householdId))
    storage.completeSetup({ householdId, expectedRevision: draft.revision, actor });
  for (const [id, name] of [
    ["daily-card", "Everyday card"],
    ["travel-card", "Travel card"],
  ])
    if (!storage.listAccounts(householdId).some((account) => account.id === id))
      storage
        .forHousehold(householdId)
        .createAccount({ id, name, kind: "credit", currency: "USD", actor });
  storage.householdStrategy().saveSnapshot({
    householdId,
    currency: "USD",
    expectedRevision: 0,
    requestId: "shared-strategy",
    actor: { ...actor, role: "owner" },
    categories: [
      { id: "food", label: "Groceries" },
      { id: "transport", label: "Transport" },
      { id: "dining", label: "Dining" },
    ],
    allocations: [
      {
        id: "food-target",
        label: "Groceries",
        target: { kind: "budget-category", id: "food" },
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "45000" } },
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
        startsOn: "2026-10-01",
        endsOn: null,
      },
    ],
  });
  const database = new DatabaseSync(path);
  try {
    database.exec("PRAGMA foreign_keys=ON");
    database
      .prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)")
      .run(
        householdId,
        "shared-source",
        "simplefin",
        "a".repeat(64),
        "connected",
        "synthetic",
        "2026-10-14T12:00:00.000Z",
        "2026-10-14T12:00:00.000Z",
        null,
      );
    new ProviderObservationsStore(database).saveSnapshot({
      householdId,
      localConnectionId: "shared-source",
      snapshotId: "shared-snapshot",
      observedAt: "2026-10-14T12:00:00.000Z",
      accounts: {
        connections: [{ connectionId: "institution", name: "Synthetic bank" }],
        errors: [],
        accounts: [
          {
            id: "source-card",
            connectionId: "institution",
            name: "Everyday card",
            currency: "USD",
            balance: "-178.25",
            balanceDate: 1791979200,
            metadata: {},
            transactions: [
              {
                id: "grocer",
                amount: "-92.25",
                posted: 1791712800,
                pending: false,
                description: "Neighborhood Grocer",
              },
              {
                id: "cafe",
                amount: "-36.00",
                posted: 1791799200,
                pending: false,
                description: "Corner Cafe",
              },
              {
                id: "fuel",
                amount: "-50.00",
                posted: 1791885600,
                pending: false,
                description: "Parkway Fuel",
              },
            ],
          },
        ],
      },
    });
  } finally {
    database.close();
  }
  storage.providerAccountMappings(actor).saveMapping({
    householdId,
    localConnectionId: "shared-source",
    providerConnectionId: "institution",
    providerAccountId: "source-card",
    ledgerAccountId: "daily-card",
    currency: "USD",
    sourceSnapshotId: "shared-snapshot",
    observedAt: "2026-10-14T12:00:00.000Z",
    mappedAt: "2026-10-14T12:00:00.000Z",
    expectedRevision: 0,
    requestId: "shared-mapping",
  });
  storage.commitProviderLedgerImport(
    {
      householdId,
      localConnectionId: "shared-source",
      providerConnectionId: "institution",
      providerAccountId: "source-card",
      snapshotId: "shared-snapshot",
      mappingRevision: 1,
      requestId: "shared-import",
      approvals: ["grocer", "cafe", "fuel"].map((providerTransactionId) => ({
        providerTransactionId,
        revision: 1,
        classification: "purchase",
      })),
    },
    actor,
  );
  console.log("Synthetic shared-release fixture prepared.");
} finally {
  storage.close();
}
