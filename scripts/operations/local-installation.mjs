import { randomBytes, randomUUID, generateKeyPairSync } from "node:crypto";
import { mkdir, realpath, readFile, writeFile, stat, lstat, rename, rm } from "node:fs/promises";
import { join, relative, isAbsolute, sep, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import webPush from "web-push";

export const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

export async function privateDirectory(requested) {
  if (!isAbsolute(requested)) throw new Error("Installation directory must be absolute.");
  await mkdir(requested, { recursive: true, mode: 0o700 });
  const directory = await realpath(requested);
  const root = await realpath(repositoryRoot);
  const location = relative(root, directory);
  if (!(location.startsWith(`..${sep}`) || isAbsolute(location)))
    throw new Error("Installation data must stay outside the repository.");
  if ((await stat(directory)).mode & 0o077)
    throw new Error("Installation directory must have owner-only permissions (0700).");
  return directory;
}

async function createOnce(path, content) {
  try {
    await writeFile(path, typeof content === "function" ? content() : content, {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const existing = await lstat(path);
    if (!existing.isFile() || existing.mode & 0o077)
      throw new Error("Private configuration permissions are invalid.");
  }
}

/** Provision once, never rotate keys or erase data on restart. */
function vapidSubject(value, origin) {
  if (value === undefined || value === null || value === "") return origin;
  if (
    typeof value !== "string" ||
    value.trim() !== value ||
    value.length > 512 ||
    [...value].some(
      (character) => character.codePointAt(0) < 32 || character.codePointAt(0) === 127,
    )
  )
    throw new Error("VAPID subject must be an HTTPS URL or an operator-provided mailto contact.");
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("VAPID subject must be an HTTPS URL or an operator-provided mailto contact.");
  }
  if (
    !["https:", "mailto:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    (parsed.protocol === "mailto:" && !parsed.pathname)
  )
    throw new Error("VAPID subject must be an HTTPS URL or an operator-provided mailto contact.");
  return value;
}

export async function provisionInstallation(directory, origin, operatorVapidSubject) {
  directory = await privateDirectory(directory);
  const url = new URL(origin);
  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".localhost") ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Local production requires a Portless HTTPS localhost origin.");
  const configPath = join(directory, "installation.json");
  let config;
  try {
    config = JSON.parse(await readFile(configPath, "utf8"));
    if (config.applicationOrigin !== url.origin)
      throw new Error("Existing installation origin cannot change silently.");
    if (
      config.version !== 1 ||
      [config.householdId, config.ownerSubject, config.accessAudience].some(
        (value) => typeof value !== "string" || !/^[a-f0-9-]{36}$/.test(value),
      )
    )
      throw new Error("Existing installation configuration is invalid.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    config = {
      version: 1,
      applicationOrigin: url.origin,
      householdId: randomUUID(),
      ownerSubject: randomUUID(),
      accessAudience: randomUUID(),
    };
    await createOnce(configPath, JSON.stringify(config, null, 2) + "\n");
  }
  for (const name of ["provider.key", "backup.key"])
    await createOnce(join(directory, name), randomBytes(32).toString("base64") + "\n");
  await createOnce(join(directory, "push.key"), randomBytes(32).toString("base64") + "\n");
  await createOnce(
    join(directory, "push-vapid.json"),
    () =>
      JSON.stringify({
        subject: vapidSubject(operatorVapidSubject, config.applicationOrigin),
        ...webPush.generateVAPIDKeys(),
      }) + "\n",
  );
  // Contact metadata may be deliberately updated without rotating the identity
  // used by existing browser subscriptions.
  if (operatorVapidSubject) {
    const path = join(directory, "push-vapid.json");
    const existing = JSON.parse(await readFile(path, "utf8"));
    const subject = vapidSubject(operatorVapidSubject, config.applicationOrigin);
    if (existing.subject !== subject) {
      if (
        Object.keys(existing).sort().join(",") !== "privateKey,publicKey,subject" ||
        typeof existing.publicKey !== "string" ||
        typeof existing.privateKey !== "string"
      )
        throw new Error("Private push configuration is invalid.");
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify({ ...existing, subject }) + "\n", {
          flag: "wx",
          mode: 0o600,
        });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
    }
  }
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  await createOnce(
    join(directory, "identity.jwk.json"),
    JSON.stringify({
      ...privateKey.export({ format: "jwk" }),
      kid: "yacht-local-owner",
      alg: "RS256",
      use: "sig",
    }) + "\n",
  );
  await createOnce(
    join(directory, "enrollment.code"),
    randomBytes(32).toString("base64url") + "\n",
  );
  return { directory, config };
}

export async function installationEnvironment(requested, origin, operatorVapidSubject) {
  const { directory, config } = await provisionInstallation(
    requested,
    origin,
    operatorVapidSubject,
  );
  return {
    NODE_ENV: "production",
    YACHT_ENVIRONMENT: "private",
    YACHT_DATABASE_PATH: join(directory, "household.sqlite"),
    YACHT_APPLICATION_ORIGIN: config.applicationOrigin,
    YACHT_ACCESS_ISSUER: config.applicationOrigin,
    YACHT_ACCESS_AUDIENCE: config.accessAudience,
    YACHT_HOUSEHOLD_ID: config.householdId,
    YACHT_BOOTSTRAP_OWNER_SUBJECT: config.ownerSubject,
    YACHT_LOCAL_AUTH_KEY_FILE: join(directory, "identity.jwk.json"),
    YACHT_LOCAL_AUTH_DATABASE: join(directory, "identity.sqlite"),
    YACHT_LOCAL_AUTH_BOOTSTRAP_FILE: join(directory, "enrollment.code"),
    YACHT_PROVIDER_KEY_FILE: join(directory, "provider.key"),
    YACHT_PUSH_KEY_FILE: join(directory, "push.key"),
    YACHT_PUSH_VAPID_FILE: join(directory, "push-vapid.json"),
    YACHT_OFFLINE_KEY_FILE: join(directory, "offline-signing.json"),
    YACHT_ALPACA_KEY_FILE: join(directory, "alpaca.json"),
    YACHT_MODEL_CONFIG_FILE: join(directory, "patch-model.json"),
  };
}

export function cleanOperatorEnvironment(env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith("YACHT_")));
}

/** PIDs are recycled after reboot; an unrelated process must not own our lock. */
export function isInstallationLauncherRunning(
  pid,
  launcherPath,
  processInspector = {
    kill: (processId, signal) => process.kill(processId, signal),
    command: (processId) =>
      execFileSync("ps", ["-p", String(processId), "-o", "command="], {
        encoding: "utf8",
        timeout: 2000,
        stdio: ["ignore", "pipe", "ignore"],
      }),
  },
) {
  try {
    processInspector.kill(pid, 0);
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
  let command;
  try {
    command = processInspector.command(pid);
  } catch (error) {
    if (error.status === 1) return false; // exited between the existence and identity checks
    throw new Error("Could not verify the installation launcher lock.");
  }
  return command
    .trim()
    .split(/\s+/)
    .slice(1)
    .some((argument) => resolve(argument) === resolve(launcherPath));
}
