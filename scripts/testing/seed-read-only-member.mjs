#!/usr/bin/env node
import { openStorage } from "../../packages/storage/index.ts";

const [databasePath, householdId, issuer, subject] = process.argv.slice(2);
if (!databasePath || !householdId || !issuer || !subject) {
  throw new Error("Usage: seed-read-only-member.mjs <database-path> <household-id> <issuer> <subject>");
}

const storage = openStorage({ path: databasePath });
try {
  if (!storage.getHousehold(householdId)) throw new Error("The synthetic household must be bootstrapped before adding a member.");
  if (!storage.getMembership({ householdId, issuer, subject })) {
    storage.bootstrapMembership({
      householdId,
      issuer,
      subject,
      role: "read-only",
      actor: { issuer, subject: "synthetic-owner" },
    });
  }
} finally {
  storage.close();
}
