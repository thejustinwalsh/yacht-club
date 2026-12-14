import assert from "node:assert/strict";
import test from "node:test";
import {
  enrollOfflinePrf,
  OfflinePrfError,
  unlockOfflinePrf,
  validateOfflinePrfMetadata,
} from "./offline-prf.ts";

const credentialId = new Uint8Array([1, 2, 3, 4]);
const passkey = (material: Uint8Array | null, id = credentialId) =>
  ({
    rawId: id.buffer.slice(0),
    getClientExtensionResults: () =>
      material ? { prf: { results: { first: material.buffer.slice(0) } } } : {},
  }) as unknown as Credential;

function browser(create: Credential | null, get: Credential | null) {
  const calls: Array<CredentialCreationOptions | CredentialRequestOptions> = [];
  return {
    calls,
    browser: {
      isSecureContext: true,
      location: { protocol: "https:", hostname: "yacht.example" },
      crypto,
      credentials: {
        create: async (options: CredentialCreationOptions) => {
          calls.push(options);
          return create;
        },
        get: async (options: CredentialRequestOptions) => {
          calls.push(options);
          return get;
        },
      },
    },
  };
}

test("creates an independent resident encryption credential and falls back to assertion PRF", async () => {
  const material = new Uint8Array(32).fill(7);
  const harness = browser(passkey(null), passkey(material));
  const enrolled = await enrollOfflinePrf({
    browser: harness.browser,
    expectedRpId: "yacht.example",
  });
  assert.deepEqual(enrolled.unlockMaterial, material);
  assert.equal(enrolled.metadata.version, 1);
  assert.equal(enrolled.metadata.rpId, "yacht.example");
  assert.equal(enrolled.metadata.credentialId, "AQIDBA");
  assert.notEqual(enrolled.metadata.salt, "");
  assert.equal(harness.calls.length, 2);
  const createOptions = harness.calls[0] as CredentialCreationOptions;
  assert.equal(
    (createOptions.publicKey as PublicKeyCredentialCreationOptions).authenticatorSelection
      ?.residentKey,
    "required",
  );
  assert.equal(
    (createOptions.publicKey as PublicKeyCreationOptionsWithPrf).extensions?.prf?.eval
      ?.first instanceof Uint8Array,
    true,
  );
  enrolled.unlockMaterial.fill(0);
  material.fill(0);
});

test("unlocks only with the pinned credential and preserves metadata validation", async () => {
  const material = new Uint8Array(32).fill(9);
  const enrolled = await enrollOfflinePrf({
    browser: browser(passkey(material), passkey(material)).browser,
  });
  const harness = browser(null, passkey(material));
  const restored = await unlockOfflinePrf(enrolled.metadata, { browser: harness.browser });
  assert.deepEqual(restored, material);
  await assert.rejects(
    unlockOfflinePrf(enrolled.metadata, {
      browser: browser(null, passkey(material, new Uint8Array([8, 8, 8]))).browser,
    }),
    (error: unknown) => error instanceof OfflinePrfError && error.code === "invalid",
  );
  assert.throws(
    () => validateOfflinePrfMetadata({ ...enrolled.metadata, salt: "AQ" }),
    OfflinePrfError,
  );
  restored.fill(0);
  enrolled.unlockMaterial.fill(0);
  material.fill(0);
});

test("keeps user cancellation distinct from unavailable PRF", async () => {
  const canceled = browser(null, null);
  const canceledBrowser = {
    ...canceled.browser,
    credentials: {
      ...canceled.browser.credentials,
      create: async () => {
        throw new DOMException("canceled", "NotAllowedError");
      },
    },
  };
  await assert.rejects(
    enrollOfflinePrf({ browser: canceledBrowser }),
    (error: unknown) => error instanceof OfflinePrfError && error.code === "canceled",
  );
  const unavailable = browser(passkey(null), passkey(null));
  await assert.rejects(
    enrollOfflinePrf({ browser: unavailable.browser }),
    (error: unknown) => error instanceof OfflinePrfError && error.code === "unavailable",
  );
});

test("rejects insecure or mismatched relying-party origins before touching credentials", async () => {
  const harness = browser(null, null);
  await assert.rejects(
    enrollOfflinePrf({ browser: { ...harness.browser, isSecureContext: false } }),
    (error: unknown) => error instanceof OfflinePrfError && error.code === "unavailable",
  );
  await assert.rejects(
    enrollOfflinePrf({ browser: harness.browser, expectedRpId: "other.example" }),
    (error: unknown) => error instanceof OfflinePrfError && error.code === "unavailable",
  );
});

test("rejects a late cancellation after the browser ceremony resolves", async () => {
  const controller = new AbortController();
  const material = new Uint8Array(32).fill(3);
  const harness = browser(passkey(material), passkey(material));
  const lateAbortBrowser = {
    ...harness.browser,
    credentials: {
      ...harness.browser.credentials,
      create: async () => {
        controller.abort();
        return passkey(material);
      },
    },
  };
  await assert.rejects(
    enrollOfflinePrf({ browser: lateAbortBrowser, signal: controller.signal }),
    (error: unknown) => error instanceof OfflinePrfError && error.code === "canceled",
  );
  material.fill(0);
});

test("snapshots caller metadata before awaiting the unlock ceremony", async () => {
  const material = new Uint8Array(32).fill(4);
  const enrolled = await enrollOfflinePrf({
    browser: browser(passkey(material), passkey(material)).browser,
  });
  const mutable = { ...enrolled.metadata };
  const harness = browser(null, passkey(material));
  const mutatingBrowser = {
    ...harness.browser,
    credentials: {
      ...harness.browser.credentials,
      get: async (options: CredentialRequestOptions) => {
        mutable.salt = "AQ";
        return harness.browser.credentials.get(options);
      },
    },
  };
  const restored = await unlockOfflinePrf(mutable, { browser: mutatingBrowser });
  assert.deepEqual(restored, material);
  restored.fill(0);
  enrolled.unlockMaterial.fill(0);
  material.fill(0);
});

type PublicKeyCreationOptionsWithPrf = PublicKeyCredentialCreationOptions & {
  extensions?: { prf?: { eval?: { first?: Uint8Array } } };
};
