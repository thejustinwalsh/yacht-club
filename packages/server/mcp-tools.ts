import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  householdFactToolCatalog,
  type HouseholdFactAnswer,
  type HouseholdFactIntent,
} from "../agent/household-facts.ts";
import { InvalidGoalPolicyError } from "../domain/src/goal-policy.ts";
import { GoalPolicyAuthorizationError } from "./goal-policy-service.ts";
import {
  GoalPolicyRequestConflictError,
  GoalPolicyRevisionConflictError,
} from "../storage/goal-policies.ts";
import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { ProviderTransactionAccessDeniedError } from "./provider-transaction-service.ts";
import {
  ProviderLedgerImportConflictError,
  ProviderLedgerImportFenceError,
  ProviderLedgerImportMalformedError,
} from "../storage/provider-ledger-import.ts";
import {
  ProviderStagedTransactionsAccountNotFoundError,
  ProviderStagedTransactionsConflictError,
  ProviderStagedTransactionsCursorError,
  ProviderStagedTransactionsMalformedError,
  ProviderStagedTransactionsSnapshotNotFoundError,
} from "../storage/provider-staged-transactions.ts";

export type YachtMcpToolsOptions = Readonly<{
  readPlan: (intent: HouseholdFactIntent) => Promise<HouseholdFactAnswer>;
  readGoalPolicy?: () => unknown | Promise<unknown>;
  saveGoalPolicy?: (input: unknown) => unknown | Promise<unknown>;
  listProviderTransactions?: (input: unknown) => unknown | Promise<unknown>;
  commitProviderTransactions?: (input: unknown) => unknown | Promise<unknown>;
}>;

const inputSchema = z.object({ intent: z.enum(householdFactToolCatalog.intents) }).strict();
const outputSchema = z.object({
  text: z.string(),
  source: z.union([
    z.object({
      kind: z.literal("saved-month-end-review"),
      month: z.string().nullable(),
      revision: z.number().int().nullable(),
      createdAt: z.string().nullable(),
      evidence: z.array(
        z.object({
          category: z.string(),
          sourceId: z.string(),
          revision: z.number().int(),
          provenance: z.string(),
        }),
      ),
      coverage: z.record(z.string(), z.enum(["complete", "incomplete"])).nullable(),
      reconciliationFlags: z.array(z.object({ id: z.string(), resolved: z.boolean() })),
      unavailableReasons: z.array(z.string()),
    }),
    z.object({
      kind: z.literal("saved-plan"),
      asOf: z.string().nullable(),
      setupRevision: z.number().int().nullable(),
    }),
    z.object({
      kind: z.literal("household-strategy"),
      strategyRevision: z.number().int().nullable(),
    }),
    z.object({
      kind: z.literal("household-credit-card-plan"),
      strategyRevision: z.number().int(),
      statements: z.array(
        z.object({
          accountId: z.string(),
          statementRevision: z.number().int().nullable(),
        }),
      ),
    }),
    z.object({
      kind: z.literal("saved-investment-coverage"),
      strategyRevision: z.number().int().nullable(),
      mortgageStatementRevision: z.number().int().nullable(),
      goalRevision: z.number().int().nullable(),
      evaluatedAt: z.string().nullable(),
      saleOn: z.string().nullable(),
      quoteObservations: z.array(
        z.object({
          observedAt: z.string(),
          metadataRevision: z.number().int(),
          taxAssumptionsRevision: z.number().int(),
          ruleRevision: z.number().int().nullable(),
        }),
      ),
    }),
    z.object({
      kind: z.literal("saved-investment-signals"),
      evaluatedAt: z.string().nullable(),
      rules: z.array(
        z.object({
          ruleId: z.string(),
          ruleRevision: z.number().int(),
          lotId: z.string(),
          quoteId: z.string().nullable(),
          status: z.enum(["met", "not-met", "stale", "unavailable"]),
        }),
      ),
    }),
  ]),
});

const moneySchema = z
  .object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    minor: z
      .string()
      .regex(/^(?:0|[1-9]\d*)$/)
      .max(80),
  })
  .strict();
const goalSchema = z
  .object({
    id: z.string().min(1).max(128),
    label: z.string().min(1).max(512),
    target: moneySchema,
    targetOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    priority: z.number().int().min(1),
    source: z.string().min(1).max(512),
  })
  .strict();
const reserveSchema = z
  .object({
    id: z.string().min(1).max(128),
    label: z.string().min(1).max(512),
    minimum: moneySchema,
    target: moneySchema.nullable(),
    source: z.string().min(1).max(512),
  })
  .strict();
const coverageInputSchema = z
  .object({
    goalId: z.string().min(1).max(128),
    alreadyAllocatedToGoal: moneySchema.nullable(),
    protectedReserveShortfall: moneySchema.nullable(),
    allocationSource: z.string().min(1).max(512),
    reserveSource: z.string().min(1).max(512),
  })
  .strict();
