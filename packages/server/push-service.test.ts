import assert from "node:assert/strict";
import { test } from "node:test";
import { PushAccessDeniedError, createPushService } from "./push-service.ts";
import type { AccessIdentityVerifier } from "./access.ts";

const actor = { issuer: "issuer", subject: "subject" };
function fixture(role: "owner" | "read-only" | null = "owner") {
  const calls: string[] = [];
  const verifier: AccessIdentityVerifier = {
    authenticate: async (token) => {
      calls.push(`auth:${token}`);
      return actor;
    },
  };
  const store = {
    listOwn: (householdId: string, identity: typeof actor) => {
      calls.push(`list:${householdId}:${identity.subject}`);
      return [];
    },
    register: (input: any) => {
      calls.push(`register:${input.actor.subject}`);
      return {
        replayed: false,
        subscription: {
          householdId: input.householdId,
          deviceId: input.deviceId,
          enabled: input.enabled,
          privacyMode: input.privacyMode,
          createdAt: input.now,
          updatedAt: input.now,
        },
      };
    },
    updatePreferences: (input: any) => {
      calls.push(`update:${input.actor.subject}`);
      return {
        replayed: false,
        subscription: {
          householdId: input.householdId,
          deviceId: input.deviceId,
          enabled: input.enabled,
          privacyMode: input.privacyMode,
          createdAt: input.now,
          updatedAt: input.now,
        },
      };
    },
    remove: (input: any) => {
      calls.push(`remove:${input.actor.subject}`);
    },
  };
  const memberships = { getMembership: async () => (role ? { householdId: "h1", role } : null) };
  return {
    service: createPushService({
      verifier,
      memberships,
      store,
      now: () => "2026-09-30T12:00:00.000Z",
    }),
    calls,
  };
}

test("authorizes before reading and scopes every operation to verified identity", async () => {
  const { service, calls } = fixture("read-only");
  assert.deepEqual(await service.list({ accessToken: "token", householdId: "h1" }), []);
  await service.register({
    accessToken: "token",
    householdId: "h1",
    deviceId: "d1",
    endpoint: "https://push.example/d",
    p256dh: "key",
    auth: "auth",
    enabled: true,
    privacyMode: "minimal",
    requestId: "r1",
  });
  await service.updatePreferences({
    accessToken: "token",
    householdId: "h1",
    deviceId: "d1",
    enabled: false,
    privacyMode: "full",
    requestId: "r2",
  });
  await service.remove({
    accessToken: "token",
    householdId: "h1",
    deviceId: "d1",
    requestId: "r3",
  });
  assert.deepEqual(calls, [
    "auth:token",
    "list:h1:subject",
    "auth:token",
    "register:subject",
    "auth:token",
    "update:subject",
    "auth:token",
    "remove:subject",
  ]);
});

test("denies non-membership before touching storage", async () => {
  const { service, calls } = fixture(null);
  await assert.rejects(
    () => service.list({ accessToken: "token", householdId: "h1" }),
    PushAccessDeniedError,
  );
  assert.deepEqual(calls, ["auth:token"]);
});

test("does not accept a client actor or client timestamp", async () => {
  const { service, calls } = fixture("owner");
  await service.register({
    accessToken: "token",
    householdId: "h1",
    deviceId: "d1",
    endpoint: "https://push.example/d",
    p256dh: "key",
    auth: "auth",
    enabled: true,
    privacyMode: "minimal",
    requestId: "r1",
    actor: { issuer: "forged", subject: "forged" },
    now: "1999-01-01T00:00:00.000Z",
  } as any);
  assert.deepEqual(calls, ["auth:token", "register:subject"]);
});
