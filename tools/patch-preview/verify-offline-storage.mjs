import assert from "node:assert/strict";
process.env.YACHT_TEST_URL ??= "https://yacht-passkey-test.localhost:1355";
const { openHarness } = await import("./browser-harness.mjs");

const h = await openHarness({ gpu: false, sharedContext: true });
h.page.setDefaultTimeout(20_000);
const databaseName = `yacht-club-offline-test-${crypto.randomUUID()}`;
let cdp;
let authenticatorId;
try {
  await h.visit("/workshop");
  await h.page.getByText("Component workshop", { exact: true }).waitFor();
  await h.page.waitForTimeout(2_000);
  await h.page.clock.install();
  cdp = await h.page.context().newCDPSession(h.page);
  await cdp.send("WebAuthn.enable");
  ({ authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      ctap2Version: "ctap2_1",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: true,
    },
  }));
  const prf = await h.page.evaluate(async () => {
    const { enrollOfflinePrf, unlockOfflinePrf } =
      await import("/packages/security/offline-prf.ts");
    const enrolled = await enrollOfflinePrf();
    const restored = await unlockOfflinePrf(enrolled.metadata);
    try {
      return {
        matches:
          enrolled.unlockMaterial.length === 32 &&
          enrolled.unlockMaterial.every((byte, i) => restored[i] === byte),
        metadataKeys: Object.keys(enrolled.metadata).sort(),
      };
    } finally {
      enrolled.unlockMaterial.fill(0);
      restored.fill(0);
    }
  });
  assert.equal(prf.matches, true);
  assert.deepEqual(prf.metadataKeys, ["credentialId", "rpId", "salt", "version"]);
  console.log(
    "PASS: browser WebAuthn PRF enrollment and pinned unlock with a virtual authenticator.",
  );
  const first = await h.page.evaluate(async (dbName) => {
    const check = (condition, message) => {
      if (!condition) throw new Error(message);
    };
    const [
      { OfflineEnvelopeRepository, OfflineEnvelopeConflictError, OfflineDeviceConflictError },
      envelopeModule,
      keyWrapModule,
    ] = await Promise.all([
      import("/packages/data/src/offline-envelope-repository.ts"),
      import("/packages/security/offline-envelope.ts"),
      import("/packages/security/offline-key-wrap.ts"),
    ]);
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    const context = {
      format: 1,
      snapshotId: "synthetic-snapshot-1",
      householdBinding: "synthetic-household",
      deviceId: "synthetic-device",
      asOf: "2026-09-30T00:00:00Z",
      expiresAt: "2026-10-01T00:00:00Z",
      sourceRevision: "revision-1",
    };
    const plaintext = new TextEncoder().encode("synthetic-encrypted-payload");
    const envelope = await envelopeModule.sealOfflineEnvelope(
      plaintext,
      key,
      context,
      new Date("2026-09-30T12:00:00Z"),
    );
    const repository = new OfflineEnvelopeRepository({
      householdBinding: context.householdBinding,
      deviceId: context.deviceId,
      dbName,
    });
    await repository.put(envelope);
    const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    const publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const keyContext = {
      householdBinding: context.householdBinding,
      deviceId: context.deviceId,
      keyVersion: 1,
      keyMethod: "recovery",
    };
    const enrolled = await keyWrapModule.enrollOfflineKey(
      crypto.getRandomValues(new Uint8Array(32)),
      keyContext,
    );
    const verificationKey = {
      keyId: "synthetic-key",
      publicKey: {
        kty: "EC",
        crv: "P-256",
        x: publicKey.x,
        y: publicKey.y,
        key_ops: ["verify"],
        ext: true,
      },
    };
    const deviceRecord = { envelope, wrappedKey: enrolled.wrapped, verificationKey };
    await repository.saveDevice(deviceRecord, null);
    const loadedDevice = await repository.getDevice();
    check(loadedDevice !== null, "stored device was not readable");
    check(loadedDevice.verificationKey.publicKey.d === undefined, "private JWK field leaked");
    let deviceConflict = false;
    try {
      await repository.saveDevice(deviceRecord, null);
    } catch (error) {
      deviceConflict =
        error instanceof OfflineDeviceConflictError || error?.name === "OfflineDeviceConflictError";
    }
    check(deviceConflict, "device save did not enforce expected snapshot conflict");
    const loaded = await repository.get(context.snapshotId);
    check(loaded !== null, "stored envelope was not readable");
    const opened = await envelopeModule.openOfflineEnvelope(
      loaded,
      key,
      context,
      new Date("2026-09-30T12:00:00Z"),
    );
    check(
      JSON.stringify([...opened]) === JSON.stringify([...plaintext]),
      "plaintext did not round trip",
    );
    let conflict = false;
    let conflictName = "none";
    try {
      await repository.put(envelope);
    } catch (error) {
      conflictName = error?.name ?? "unknown";
      conflict =
        error instanceof OfflineEnvelopeConflictError ||
        error?.name === "OfflineEnvelopeConflictError";
    }
    check(conflict, `duplicate snapshot did not produce a conflict (${conflictName})`);
    const unicodeContext = {
      ...context,
      snapshotId: "\uffffsuffix",
      sourceRevision: "revision-unicode",
    };
    const unicodeEnvelope = await envelopeModule.sealOfflineEnvelope(
      new TextEncoder().encode("unicode-synthetic-payload"),
      key,
      unicodeContext,
      new Date("2026-09-30T12:00:00Z"),
    );
    await repository.put(unicodeEnvelope);
    check(
      (await repository.list()).length === 2,
      "high-bound Unicode snapshot was omitted from list",
    );
    const otherDevice = new OfflineEnvelopeRepository({
      householdBinding: context.householdBinding,
      deviceId: "other-device",
      dbName,
    });
    check((await otherDevice.get(context.snapshotId)) === null, "device scope leaked a snapshot");
    check((await otherDevice.list()).length === 0, "device scope list was not empty");
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const rawRecords = await new Promise((resolve, reject) => {
      const request = database
        .transaction("envelopes", "readonly")
        .objectStore("envelopes")
        .getAll();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const raw = rawRecords.find((record) => record.snapshotId === context.snapshotId);
    check(raw !== undefined, "primary raw record was missing");
    const rawDeviceRecords = await new Promise((resolve, reject) => {
      const request = database.transaction("devices", "readonly").objectStore("devices").getAll();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const rawDevice = rawDeviceRecords[0];
    check(rawDevice !== undefined, "primary raw device record was missing");
    check(
      rawDevice.wrappedKey.salt instanceof ArrayBuffer,
      "wrapped salt was not stored as an ArrayBuffer",
    );
    check(
      rawDevice.wrappedKey.nonce instanceof ArrayBuffer,
      "wrapped nonce was not stored as an ArrayBuffer",
    );
    check(
      rawDevice.wrappedKey.ciphertext instanceof ArrayBuffer,
      "wrapped ciphertext was not stored as an ArrayBuffer",
    );
    check(rawDevice.verificationKey.publicKey.d === undefined, "raw private JWK field leaked");
    database.close();

    check(
      JSON.stringify(Object.keys(raw).sort()) ===
        JSON.stringify([
          "ciphertext",
          "context",
          "deviceId",
          "format",
          "householdBinding",
          "nonce",
          "snapshotId",
        ]),
      "stored record shape leaked fields",
    );
    check(!JSON.stringify(raw).includes("synthetic-encrypted-payload"), "stored plaintext leaked");
    check(raw.nonce instanceof ArrayBuffer, "nonce was not stored as an ArrayBuffer");
    check(raw.ciphertext instanceof ArrayBuffer, "ciphertext was not stored as an ArrayBuffer");
    const corrupt = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("envelopes", "readwrite");
        transaction.objectStore("envelopes").put({ ...raw, format: 2 });
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error);
      };
    });
    void corrupt;
    let rejectedCorruption = false;
    let corruptionName = "none";
    try {
      await repository.get(context.snapshotId);
    } catch (error) {
      corruptionName = error?.name ?? "unknown";
      rejectedCorruption = true;
    }
    check(rejectedCorruption, `corrupt raw format was accepted (${corruptionName})`);
    await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("envelopes", "readwrite");
        transaction.objectStore("envelopes").put(raw);
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error);
      };
    });
    repository.close();
    otherDevice.close();
    return {
      rawKeys: Object.keys(raw).sort(),
      nonce: [...new Uint8Array(raw.nonce)],
      ciphertext: [...new Uint8Array(raw.ciphertext)],
      context: raw.context,
      unicodeSnapshotId: unicodeContext.snapshotId,
      deviceSnapshotId: loadedDevice.envelope.context.snapshotId,
      deviceRawKeys: Object.keys(rawDevice).sort(),
    };
  }, databaseName);
  await h.page.reload();
  await h.page.getByText("Component workshop", { exact: true }).waitFor();
  await h.page.waitForTimeout(2_000);
  const persisted = await h.page.evaluate(async (dbName) => {
    const { OfflineEnvelopeRepository } =
      await import("/packages/data/src/offline-envelope-repository.ts");
    const repository = new OfflineEnvelopeRepository({
      householdBinding: "synthetic-household",
      deviceId: "synthetic-device",
      dbName,
    });
    const result = await repository.list();
    const envelope = await repository.get("synthetic-snapshot-1");
    const unicode = await repository.get("\uffffsuffix");
    const device = await repository.getDevice();
    repository.close();
    return {
      count: result.length,
      deviceSnapshotId: device?.envelope.context.snapshotId ?? null,
      unicodeContext: unicode?.context ?? null,
      envelope: envelope
        ? {
            nonce: [...envelope.nonce],
            ciphertext: [...envelope.ciphertext],
            context: envelope.context,
          }
        : null,
    };
  }, databaseName);
  assert.equal(first.rawKeys.includes("plaintext"), false);
  assert.equal(persisted.count, 2);
  assert.equal(persisted.deviceSnapshotId, "synthetic-snapshot-1");
  assert.equal(persisted.unicodeContext?.snapshotId, "\uffffsuffix");
  assert.deepEqual(persisted.envelope?.nonce, first.nonce);
  assert.deepEqual(persisted.envelope?.ciphertext, first.ciphertext);
  assert.deepEqual(persisted.envelope?.context, first.context);
  const deleted = await h.page.evaluate(async (dbName) => {
    const { OfflineEnvelopeRepository } =
      await import("/packages/data/src/offline-envelope-repository.ts");
    const repository = new OfflineEnvelopeRepository({
      householdBinding: "synthetic-household",
      deviceId: "synthetic-device",
      dbName,
    });
    const removed = await repository.remove("synthetic-snapshot-1");
    const unicodeRemoved = await repository.remove("\uffffsuffix");
    const missing = await repository.remove("synthetic-snapshot-1");
    const deviceRemoved = await repository.deleteDevice();
    const deviceMissing = await repository.deleteDevice();
    const deviceAfterDelete = await repository.getDevice();
    repository.close();
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(dbName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
    return { removed, unicodeRemoved, missing, deviceRemoved, deviceMissing, deviceAfterDelete };
  }, databaseName);
  assert.deepEqual(deleted, {
    removed: true,
    unicodeRemoved: true,
    missing: false,
    deviceRemoved: true,
    deviceMissing: false,
    deviceAfterDelete: null,
  });
  const upgradeName = `${databaseName}-v1-upgrade`;
  const upgraded = await h.page.evaluate(async (dbName) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("envelopes", {
          keyPath: ["householdBinding", "deviceId", "snapshotId"],
        });
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    const { OfflineEnvelopeRepository } =
      await import("/packages/data/src/offline-envelope-repository.ts");
    const repository = new OfflineEnvelopeRepository({
      householdBinding: "synthetic-household",
      deviceId: "synthetic-device",
      dbName,
    });
    const empty = await repository.getDevice();
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const hasDevicesStore = database.objectStoreNames.contains("devices");
    database.close();
    repository.close();
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(dbName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
    return { empty, hasDevicesStore };
  }, upgradeName);
  assert.deepEqual(upgraded, { empty: null, hasDevicesStore: true });

  // Seed the same production-facing controller and cryptographic envelope that
  // the connected app uses, then exercise the public offline shell.
  for (const method of ["recovery", "prf"]) {
    await h.visit("/workshop");
    await h.page.getByText("Component workshop", { exact: true }).waitFor();
    const recoveryKey = await h.page.evaluate(async (method) => {
      const [
        { OfflineEnvelopeRepository },
        { OfflinePlanController },
        { createOfflineRecoverySecret, decodeOfflineRecoverySecret },
        { enrollOfflinePrf },
        { projectOfflinePlan },
        { signOfflineAuthorization },
      ] = await Promise.all([
        import("/packages/data/src/offline-envelope-repository.ts"),
        import("/packages/data/src/offline-plan-controller.ts"),
        import("/packages/security/offline-recovery.ts"),
        import("/packages/security/offline-prf.ts"),
        import("/packages/domain/src/offline-plan.ts"),
        import("/packages/security/offline-authorization.ts"),
      ]);
      const householdBinding = "synthetic-ui-household";
      const deviceId = "synthetic-ui-device";
      const now = Date.now();
      const asOf = new Date(now - 1_000).toISOString();
      const expiresAt = new Date(now + 3_600_000).toISOString();
      const sourceDate = asOf.slice(0, 10);
      const context = {
        format: 1,
        snapshotId: "synthetic-ui-snapshot",
        householdBinding,
        deviceId,
        asOf,
        expiresAt,
        sourceRevision: "synthetic-ui-revision",
      };
      const plan = projectOfflinePlan({
        setupRevision: 7,
        completedAt: asOf,
        source: { asOf: sourceDate },
        preview: {
          status: "estimated",
          period: { startsOn: "2026-09-30", endsOn: "2026-10-09" },
          nextExpectedPaydayOn: "2026-10-09",
          reserved: { currency: "USD", minor: "12500" },
          safeToSpend: { currency: "USD", minor: "8750" },
        },
      });
      const signing = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["sign", "verify"],
      );
      const authorization = await signOfflineAuthorization(
        context,
        plan,
        "synthetic-ui-key",
        signing.privateKey,
      );
      const publicKey = await crypto.subtle.exportKey("jwk", signing.publicKey);
      const recoveryKey = method === "recovery" ? createOfflineRecoverySecret() : null;
      const passkey = method === "prf" ? await enrollOfflinePrf() : null;
      const material = passkey ? passkey.unlockMaterial : decodeOfflineRecoverySecret(recoveryKey);
      const repository = new OfflineEnvelopeRepository({ householdBinding, deviceId });
      try {
        await repository.deleteDevice();
        const controller = new OfflinePlanController({ householdBinding, deviceId, repository });
        await controller.enroll({
          snapshot: {
            context,
            plan,
            authorization: { keyId: "synthetic-ui-key", signature: authorization },
          },
          verificationKey: {
            keyId: "synthetic-ui-key",
            publicKey: {
              kty: "EC",
              crv: "P-256",
              x: publicKey.x,
              y: publicKey.y,
              key_ops: ["verify"],
              ext: true,
            },
          },
          unlockMaterial: material,
          keyMethod: method,
          ...(passkey ? { prf: passkey.metadata } : {}),
          expectedSnapshotId: null,
        });
      } finally {
        material.fill(0);
        repository.close();
      }
      localStorage.setItem(
        "yacht-club:offline-device",
        JSON.stringify({ householdBinding, deviceId }),
      );
      return recoveryKey;
    }, method);

    const unlockPage = async (page) => {
      if (method === "recovery") await page.getByLabel("Recovery key").fill(recoveryKey);
      await page
        .getByRole("button", {
          name: method === "prf" ? "Unlock with passkey" : "Unlock snapshot",
          exact: true,
        })
        .click();
      await page.getByText("Snapshot is unlocked", { exact: true }).waitFor();
    };

    await h.visit("/offline.html");
    await h.page.getByRole("heading", { name: "Yacht Club is offline." }).waitFor();
    await h.page.getByRole("heading", { name: "Offline plan", exact: true }).waitFor();
    await h.page.getByText("Snapshot is locked", { exact: true }).waitFor();

    if (method === "recovery") {
      await h.page
        .getByLabel("Recovery key")
        .fill("YC1-00000000-00000000-00000000-00000000-00000000-00000000-00000000-00000000");
      await h.page.getByRole("button", { name: "Unlock snapshot", exact: true }).click();
      await h.page.getByText("Offline key unlock failed.", { exact: true }).waitFor();
    }
    await unlockPage(h.page);
    await h.page.getByText("Snapshot is unlocked", { exact: true }).waitFor();
    await h.page.getByText("Reserved", { exact: false }).waitFor();
    await h.page.getByText("USD 125.00", { exact: true }).waitFor();
    await h.page.getByText("87.50", { exact: true }).last().waitFor();

    const secondPage = await h.page.context().newPage();
    try {
      await secondPage.goto(new URL("/offline.html", h.url).toString());
      await secondPage.getByText("Snapshot is locked", { exact: true }).waitFor();
      await h.page.getByText("Snapshot is unlocked", { exact: true }).waitFor();
      if (method === "recovery") {
        await unlockPage(secondPage);
        await secondPage.getByRole("button", { name: "Lock snapshot" }).click();
      } else {
        // CDP's virtual authenticator belongs to the first page target. Verify
        // receipt of the same bounded lock signal without pretending a second
        // page has a physical/shared authenticator.
        await secondPage.evaluate(() => {
          const channel = new BroadcastChannel("yacht-club-offline-lock-v1");
          channel.postMessage({
            type: "offline-lock",
            version: 1,
            householdBinding: "synthetic-ui-household",
          });
          channel.close();
        });
      }
      await h.page.getByText("Snapshot is locked", { exact: true }).waitFor();
      assert.equal(await h.page.getByText("USD 125.00", { exact: true }).count(), 0);
      assert.equal(await h.page.getByText("87.50", { exact: true }).count(), 0);
      await unlockPage(h.page);
      await secondPage.route("**/api/session", (route) =>
        route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
      );
      await Promise.all([
        secondPage.waitForResponse(
          (response) => response.url().endsWith("/api/session") && response.status() === 503,
        ),
        secondPage.goto(new URL("/plan", h.url).toString()),
      ]);
      await secondPage.getByRole("heading", { name: "Plan", exact: true }).waitFor();
      // Leaving the offline view broadcasts its normal page-hide lock. Unlock
      // after that navigation, then observe a fresh failed session poll.
      await unlockPage(h.page);
      await Promise.all([
        secondPage.waitForResponse(
          (response) => response.url().endsWith("/api/session") && response.status() === 503,
        ),
        h.page.clock.fastForward(60_001),
      ]);
      await h.page.getByText("Snapshot is unlocked", { exact: true }).waitFor();
      await secondPage.unroute("**/api/session");
      await secondPage.route("**/api/session", (route) =>
        route.fulfill({ status: 403, contentType: "application/json", body: "{}" }),
      );
      await secondPage.reload();
      await h.page.getByText("Snapshot is locked", { exact: true }).waitFor();
      assert.equal(await h.page.getByText("87.50", { exact: true }).count(), 0);
    } finally {
      await secondPage.close();
    }

    await h.page.getByText("Snapshot is locked", { exact: true }).waitFor();
    await h.page.reload();
    await h.page.getByText("Snapshot is locked", { exact: true }).waitFor();

    await unlockPage(h.page);
    await h.page.getByText("Snapshot is unlocked", { exact: true }).waitFor();

    await h.page.setViewportSize({ width: 390, height: 844 });
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: "dark" }],
    });
    await h.page.screenshot({
      path: await h.outputPath(`offline-plan-${method}-390-dark-unlocked.png`),
      fullPage: true,
    });
    await h.page.getByRole("button", { name: "Lock snapshot" }).click();
    await h.page.getByText("Snapshot is locked", { exact: true }).waitFor();
    await h.page.screenshot({
      path: await h.outputPath(`offline-plan-${method}-390-dark-locked.png`),
      fullPage: true,
    });

    await h.page.setViewportSize({ width: 820, height: 900 });
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: "light" }],
    });
    await h.page.screenshot({
      path: await h.outputPath(`offline-plan-${method}-820-light-locked.png`),
      fullPage: true,
    });
    await unlockPage(h.page);
    await h.page.getByText("Snapshot is unlocked", { exact: true }).waitFor();
    await h.page.screenshot({
      path: await h.outputPath(`offline-plan-${method}-820-light-unlocked.png`),
      fullPage: true,
    });

    await h.page.clock.fastForward(61 * 60 * 1000);
    await h.page.getByText("Snapshot has expired", { exact: true }).waitFor();
    assert.equal(await h.page.getByText("USD 125.00", { exact: true }).count(), 0);
    assert.equal(await h.page.getByText("87.50", { exact: true }).count(), 0);
    await h.page.getByRole("button", { name: /Delete this device’s snapshot/ }).click();
    await h.page.getByText("No offline plan on this device", { exact: true }).waitFor();
    const pointerAfterDelete = await h.page.evaluate(() =>
      localStorage.getItem("yacht-club:offline-device"),
    );
    assert.equal(pointerAfterDelete, null);
    console.log(
      `PASS: ${method} offline UI unlocks exact synthetic plan, cross-tab locks, reloads locked, expires, and deletes device record.`,
    );
  }

  const unexpectedErrors = h.errors.filter(
    (error) =>
      !error.includes(
        "console: Failed to load resource: the server responded with a status of 401",
      ),
  );
  assert.deepEqual(unexpectedErrors, []);
  console.log(
    "PASS: synthetic encrypted IndexedDB repository scope, conflict, deletion, reload, and raw-record checks.",
  );
} finally {
  if (cdp && authenticatorId) {
    await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }).catch(() => {});
    await cdp.detach().catch(() => {});
  }
  await h.close();
}
