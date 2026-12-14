import assert from "node:assert/strict";
import test from "node:test";
import {
  providerSourceId,
  stageProviderAccount,
  stageProviderTransaction,
} from "../src/provider-staging.ts";

test("stages a SimpleFIN account with exact USD minor units", () => {
  const account = stageProviderAccount({
    provider: "simplefin",
    providerConnectionId: "connection-a",
    providerAccountId: "acct-1",
    name: "Checking",
    currency: "USD",
    balanceMajor: "1200.05",
    observedAt: "2026-09-29T12:00:00Z",
  });
  assert.equal(
    account.sourceAccountId,
    "provider-account:9:simplefin12:connection-a6:acct-10:1:0",
  );
  assert.deepEqual(account.balance, { currency: "USD", minor: "120005" });
});

test("keeps pending records unclassified and idempotently addressable", () => {
  const record = stageProviderTransaction({
    provider: "simplefin",
    providerConnectionId: "connection-a",
    providerAccountId: "acct-1",
    providerTransactionId: "tx-1",
    revision: 1,
    postedAt: "2026-09-28T00:00:00Z",
    amountMajor: "-12.34",
    currency: "usd",
    pending: true,
  });
  assert.equal(record.status, "pending");
  assert.equal(record.classification, "unclassified");
  assert.equal(record.amount.minor, "-1234");
  assert.equal(record.sourceId, providerSourceId(record));
});

test("corrections stage a new immutable source id and explicit supersession", () => {
  const record = stageProviderTransaction(
    {
      provider: "simplefin",
      providerConnectionId: "connection-a",
      providerAccountId: "acct-1",
      providerTransactionId: "tx-1",
      revision: 2,
      postedAt: "2026-09-28T00:00:00Z",
      amountMajor: "-13.34",
      currency: "USD",
      pending: false,
    },
    1,
  );
  assert.notEqual(record.sourceId, record.supersedesSourceId);
  assert.equal(
    record.supersedesSourceId,
    providerSourceId({ ...record, revision: 1 }),
  );
  assert.equal(record.status, "posted");
});

test("rejects unsupported currencies and lossy decimal conversion", () => {
  assert.throws(() =>
    stageProviderTransaction({
      provider: "simplefin",
      providerConnectionId: "connection-a",
      providerAccountId: "a",
      providerTransactionId: "t",
      revision: 1,
      postedAt: "2026-01-01",
      amountMajor: "1",
      currency: "BTC",
      pending: false,
    }),
  );
  assert.throws(() =>
    stageProviderTransaction({
      provider: "simplefin",
      providerConnectionId: "connection-a",
      providerAccountId: "a",
      providerTransactionId: "t",
      revision: 1,
      postedAt: "2026-01-01",
      amountMajor: "1.001",
      currency: "USD",
      pending: false,
    }),
  );
});

test("namespaces same provider account ids by connection", () => {
  const base = {
    provider: "simplefin" as const,
    providerAccountId: "same",
    name: "Checking",
    currency: "USD",
    balanceMajor: "1",
    observedAt: "2026-09-29T12:00:00Z",
  };
  assert.notEqual(
    stageProviderAccount({ ...base, providerConnectionId: "one" })
      .sourceAccountId,
    stageProviderAccount({ ...base, providerConnectionId: "two" })
      .sourceAccountId,
  );
});

test("rejects malformed runtime values and prototype currency keys", () => {
  assert.throws(() =>
    stageProviderTransaction({
      provider: "simplefin",
      providerConnectionId: "c",
      providerAccountId: "a",
      providerTransactionId: "t",
      revision: 1,
      postedAt: "2026-09-29",
      amountMajor: "1",
      currency: "__proto__",
      pending: false,
    }),
  );
  assert.throws(() =>
    stageProviderTransaction({
      provider: "simplefin",
      providerConnectionId: "c",
      providerAccountId: "a",
      providerTransactionId: "t",
      revision: 1,
      postedAt: "not-a-date",
      amountMajor: "1",
      currency: "USD",
      pending: false,
    }),
  );
  assert.throws(() =>
    stageProviderTransaction({
      provider: "simplefin",
      providerConnectionId: "c",
      providerAccountId: "a",
      providerTransactionId: "t",
      revision: 1,
      postedAt: "2026-09-29T00:00:00Z",
      amountMajor: "1",
      currency: "USD",
      pending: "false" as never,
    }),
  );
  assert.throws(() =>
    stageProviderTransaction({
      provider: "simplefin",
      providerConnectionId: " c",
      providerAccountId: "a",
      providerTransactionId: "t",
      revision: 1,
      postedAt: "2026-09-29T00:00:00Z",
      amountMajor: "1",
      currency: "USD",
      pending: false,
    }),
  );
});