const saveGoalPolicyInputSchema = z
  .object({
    asOfOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    coverageInputs: z.array(coverageInputSchema).max(32),
    expectedRevision: z.number().int().nonnegative(),
    goals: z.array(goalSchema).max(32),
    requestId: z.string().min(1).max(128),
    reserves: z.array(reserveSchema).max(16),
  })
  .strict();
const saveGoalPolicySchema = saveGoalPolicyInputSchema;
const emptySchema = z.object({}).strict();

const providerIdSchema = (max = 256) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim() === value)
    .refine((value) =>
      Array.from(value).every(
        (character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127,
      ),
    );
const providerCursorSchema = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^[A-Za-z0-9_-]+$/);
const providerReplacementQuerySchema = z
  .string()
  .max(120)
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value));
const providerListInputSchema = z
  .object({
    localConnectionId: providerIdSchema(128),
    providerConnectionId: providerIdSchema(),
    providerAccountId: providerIdSchema(),
    snapshotId: providerIdSchema(128).optional(),
    cursor: providerCursorSchema.optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
    replacementQuery: providerReplacementQuerySchema.optional(),
  })
  .strict();
const providerClassifications = [
  "purchase",
  "refund",
  "income",
  "paycheck",
  "transfer",
  "card-repayment",
] as const;
const providerReplacementCandidateSchema = z
  .object({
    sourceId: z.string().min(1),
    providerTransactionId: z.string().min(1),
    description: z.string(),
    postedAt: z.string(),
    amount: z
      .object({
        currency: z.string().regex(/^[A-Z]{3}$/),
        minor: z
          .string()
          .regex(/^-?(?:0|[1-9]\d*)$/)
          .max(80),
      })
      .strict(),
    classification: z.enum(providerClassifications),
    postingStatus: z.enum(["pending", "posted"]),
  })
  .strict();
const providerListOutputSchema = z
  .object({
    transactions: z.array(z.object({ matchReviewRequired: z.boolean() }).passthrough()).max(100),
    replacementCandidates: z.array(providerReplacementCandidateSchema).max(50).optional(),
    replacementCandidatesTruncated: z.boolean(),
  })
  .passthrough();
const providerApprovalSchema = z
  .object({
    providerTransactionId: providerIdSchema(),
    revision: z.number().int().min(1),
    classification: z.enum(providerClassifications),
    replacesSourceId: providerIdSchema().optional(),
    confirmedSeparateEntry: z.literal(true).optional(),
  })
  .strict()
  .refine(
    (approval) =>
      !(approval.confirmedSeparateEntry === true && approval.replacesSourceId !== undefined),
    { message: "Separate-entry confirmation cannot include a replacement source." },
  );
const providerCommitInputSchema = z
  .object({
    localConnectionId: providerIdSchema(128),
    providerConnectionId: providerIdSchema(),
    providerAccountId: providerIdSchema(),
    snapshotId: providerIdSchema(128),
    mappingRevision: z.number().int().min(1),
    requestId: providerIdSchema(128),
    approvals: z.array(providerApprovalSchema).min(1).max(100),
  })
  .strict()
  .refine(
    (input) =>
      new Set(input.approvals.map((item) => `${item.providerTransactionId}\u0000${item.revision}`))
        .size === input.approvals.length,
    { message: "Provider transaction approvals must be unique." },
  );

function errorResult(text: string) {
  return {
    content: [{ type: "text" as const, text }],
    isError: true,
  };
}

function objectResult(value: unknown, unavailableMessage: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(unavailableMessage);
  return value as Record<string, unknown>;
}

function goalPolicyError(error: unknown): string {
  if (
    error instanceof GoalPolicyRequestConflictError ||
    error instanceof GoalPolicyRevisionConflictError
  )
    return "The saved goal policy changed. Read the current policy and reconcile the revision before retrying.";
  if (
    error instanceof GoalPolicyAuthorizationError ||
    error instanceof AgentWriteAuthorizationError
  )
    return "The authorized agent cannot change this goal policy.";
  if (
    error instanceof InvalidGoalPolicyError ||
    error instanceof TypeError ||
    error instanceof RangeError ||
    error instanceof z.ZodError
  )
    return "The goal policy input is invalid.";
  return "The goal policy write outcome is uncertain. Retry with the same request ID.";
}

function goalPolicyReadError(error: unknown): string {
  if (error instanceof GoalPolicyAuthorizationError)
    return "The authorized agent cannot read this goal policy.";
  return "Saved goal policy is temporarily unavailable.";
}

