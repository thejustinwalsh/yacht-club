#!/usr/bin/env node

import { randomBytes, generateKeyPairSync } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

function usage() {
  console.error("Usage: node scripts/operations/create-offline-key.mjs /absolute/path/key.json");
}

function outsideApplication(path, applicationRoot) {
  const location = relative(resolve(applicationRoot), path);
  return location !== "" && (location.startsWith(`..${sep}`) || isAbsolute(location));
}

async function main() {
  const targetArg = process.argv[2];
  if (!targetArg || process.argv.length !== 3) {
    usage();
    process.exitCode = 2;
    return;
  }
  if (!isAbsolute(targetArg)) throw new Error("The offline key path must be absolute.");

  const requestedTarget = resolve(targetArg);
  const target = join(await realpath(dirname(requestedTarget)), basename(requestedTarget));
  const applicationRoot = await realpath(fileURLToPath(new URL("../../", import.meta.url)));
  if (!outsideApplication(target, applicationRoot)) {
    throw new Error("The offline key must be outside the application directory.");
  }

  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privateJwk = privateKey.export({ format: "jwk" });
  const config = JSON.stringify(
    {
      keyId: randomBytes(24).toString("base64url"),
      bindingKey: randomBytes(32).toString("base64"),
      privateKey: privateJwk,
    },
    null,
    2,
  );

  let handle;
  try {
    handle = await open(target, "wx", 0o600);
    await handle.writeFile(`${config}\n`, "utf8");
    await handle.chmod(0o600);
  } finally {
    await handle?.close();
  }
  console.log(`Created offline signing key configuration at ${target}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Unable to create offline signing key.");
  process.exitCode = 1;
});
