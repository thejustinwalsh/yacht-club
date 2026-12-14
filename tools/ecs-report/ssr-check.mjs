import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { createWorld } from "koota";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const temporaryModuleDir = await mkdtemp(path.join(here, ".ssr-check-"));
const temporaryCacheDir = await mkdtemp(path.join(tmpdir(), "yacht-ecs-ssr-cache-"));
const wrapperPath = path.join(temporaryModuleDir, "fixture.tsx");
const world = createWorld();
let vite;

try {
  await writeFile(
    wrapperPath,
    `import React from "react";
import { BehaviorScope, useInspection } from "@yacht-club/behaviors/react";
export { SelectionScope, SelectionTarget } from "@yacht-club/behaviors/schema";

function BoundChild() {
  const behavior = useInspection("ssr-target");
  return <output data-selected={behavior.selected} data-pinned={behavior.pinned}>static child</output>;
}

export function SsrFixture({ world }) {
  return <BehaviorScope id="ssr-probe" world={world}><BoundChild /></BehaviorScope>;
}
`,
    "utf8",
  );

  vite = await createServer({
    configFile: false,
    root: repoRoot,
    cacheDir: temporaryCacheDir,
    appType: "custom",
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false },
  });
  // Use the fixture's trait identities, not a second module-loader instance.
  const { SsrFixture, SelectionScope, SelectionTarget } = await vite.ssrLoadModule(wrapperPath);
  assert.deepEqual(
    { scopes: world.query(SelectionScope).length, targets: world.query(SelectionTarget).length },
    { scopes: 0, targets: 0 },
    "fixture world must start empty",
  );
  const { renderToString } = await import("react-dom/server");
  const html = renderToString(React.createElement(SsrFixture, { world }));

  assert.match(html, /static child/);
  assert.match(html, /data-selected="false"/);
  assert.deepEqual(
    { scopes: world.query(SelectionScope).length, targets: world.query(SelectionTarget).length },
    { scopes: 0, targets: 0 },
    "server rendering a bound child must not create Koota entities",
  );
  console.log(
    "SSR behavior acceptance passed: bound child rendered with zero selection scopes or targets.",
  );
} finally {
  if (vite) await vite.close();
  if (world.isInitialized) world.destroy();
  await Promise.all([
    rm(temporaryModuleDir, { recursive: true, force: true }),
    rm(temporaryCacheDir, { recursive: true, force: true }),
  ]);
}
