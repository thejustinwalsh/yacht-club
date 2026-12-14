import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { promisify } from "node:util";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { readOfflineSigningConfig } from "../../packages/server/offline-signing-config.ts";

const run = promisify(execFile);
const script = new URL("./create-offline-key.mjs", import.meta.url).pathname;

test("creates a private external config accepted by the runtime loader", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-offline-key-cli-"));
  const path = join(directory, "offline-signing.json");
  try {
    const result = await run(process.execPath, [script, path], { encoding: "utf8" });
    assert.match(result.stdout, /Created offline signing key configuration/);
    const mode = statSync(path).mode & 0o777;
    assert.equal(mode, 0o600);
    const raw = readFileSync(path, "utf8");
    assert.doesNotMatch(result.stdout, /privateKey|bindingKey/);
    assert.match(raw, /"keyId":\s*"[A-Za-z0-9_-]{1,64}"/);
    const loaded = await readOfflineSigningConfig(path);
    assert.match(loaded.keyId, /^[A-Za-z0-9_-]{1,64}$/);
    assert.equal(loaded.publicKey.kty, "EC");
    assert.equal(loaded.publicKey.crv, "P-256");
    await assert.rejects(run(process.execPath, [script, path]), /already exists|EEXIST/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("refuses relative and repository paths without creating files", async () => {
  const repositoryPath = join(process.cwd(), ".tmp-offline-signing-test.json");
  try {
    rmSync(repositoryPath, { force: true });
    await assert.rejects(
      run(process.execPath, [script, repositoryPath]),
      /outside the application directory/,
    );
    await assert.rejects(run(process.execPath, [script, "relative-offline-key.json"]), /absolute/);
    assert.equal(existsSync(repositoryPath), false);
  } finally {
    rmSync(repositoryPath, { force: true });
  }
});

test("refuses a repository path reached through a symlinked parent", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-offline-key-link-"));
  const alias = join(directory, "repo-alias");
  const target = join(alias, ".tmp-offline-signing-link-test.json");
  try {
    symlinkSync(process.cwd(), alias, "dir");
    await assert.rejects(
      run(process.execPath, [script, target]),
      /outside the application directory/,
    );
    assert.equal(existsSync(join(process.cwd(), ".tmp-offline-signing-link-test.json")), false);
  } finally {
    rmSync(join(process.cwd(), ".tmp-offline-signing-link-test.json"), { force: true });
    rmSync(directory, { recursive: true, force: true });
  }
});

test("loader rejects a generated key after permissions are widened", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-offline-key-mode-"));
  const path = join(directory, "offline-signing.json");
  try {
    await run(process.execPath, [script, path]);
    chmodSync(path, 0o644);
    await assert.rejects(readOfflineSigningConfig(path), /private mounted/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
