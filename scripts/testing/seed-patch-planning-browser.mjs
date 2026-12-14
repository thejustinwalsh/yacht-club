#!/usr/bin/env node
import { openStorage } from "../../packages/storage/index.ts";

const [databasePath, householdId, issuer, subject] = process.argv.slice(2);
if (!databasePath || !householdId || !issuer || !subject) {
  throw new Error(
    "Usage: seed-patch-planning-browser.mjs <database-path> <household-id> <issuer> <subject>",
  );
}

const timeZone = "America/Detroit";
const todayParts = new Intl.DateTimeFormat("en-CA", {
  timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).formatToParts(new Date());
const today = `${todayParts.find((part) => part.type === "year")?.value}-${todayParts.find((part) => part.type === "month")?.value}-${todayParts.find((part) => part.type === "day")?.value}`;
const storage = openStorage({ path: databasePath });
try {
  if (!storage.getHousehold(householdId)) {
    throw new Error("The synthetic household must exist before planning setup is seeded.");
  }
  const existing = storage.getSetupDraft(householdId);
  if (existing) throw new Error("Planning browser fixture expected a fresh synthetic setup.");
  storage.saveSetupDraft({
    householdId,
    expectedRevision: 0,
    requestId: "planning-browser-setup",
    actor: { issuer, subject },
    draft: {
      baseCurrency: { status: "known", value: "USD" },
      householdTimeZone: { status: "known", value: timeZone },
      asOfOn: { status: "known", value: today },
      availableFunds: { status: "not-entered" },
      incomeSources: { status: "not-entered" },
      obligations: { status: "not-entered" },
      emptyObligationsAcknowledged: false,
    },
  });
} finally {
  storage.close();
}
