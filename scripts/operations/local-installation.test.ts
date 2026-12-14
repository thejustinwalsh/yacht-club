import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, stat, chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  provisionInstallation,
  installationEnvironment,
  cleanOperatorEnvironment,
  isInstallationLauncherRunning,
} from "./local-installation.mjs";
import { readPushVapidConfig } from "../../packages/server/push-vapid.ts";

test("persistent local provisioning preserves identity and encryption keys across restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yacht-private-installation-"));
  try {
    const first = await provisionInstallation(dir, "https://yacht-club-live.localhost:1355");
    const key = await readFile(join(dir, "provider.key"), "utf8");
    const second = await provisionInstallation(dir, "https://yacht-club-live.localhost:1355");
    assert.deepEqual(second.config, first.config);
    assert.equal(await readFile(join(dir, "provider.key"), "utf8"), key);
    const firstVapid = readPushVapidConfig({
      YACHT_PUSH_VAPID_FILE: join(dir, "push-vapid.json"),
    });
    const secondVapid = readPushVapidConfig({
      YACHT_PUSH_VAPID_FILE: join(dir, "push-vapid.json"),
    });
    assert.equal(firstVapid?.subject, first.config.applicationOrigin);
    assert.equal(secondVapid?.publicKey, firstVapid?.publicKey);
    assert.equal((await stat(join(dir, "push.key"))).mode & 0o777, 0o600);
    assert.equal((await stat(join(dir, "push-vapid.json"))).mode & 0o777, 0o600);
    assert.equal((await stat(join(dir, "enrollment.code"))).mode & 0o777, 0o600);
    const env = await installationEnvironment(dir, first.config.applicationOrigin);
    assert.equal(env.YACHT_MODEL_CONFIG_FILE, join(first.directory, "patch-model.json"));
    assert.equal(env.YACHT_ENVIRONMENT, "private");
    assert.equal(env.YACHT_DATABASE_PATH, join(first.directory, "household.sqlite"));
    assert.equal(env.YACHT_PUSH_KEY_FILE, join(first.directory, "push.key"));
    assert.equal(env.YACHT_PUSH_VAPID_FILE, join(first.directory, "push-vapid.json"));
    assert.equal(env.YACHT_LOCAL_FIXTURE_KEY, undefined);
    assert.equal(env.YACHT_MODEL_API_KEY_FILE, undefined);
    await assert.rejects(
      provisionInstallation(dir, "https://different.localhost:1355"),
      /origin cannot change/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("local launch strips operator model, provider and test environment inheritance", () => {
  assert.deepEqual(
    cleanOperatorEnvironment({
      PATH: "/bin",
      YACHT_MODEL_API_KEY_FILE: "/private/key",
      YACHT_LOCAL_FIXTURE_KEY: "/test/key",
    }),
    { PATH: "/bin" },
  );
});

test("local installation refuses insecure origins and exposed key permissions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yacht-private-installation-"));
  try {
    await assert.rejects(provisionInstallation(dir, "http://localhost:3000"), /HTTPS localhost/);
    await provisionInstallation(dir, "https://yacht-live.localhost:1355");
    await chmod(join(dir, "provider.key"), 0o644);
    await assert.rejects(
      provisionInstallation(dir, "https://yacht-live.localhost:1355"),
      /permissions/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("operator VAPID contact can change explicitly without rotating the subscription identity", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yacht-private-installation-vapid-"));
  try {
    const origin = "https://yacht-live.localhost:1355";
    await assert.rejects(provisionInstallation(dir, origin, "not-a-contact"), /VAPID subject/);
    await provisionInstallation(dir, origin, "mailto:notifications@example.test");
    const vapidPath = join(dir, "push-vapid.json");
    const before = readPushVapidConfig({ YACHT_PUSH_VAPID_FILE: vapidPath });
    await provisionInstallation(dir, origin, "mailto:changed@example.test");
    const after = readPushVapidConfig({ YACHT_PUSH_VAPID_FILE: vapidPath });
    assert.equal(before?.subject, "mailto:notifications@example.test");
    assert.equal(after?.subject, "mailto:changed@example.test");
    assert.equal(after?.privateKey, before?.privateKey);
    await provisionInstallation(dir, origin);
    assert.deepEqual(readPushVapidConfig({ YACHT_PUSH_VAPID_FILE: vapidPath }), after);
    assert.equal(after?.publicKey, before?.publicKey);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("launcher locks distinguish a matching live process from an unrelated reused PID", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yacht-launcher-lock-"));
  const launcher = join(directory, "launcher.mjs");
  await writeFile(launcher, "synthetic launcher fixture\n", { mode: 0o600 });
  const inspector = {
    kill(pid) {
      if (pid === 404) throw Object.assign(new Error("gone"), { code: "ESRCH" });
    },
    command(pid) {
      if (pid === 303) throw Object.assign(new Error("gone"), { status: 1 });
      return pid === 202 ? `node ${launcher}` : "node /tmp/unrelated.mjs";
    },
  };
  try {
    assert.equal(isInstallationLauncherRunning(101, launcher, inspector), false);
    assert.equal(isInstallationLauncherRunning(202, launcher, inspector), true);
    assert.equal(isInstallationLauncherRunning(303, launcher, inspector), false);
    assert.equal(isInstallationLauncherRunning(404, launcher, inspector), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
