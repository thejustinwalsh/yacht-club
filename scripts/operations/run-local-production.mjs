#!/usr/bin/env node
import { cp, mkdir, readdir, realpath, symlink, writeFile, stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import {
  repositoryRoot,
  provisionInstallation,
  cleanOperatorEnvironment,
  isInstallationLauncherRunning,
} from "./local-installation.mjs";
import { pruneProductionReleases } from "./prune-production-releases.mjs";

const args = process.argv.slice(2);
const buildOnly = args.includes("--build-only");
const reuseBuild = args.includes("--start-existing");
if (buildOnly && reuseBuild) throw new Error("Choose build-only or start-existing.");
const directory =
  args.find((value) => !value.startsWith("--")) ??
  join(homedir(), ".local", "share", "yacht-club", "local-live");
const name = "yacht-club-live";
const portless = join(repositoryRoot, "node_modules", ".bin", "portless");
const origin = execFileSync(portless, ["get", name], { encoding: "utf8" }).trim();
const installation = await provisionInstallation(
  directory,
  origin,
  process.env.YACHT_PUSH_VAPID_SUBJECT,
);
const lockPath = join(installation.directory, "launcher.pid");
try {
  const pid = Number(readFileSync(lockPath, "utf8"));
  if (!Number.isSafeInteger(pid) || pid < 1)
    throw new Error("Invalid installation lock; inspect it before continuing.");
  if (
    isInstallationLauncherRunning(
      pid,
      join(repositoryRoot, "scripts/operations/run-local-production.mjs"),
    )
  )
    throw new Error("This household launcher is already running. Stop it before updating.");
  unlinkSync(lockPath);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
writeFileSync(lockPath, `${process.pid}\n`, { flag: "wx", mode: 0o600 });
process.once("exit", () => {
  try {
    unlinkSync(lockPath);
  } catch {}
});
const release = reuseBuild
  ? JSON.parse(readFileSync(join(installation.directory, "current-release.json"), "utf8")).release
  : join(installation.directory, "releases", randomUUID());
if (!reuseBuild) {
  await mkdir(release, { recursive: true, mode: 0o700 });
  // Only application source enters the build; never copy operator directories, databases or keys.
  for (const item of [
    "app",
    "packages",
    "public",
    "scripts",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "vite.config.ts",
    "vite.worker.config.ts",
    "vite.offline.config.ts",
    "tsconfig.json",
    "next.config.ts",
  ])
    await cp(join(repositoryRoot, item), join(release, item), {
      recursive: true,
      mode: constants.COPYFILE_FICLONE,
    });
  await mkdir(join(release, "node_modules"));
  const dependencyRoot = await realpath(join(repositoryRoot, "node_modules"));
  // Shared pinned dependencies; build/Vite caches belong to this release, never the active dev server.
  for (const item of await readdir(dependencyRoot)) {
    if (item === ".vite" || item.startsWith(".vite-")) continue;
    await symlink(join(dependencyRoot, item), join(release, "node_modules", item));
  }
}
const env = cleanOperatorEnvironment(process.env);
env.YACHT_ENVIRONMENT = "private";
// pnpm 11 defaults to installing when a copied workspace's paths differ. This
// release deliberately reuses installed pinned dependencies; never let a build
// reify the shared dependency store underneath another running instance.
env.pnpm_config_verify_deps_before_run = "";

async function run(command, args, options = {}) {
  const child = spawn(command, args, { cwd: release, env, stdio: "inherit", ...options });
  const interrupt = () => child.kill("SIGTERM");
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => resolve(code ?? 1));
    });
    if (code !== 0) throw new Error("Local production command did not complete.");
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
  }
}

if (!reuseBuild) {
  console.log(
    "Building a separate production release. Existing development servers remain available.",
  );
  try {
    await run("pnpm", ["run", "build"]);
  } catch (error) {
    await rm(release, { recursive: true, force: true });
    throw error;
  }
  const offlinePath = join(installation.directory, "offline-signing.json");
  try {
    await stat(offlinePath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await run(process.execPath, [
      join(repositoryRoot, "scripts/operations/create-offline-key.mjs"),
      offlinePath,
    ]);
  }
  await writeFile(
    join(installation.directory, "current-release.json"),
    JSON.stringify({ release }) + "\n",
    { mode: 0o600 },
  );
  const removed = await pruneProductionReleases(installation.directory, release);
  if (removed > 0)
    console.log(
      `Removed ${removed} obsolete production releases; retained current and one rollback.`,
    );
}
env.YACHT_LOCAL_INSTALLATION_DIRECTORY = installation.directory;
console.log(`Local production: ${origin}`);
console.log("Your persistent data is outside the repository. Stopping the server preserves it.");
if (!buildOnly)
  await run(portless, [
    "--name",
    name,
    process.execPath,
    join(repositoryRoot, "scripts/operations/start-local-production.mjs"),
  ]);
