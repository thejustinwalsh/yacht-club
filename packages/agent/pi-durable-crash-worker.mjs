import { createModels, fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai";
import { join } from "node:path";
import { createPatchDurableRuntime } from "./pi-durable-runtime.ts";

const directory = process.argv[2];
const models = createModels();
const faux = fauxProvider({ provider: "crash-test", models: [{ id: "stub-model", name: "Stub model" }], tokensPerSecond: 1 });
faux.setResponses([fauxAssistantMessage("A deliberately long synthetic response that remains in flight while the test process is terminated. ".repeat(8))]);
models.setProvider(faux.provider);
const runtime = createPatchDurableRuntime({
  databasePath: join(directory, "app.sqlite"),
  applicationOrigin: "https://yacht.example",
  models,
  readModelConfig: () => ({ baseUrl: "http://stub.invalid/v1", model: "stub-model", apiKey: "synthetic-only" }),
  authorize: async (token) => ({ token, householdId: "synthetic-household", identity: { issuer: "https://access.example", subject: token } }),
  readFact: async () => ({ text: "Synthetic fact.", source: { kind: "saved-plan", asOf: "2026-10-01", setupRevision: 1 } }),
});
const response = await runtime.handle(new Request("https://yacht.example/api/assistant/chat", {
  method: "POST",
  headers: { Origin: "https://yacht.example", "Content-Type": "application/json", "cf-access-jwt-assertion": "user-a" },
  body: JSON.stringify({ input: "Explain my saved plan", requestId: "crash-recovery-turn" }),
}));
if (response.status !== 200) throw new Error(`Expected admitted synthetic request, received ${response.status}`);
process.stdout.write(`${response.headers.get("X-Patch-Conversation-Id")}\n`);
// Intentionally leave the admitted generation running. The parent test SIGKILLs this process.
