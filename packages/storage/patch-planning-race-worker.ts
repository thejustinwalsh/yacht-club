import { parentPort, workerData } from "node:worker_threads";
import { openStorage } from "./index.ts";

if (!parentPort) throw new Error("Patch planning race worker requires a parent port.");
const input = workerData as Readonly<{ path: string; workerId: string }>;
const storage = openStorage({ path: input.path });
parentPort.postMessage({ ready: true });
parentPort.once("message", (message: unknown) => {
  if (message !== "decide") throw new Error("Unexpected patch planning race signal.");
  try {
    const result = storage.patchPlanning().decideProposal({
      householdId: "household-a",
      proposalId: "proposal-race",
      requestId: `race-request-${input.workerId}`,
      decision: "apply",
      reviewer: { issuer: "https://access.example.test", subject: `reviewer-${input.workerId}` },
      decidedAt: "2026-10-12T12:02:00.000Z",
      expectedSourceRevisions: { goalPolicy: 3, householdStrategy: 8, setup: 4 },
      apply: () => ({ appliedBy: input.workerId }),
    });
    parentPort!.postMessage({ status: result.proposal.status, result: result.result });
  } catch (error) {
    parentPort!.postMessage({ error: error instanceof Error ? error.name : "UnknownError" });
  } finally {
    storage.close();
  }
});
