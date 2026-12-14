import { Type } from "@earendil-works/pi-ai";
import { createRegistry } from "@earendil-works/pi-durable";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord";
import type { createPatchPlanningService } from "../server/patch-planning-service.ts";
import type { PatchPlanningAuth } from "./patch-planning-contract.ts";
import { createHash } from "node:crypto";
const money = Type.Object({
  currency: Type.String({ pattern: "^[A-Z]{3}$" }),
  minor: Type.String({ pattern: "^-?[0-9]+$" }),
});
const goal = Type.Object({
  goalId: Type.Optional(Type.String()),
  target: Type.Optional(money),
  deadlineOn: Type.Optional(Type.String()),
  alreadyFunded: Type.Optional(money),
});
const date = Type.String({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" });
const day = Type.Union([
  Type.Object({
    policy: Type.Literal("exact-day"),
    day: Type.Integer({ minimum: 1, maximum: 28 }),
  }),
  Type.Object({ policy: Type.Literal("last-day") }),
]);
const schedule = Type.Union([
  Type.Object({ kind: Type.Literal("weekly"), anchorOn: date }),
  Type.Object({ kind: Type.Literal("fortnightly"), anchorOn: date }),
  Type.Object({ kind: Type.Literal("semimonthly"), firstDay: day, secondDay: day }),
  Type.Object({ kind: Type.Literal("monthly"), day }),
  Type.Object({ kind: Type.Literal("irregular"), expectedOn: Type.Array(date, { maxItems: 512 }) }),
]);
const purchase = Type.Union([
  Type.Object({ kind: Type.Literal("one-time"), amount: money }),
  Type.Object({ kind: Type.Literal("recurring"), amount: money, schedule }),
  Type.Object({
    kind: Type.Literal("financed"),
    upfront: money,
    payment: Type.Union([money, Type.Null()]),
    paymentSchedule: Type.Union([schedule, Type.Null()]),
    termMonths: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
    aprBasisPoints: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
  }),
]);
const operatingCosts = Type.Object({
  knownRecurring: Type.Array(
    Type.Object({
      kind: Type.String({
        enum: ["insurance", "maintenance", "utilities", "fees", "taxes", "service", "other"],
      }),
      amount: money,
      schedule,
    }),
    { maxItems: 64 },
  ),
  unknownKinds: Type.Array(Type.String(), { maxItems: 64 }),
});
const identity = { id: Type.String(), label: Type.String() };
const allocation = Type.Object({
  ...identity,
  target: Type.Object({ kind: Type.Literal("budget-category"), id: Type.String() }),
  funding: Type.String({ enum: ["available-cash", "payroll-withheld"] }),
  amount: Type.Union([
    Type.Object({ kind: Type.Literal("fixed"), amount: money }),
    Type.Object({
      kind: Type.Literal("percentage"),
      basis: Type.String({ enum: ["gross-pay", "confirmed-net-pay"] }),
      incomeSourceId: Type.String(),
      basisPoints: Type.Integer({ minimum: 0, maximum: 10000 }),
    }),
  ]),
  schedule: Type.Union([
    schedule,
    Type.Object({ kind: Type.Literal("per-paycheck"), incomeSourceId: Type.String() }),
  ]),
  startsOn: date,
  endsOn: Type.Union([date, Type.Null()]),
});
const actionBase = {
  operation: Type.String({ enum: ["create", "update"] }),
  resourceId: Type.String(),
};
const trackedAction = Type.Union([
  Type.Object({
    ...actionBase,
    kind: Type.Literal("goal"),
    record: Type.Object({
      ...identity,
      target: money,
      targetOn: Type.Union([date, Type.Null()]),
      priority: Type.Integer({ minimum: 0 }),
      source: Type.String(),
    }),
  }),
  Type.Object({
    ...actionBase,
    kind: Type.Literal("budget-category"),
    record: Type.Object({ category: Type.Object(identity), allocation }),
  }),
  Type.Object({
    ...actionBase,
    kind: Type.Literal("obligation"),
    record: Type.Object({
      ...identity,
      amount: Type.Object({ status: Type.Literal("known"), value: money }),
      schedule,
      nextDueOn: date,
      essential: Type.Boolean(),
    }),
  }),
]);
export function registerPatchPlanningTools(
  registry: ReturnType<typeof createRegistry>,
  options: {
    service: ReturnType<typeof createPatchPlanningService>;
    authorize(api: ToolExecutionApi, context: Context): Promise<PatchPlanningAuth>;
    changed(conversationId: string): void;
  },
) {
  registry.tools.add({
    name: "assess_purchase",
    description:
      "Calculate purchase affordability or savings needed for a future goal from authorized household cash, obligations, pay schedule and protected reserves. Missing data is explicit. Never infer balances or expected pay as received cash.",
    parameters: Type.Object({
      kind: Type.String({ enum: ["purchase", "savings-goal"] }),
      purchase: Type.Optional(purchase),
      operatingCosts: Type.Optional(operatingCosts),
      goal: Type.Optional(goal),
    }),
    replay: "safe",
    execute: async (args, api, context) => {
      if (!args || typeof args !== "object" || Array.isArray(args))
        throw new TypeError("Invalid planning arguments.");
      const auth = await options.authorize(api, context);
      if (args.kind === "savings-goal")
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await options.service.assessGoal({
                  ...auth,
                  ...JSON.parse(JSON.stringify({ goal: args.goal })),
                }),
              ),
            },
          ],
        };
      // Domain validation is authoritative and rejects malformed unknown schema values.
      const input = JSON.parse(
        JSON.stringify({ purchase: args.purchase, operatingCosts: args.operatingCosts }),
      );
      const result = await options.service.assessPurchase({ ...auth, ...input });
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    },
  });
  registry.tools.add({
    name: "manage_tracked_plan",
    description:
      "Read planning context, propose a savings goal, ongoing budget category or agreed obligation, or apply an existing proposal within a human-issued session edit grant. Anyone in the household may propose; applying requires current resource permission and edit access. Cannot elevate itself. An exploratory assessment is not a request to save.",
    parameters: Type.Object({
      action: Type.String({ enum: ["context", "propose", "apply"] }),
      trackedAction: Type.Optional(trackedAction),
      proposalId: Type.Optional(Type.String()),
      expectedSourceRevisions: Type.Optional(
        Type.Object({
          goalPolicy: Type.Union([Type.Number(), Type.Null()]),
          householdStrategy: Type.Union([Type.Number(), Type.Null()]),
          setup: Type.Union([Type.Number(), Type.Null()]),
        }),
      ),
    }),
    replay: "safe",
    execute: async (args, api, context) => {
      if (!args || typeof args !== "object" || Array.isArray(args))
        throw new TypeError("Invalid planning arguments.");
      const auth = await options.authorize(api, context);
      if (args.action === "context")
        return {
          content: [{ type: "text", text: JSON.stringify(await options.service.context(auth)) }],
        };
      const requestId =
        "patch-" +
        createHash("sha256").update(`${auth.conversationId}:${api.callId}`).digest("hex");
      const result =
        args.action === "propose"
          ? await options.service.propose({
              ...auth,
              input: {
                requestId,
                action: args.trackedAction,
                expectedSourceRevisions: args.expectedSourceRevisions,
              },
            })
          : await options.service.applyFromAgent({
              ...auth,
              input: {
                requestId,
                proposalId: args.proposalId,
                expectedSourceRevisions: args.expectedSourceRevisions,
              },
            });
      options.changed(auth.conversationId);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    },
  });
}
