import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { readModelConfig } from "../../packages/http/model-config.ts";
import { createPatchDurableRuntime } from "../../packages/agent/pi-durable-runtime.ts";
import { parseDurableChatStream } from "../../packages/agent/chat-stream.ts";
import {
  projectSemanticText,
  projectSemanticSpeech,
} from "../../packages/agent/semantic-tokens.ts";

// An explicit operator invocation only. CI never reads credentials or starts inference.
const args = process.argv.slice(2);
const configFlag = args.indexOf("--model-config-file");
const outputFlag = args.indexOf("--output");
if (!args.includes("--allow-configured-model") || configFlag < 0 || !args[configFlag + 1])
  throw new Error(
    "Use --allow-configured-model --model-config-file <private configuration> for synthetic inference.",
  );
const model = readModelConfig({ YACHT_MODEL_CONFIG_FILE: resolve(args[configFlag + 1]) });
if (!model) throw new Error("A configured model is needed for this check.");
const question =
  "Read the detailed saved-plan summary. How much can I spend before the next payday? Answer only that question.";
const report = [
  "This is an independent synthetic household report. All amounts and records below are fictional.",
  "Current saved plan, as of 2026-10-12: available spending is USD 1250.25 for October 12 through October 14, 2026.",
  "Bills of USD 650.00 and protected reserves of USD 4000.00 are already excluded from available spending. Do not subtract them again.",
  ...Array.from(
    { length: 100 },
    (_, index) =>
      `Historical example ${index + 1}: a fictional prior-period activity record shows USD ${10 + index}.00. These records are not current spending capacity, unpaid bills or new income. Other household goals and historical reports do not change the verified current-period amount.`,
  ),
  "Next expected payday is 2026-10-15. The expected USD 2200.00 deposit is not received cash and must not be added to the current available spending.",
  "For the current-period spending question, the relevant confirmed figure remains USD 1250.25, based on the saved plan dated 2026-10-12. No write or transfer is requested.",
].join("\n");
const originalFetch = globalThis.fetch;
const transport: { status?: number; failed?: boolean }[] = [];
globalThis.fetch = async (input, init) => {
  try {
    const response = await originalFetch(input, init);
    transport.push({ status: response.status });
    return response;
  } catch {
    transport.push({ failed: true });
    throw new Error("Synthetic model transport failed.");
  }
};
const directory = mkdtempSync(join(tmpdir(), "yacht-synthetic-summary-"));
let summaryReads = 0;
const started = Date.now();
const runtime = createPatchDurableRuntime({
  databasePath: join(directory, "synthetic.sqlite"),
  applicationOrigin: "https://yacht-summary.synthetic.test",
  readModelConfig: () => model,
  authorize: async () => ({
    token: "synthetic-summary-only",
    householdId: "synthetic-summary-household",
    identity: { issuer: "https://synthetic.test", subject: "synthetic-summary-reader" },
  }),
  readFact: async (_auth, intent) => {
    if (intent === "summary") summaryReads++;
    return {
      text:
        intent === "summary"
          ? report
          : "Synthetic snapshot dated 2026-10-12. The detailed current available-spending figure and its period are in read_saved_plan with intent summary. Expected payday is 2026-10-15; expected pay is not received cash.",
      source: { kind: "saved-plan", asOf: "2026-10-12", setupRevision: 1 },
    };
  },
});
try {
  console.log(
    JSON.stringify({
      phase: "summarizing",
      inputCharacters: report.length,
      privateFinancialData: false,
    }),
  );
  const response = await runtime.handle(
    new Request("https://yacht-summary.synthetic.test/api/assistant/chat", {
      method: "POST",
      headers: {
        origin: "https://yacht-summary.synthetic.test",
        "content-type": "application/json",
        "cf-access-jwt-assertion": "synthetic-summary-only",
      },
      body: JSON.stringify({ input: question, requestId: randomUUID() }),
    }),
  );
  console.log(JSON.stringify({ phase: "harness-response", status: response.status }));
  if (!response.ok) throw new Error("The synthetic harness request could not start.");
  let raw = "";
  for await (const part of parseDurableChatStream(response.body)) raw += part;
  const answer = projectSemanticText(raw);
  const spoken = projectSemanticSpeech(raw);
  const words = spoken.trim().split(/\s+/).length;
  const checks = {
    longReportReadThroughTool: summaryReads > 0,
    exactAvailableSpending: /1,?250\.25/.test(answer),
    concise: words <= 80,
    noRawControlSyntax: !/\[\[|tool_call|sourceRevisions|one useful next step/i.test(
      answer + spoken,
    ),
    noHistoricalDump: !/Historical example/i.test(answer),
    noExpectedIncomeAsCash: !/3,?450\.25/.test(answer),
  };
  const result = {
    kind: "synthetic-patch-summary",
    question,
    inputCharacters: report.length,
    answer,
    spoken,
    spokenWords: words,
    elapsedMs: Date.now() - started,
    checks,
    pass: Object.values(checks).every(Boolean),
  };
  if (outputFlag >= 0 && args[outputFlag + 1])
    writeFileSync(resolve(args[outputFlag + 1]), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result));
  if (!result.pass) process.exitCode = 1;
} catch {
  // Provider errors can contain operator details; retain only a safe failure status.
  console.error(JSON.stringify({ phase: "failed", transport, elapsedMs: Date.now() - started }));
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  await runtime.close();
  rmSync(directory, { recursive: true, force: true });
}