function providerTransactionError(error: unknown, operation: "list" | "commit"): string {
  if (
    error instanceof AgentWriteAuthorizationError ||
    error instanceof ProviderTransactionAccessDeniedError
  )
    return "Agent access denied.";
  if (
    error instanceof ProviderLedgerImportConflictError ||
    error instanceof ProviderLedgerImportFenceError ||
    error instanceof ProviderStagedTransactionsConflictError ||
    error instanceof ProviderStagedTransactionsCursorError
  )
    return "Import evidence changed. Read the current staging and reconcile before retrying.";
  if (
    error instanceof ProviderStagedTransactionsAccountNotFoundError ||
    error instanceof ProviderStagedTransactionsSnapshotNotFoundError
  )
    return "Staged provider records were not found.";
  if (
    error instanceof TypeError ||
    error instanceof RangeError ||
    error instanceof z.ZodError ||
    error instanceof ProviderLedgerImportMalformedError
  )
    return "The import request is invalid.";
  if (error instanceof ProviderStagedTransactionsMalformedError)
    return "Provider transaction staging could not be read.";
  return operation === "commit"
    ? "Import service unavailable. Retry unchanged requests with the same request ID."
    : "Staged provider transactions are temporarily unavailable.";
}

/** Creates a fresh, transport-free MCP server for one authorized request scope. */
export function createYachtMcpServer(options: YachtMcpToolsOptions): McpServer {
  const server = new McpServer({ name: "yacht-club", version: "0.1.0" });
  server.registerTool(
    householdFactToolCatalog.name,
    {
      title: "Read saved plan",
      description: householdFactToolCatalog.description,
      inputSchema,
      outputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ intent }, context) => {
      const signal = context.mcpReq.signal;
      if (signal.aborted) return errorResult("The saved plan request was cancelled.");
      try {
        const answer = await options.readPlan(intent);
        if (signal.aborted) return errorResult("The saved plan request was cancelled.");
        return {
          content: [{ type: "text" as const, text: answer.text }],
          structuredContent: answer,
        };
      } catch {
        return errorResult("Saved plan facts are temporarily unavailable.");
      }
    },
  );
  if (options.readGoalPolicy) {
    server.registerTool(
      "read_goal_policy",
      {
        title: "Read goal policy",
        description:
          "Read the current authorized household goal policy. This is saved policy state, not a money transfer or live market result.",
        inputSchema: emptySchema,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (_input, context) => {
        if (context.mcpReq.signal.aborted)
          return errorResult("The goal policy request was cancelled.");
        try {
          const result = objectResult(await options.readGoalPolicy!(), "Goal policy unavailable.");
          return {
            content: [{ type: "text" as const, text: "Current saved goal policy." }],
            structuredContent: result,
          };
        } catch (error) {
          return errorResult(goalPolicyReadError(error));
        }
      },
    );
  }
  if (options.saveGoalPolicy) {
    server.registerTool(
      "save_goal_policy",
      {
        title: "Save goal policy",
        description:
          "Save an authorized household goal policy after reading the current revision. Include a stable requestId for safe retries; conflicts require reconciliation. This changes policy state only and never transfers money.",
        inputSchema: saveGoalPolicySchema,
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (input, context) => {
        if (context.mcpReq.signal.aborted)
          return errorResult("The goal policy request was cancelled.");
        try {
          const result = objectResult(
            await options.saveGoalPolicy!(input),
            "Goal policy unavailable.",
          );
          return {
            content: [{ type: "text" as const, text: "Goal policy saved." }],
            structuredContent: result,
          };
        } catch (error) {
          return errorResult(goalPolicyError(error));
        }
      },
    );
  }
  if (options.listProviderTransactions) {
    server.registerTool(
      "list_staged_transactions",
      {
        title: "List staged transactions",
        description:
          "List bounded evidence for already-staged provider transactions. Provider IDs remain opaque and provider credentials are never exposed.",
        inputSchema: providerListInputSchema,
        outputSchema: providerListOutputSchema,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (input, context) => {
        if (context.mcpReq.signal.aborted)
          return errorResult("The provider transaction request was cancelled.");
        try {
          const value = await options.listProviderTransactions!(input);
          if (context.mcpReq.signal.aborted)
            return errorResult("The provider transaction request was cancelled.");
          return {
            content: [{ type: "text" as const, text: "Staged provider transactions." }],
            structuredContent: objectResult(value, "Provider transactions unavailable."),
          };
        } catch (error) {
          return errorResult(providerTransactionError(error, "list"));
        }
      },
    );
  }
  if (options.commitProviderTransactions) {
    server.registerTool(
      "import_staged_transactions",
      {
        title: "Import staged transactions",
        description:
          "Import explicitly classified transactions from immutable provider staging. Include the current snapshot and mapping revisions plus a stable requestId; this never transfers money or executes trades.",
        inputSchema: providerCommitInputSchema,
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (input, context) => {
        if (context.mcpReq.signal.aborted)
          return errorResult("The provider transaction request was cancelled.");
        try {
          // A committed write remains committed even if the caller disconnects.
          const value = await options.commitProviderTransactions!(input);
          return {
            content: [{ type: "text" as const, text: "Staged transactions imported." }],
            structuredContent: objectResult(value, "Import service unavailable."),
          };
        } catch (error) {
          return errorResult(providerTransactionError(error, "commit"));
        }
      },
    );
  }
  return server;
}
