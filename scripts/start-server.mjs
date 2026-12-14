import { join, resolve } from "node:path";
import { startProdServer } from "vinext/server/prod-server";
import { startProductionWorkflows } from "../dist/worker/worker.js";

const root = resolve(import.meta.dirname, "..");
let web, workflows, stopping, startup;
let stoppingRequested = false;
async function stop(code = 0) {
  if (stopping) return stopping;
  stoppingRequested = true;
  stopping = (async () => {
    await startup?.catch(() => {});
    const closed = web
      ? new Promise((resolve) => web.server.close(resolve))
      : Promise.resolve();
    web?.server.closeIdleConnections();
    const deadline = setTimeout(() => web?.server.closeAllConnections(), 30000);
    deadline.unref();
    try {
      await workflows?.stop();
      await closed;
      const closeApplicationRuntime = globalThis[Symbol.for("yacht-club.application-runtime.close")];
      if (typeof closeApplicationRuntime === "function")
        await closeApplicationRuntime();
    } finally {
      clearTimeout(deadline);
      process.exitCode = code;
    }
  })();
  return stopping;
}
process.once("SIGTERM", () => {
  void stop();
});
process.once("SIGINT", () => {
  void stop();
});
startup = (async () => {
  workflows = await startProductionWorkflows(process.env);
  if (stoppingRequested) return;
  web = await startProdServer({
    port: Number(process.env.PORT ?? 3000),
    host: process.env.HOST ?? "0.0.0.0",
    outDir: join(root, "dist"),
  });
})();
try {
  await startup;
} catch {
  console.error(
    "Yacht Club could not start. Check server configuration and persistent storage.",
  );
  await stop(1);
}
