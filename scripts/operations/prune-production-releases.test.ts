import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  readdir,
  symlink,
  utimes,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pruneProductionReleases } from "./prune-production-releases.mjs";

test("retention preserves current, latest rollback, private data and non-release directories", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yacht-release-retention-"));
  try {
    const root = join(directory, "releases");
    await mkdir(root);
    const names = [
      "11111111-1111-1111-1111-111111111111",
      "22222222-2222-2222-2222-222222222222",
      "33333333-3333-3333-3333-333333333333",
    ];
    for (const [index, name] of names.entries()) {
      await mkdir(join(root, name));
      await writeFile(join(root, name, "generated.js"), "generated");
      await utimes(join(root, name), index + 1, index + 1);
    }
    await writeFile(join(directory, "household.sqlite"), "synthetic retained data");
    await mkdir(join(root, "operator-files"));
    await symlink(
      join(directory, "operator-data"),
      join(root, "44444444-4444-4444-4444-444444444444"),
    );
    // The current release must survive even when its timestamp is oldest.
    assert.equal(await pruneProductionReleases(directory, join(root, names[0])), 1);
    assert.deepEqual(
      (await readdir(root)).sort(),
      [names[0], names[2], "44444444-4444-4444-4444-444444444444", "operator-files"].sort(),
    );
    assert.equal(
      await readFile(join(directory, "household.sqlite"), "utf8"),
      "synthetic retained data",
    );
    assert.equal(await pruneProductionReleases(directory, join(root, names[0])), 0);
    await assert.rejects(pruneProductionReleases(directory, directory), /outside/);
    await assert.rejects(
      pruneProductionReleases(directory, join(root, "44444444-4444-4444-4444-444444444444")),
      /regular directory/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
