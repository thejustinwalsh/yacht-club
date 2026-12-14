import { readdir, lstat, rm } from "node:fs/promises";
import { join, resolve, dirname, basename } from "node:path";

const releaseName = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

/** Prunes generated builds only; installation data and the current release stay outside removal. */
export async function pruneProductionReleases(directory, activeRelease) {
  const root = resolve(directory, "releases");
  const active = resolve(activeRelease);
  if (dirname(active) !== root || !releaseName.test(basename(active)))
    throw new Error("Current production release is outside the generated release directory.");
  const activeInfo = await lstat(active);
  if (!activeInfo.isDirectory() || activeInfo.isSymbolicLink())
    throw new Error("Current production release must be a regular directory.");
  const releases = [];
  for (const name of await readdir(root)) {
    if (!releaseName.test(name)) continue;
    const path = join(root, name);
    const info = await lstat(path);
    if (info.isDirectory() && !info.isSymbolicLink())
      releases.push({ path, modified: info.mtimeMs });
  }
  releases.sort((a, b) => b.modified - a.modified);
  const previous = releases.find(({ path }) => path !== active)?.path;
  let removed = 0;
  for (const { path } of releases) {
    if (path === active || path === previous) continue;
    await rm(path, { recursive: true });
    removed++;
  }
  return removed;
}
