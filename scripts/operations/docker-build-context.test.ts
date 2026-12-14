import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("every local Dockerfile COPY source exists and is re-included from the build context", () => {
  const dockerfile = readFileSync(join(root, "Dockerfile"), "utf8");
  const ignoreRules = readFileSync(join(root, ".dockerignore"), "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("!"));
  const included = new Set(ignoreRules.map((rule) => rule.slice(1).replace(/\/$/, "")));
  const localSources = dockerfile
    .split(/\r?\n/)
    .filter((line) => /^COPY\s/.test(line))
    .flatMap((line) => {
      const tokens = line.trim().split(/\s+/).slice(1);
      if (tokens.some((token) => token.startsWith("--from="))) return [];
      const paths = tokens.filter((token) => !token.startsWith("--"));
      return paths.slice(0, -1);
    });

  assert.ok(localSources.length > 0, "Dockerfile should contain local COPY sources");
  for (const source of localSources) {
    const absolute = join(root, source);
    assert.ok(existsSync(absolute), `Dockerfile COPY source is missing: ${source}`);
    const sourcePath = source.replace(/\\/g, "/").replace(/\/$/, "");
    const parts = sourcePath.split("/");
    const ancestors = parts
      .slice(0, -1)
      .map((_, index) => `${parts.slice(0, index + 1).join("/")}/`);
    for (const ancestor of ancestors)
      assert.ok(included.has(ancestor.slice(0, -1)), `${source} has ignored parent ${ancestor}`);

    if (statSync(absolute).isDirectory()) {
      assert.ok(included.has(sourcePath), `${source} is not re-included in .dockerignore`);
      assert.ok(
        included.has(`${sourcePath}/**`),
        `${source} contents are not re-included in .dockerignore`,
      );
    } else {
      assert.ok(included.has(sourcePath), `${source} is not re-included in .dockerignore`);
    }
  }
});
