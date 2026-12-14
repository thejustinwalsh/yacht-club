import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ViewSelection } from "@nkzw/fate";

import { type SetupDraftDto } from "../../domain/src/setup.ts";
import { createSetupFateApi } from "../../server/fate.ts";
import { createSetupService } from "../../server/setup-service.ts";
import { openStorage } from "../../storage/index.ts";
import {
  createSetupFateClient,
  setupView,
  type SetupDraftRecord,
} from "../src/setup-client.ts";

const issuer = "https://access.example.test";
const householdId = "household-a";
const actor = { issuer, subject: "owner" };

const draft: SetupDraftDto = {
  baseCurrency: { status: "known", value: "USD" },
  householdTimeZone: { status: "not-entered" },
  asOfOn: { status: "not-entered" },
  availableFunds: { status: "not-entered" },
  incomeSources: { status: "not-entered" },
  obligations: { status: "not-entered" },
  emptyObligationsAcknowledged: false,
};

test("manual Fate client request, normalized mutation, reload, and revision conflict use the real setup service", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-setup-client-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  try {
    storage.createHousehold({ id: householdId, name: "Test household" });
    storage.bootstrapMembership({ householdId, ...actor, role: "owner", actor });
    const service = createSetupService({
      verifier: { async authenticate() { return actor; } },
      store: storage,
    });
    const { handler } = createSetupFateApi({
      service,
      accessTokenFromRequest: () => "signature-injected-test-token",
    });
    const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init);
      return handler(request);
    };
    const client = createSetupFateClient({ url: "https://yacht-club.test/api/fate", fetch });

    const initialRequest = { setup: { args: { householdId }, view: setupView } };
    const initialRefs = await client.request(initialRequest, { mode: "network-only" });
    const initial = (await client.readView<
      SetupDraftRecord,
      ViewSelection<typeof setupView>,
      typeof setupView
    >(setupView, initialRefs.setup)).data;
    assert.equal(initial.householdId, householdId);
    assert.equal(initial.revision, null);
    assert.equal(initial.draft, null);

    const saved = await client.mutations.setup.save({
      input: { householdId, expectedRevision: 0, draft, requestId: "setup-client-save-1" },
      view: setupView,
    });
    assert.equal(saved.error, undefined);
    assert.equal(saved.result?.revision, 1);
    assert.deepEqual(saved.result?.draft, draft);

    const reloadedRefs = await client.request(initialRequest, { mode: "network-only" });
    const reloaded = (await client.readView<
      SetupDraftRecord,
      ViewSelection<typeof setupView>,
      typeof setupView
    >(setupView, reloadedRefs.setup)).data;
    assert.equal(reloaded.revision, 1);
    assert.deepEqual(reloaded.draft, draft);

    const conflict = await client.mutations.setup.save({
      input: { householdId, expectedRevision: 0, draft, requestId: "setup-client-stale" },
      view: setupView,
    });
    assert.equal(conflict.result, undefined);
    const fateError = conflict.error as (Error & {
      code?: string;
      issues?: Readonly<{ kind?: string }>;
    }) | undefined;
    assert.equal(fateError?.code, "BAD_REQUEST");
    assert.equal(fateError?.issues?.kind, "stale-revision");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
