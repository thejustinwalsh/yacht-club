import { authorizeAgentWrite } from "../security/agent-write-authorization.ts";
import type { openStorage } from "../storage/index.ts";
import { GoalPolicyAuthorizationError, parseGoalPolicyInput } from "./goal-policy-service.ts";

type Storage = Pick<
  ReturnType<typeof openStorage>,
  "transaction" | "agentCredentials" | "agentGrants" | "getMembership" | "goalPolicies"
>;

/** All authorization, the permanent receipt, and audit share one synchronous transaction. */
export function createAgentGoalPolicyService(
  options: Readonly<{
    storage: Storage;
    householdId: string;
    now?: () => Date;
  }>,
) {
  const storage = options.storage;
  const authorize = (token: string, capability: "read" | "budget:write") =>
    authorizeAgentWrite({
      token,
      householdId: options.householdId,
      capability,
      now: options.now?.() ?? new Date(),
      lookups: {
        getByDigest: (digest) => storage.agentCredentials().getByDigest(digest),
        getGrant: (id) => storage.agentGrants().get(id),
        getMembership: (input) => storage.getMembership(input),
      },
    });
  return Object.freeze({
    getSnapshot(request: Readonly<{ accessToken: string }>) {
      return storage.transaction(() => {
        authorize(request.accessToken, "read");
        return { snapshot: storage.goalPolicies().latestSnapshot(options.householdId) };
      });
    },
    save(request: Readonly<{ accessToken: string; input: unknown }>) {
      const token = request.accessToken;
      const input = parseGoalPolicyInput(request.input);
      return storage.transaction(() => {
        const principal = authorize(token, "budget:write");
        if (principal.role !== "owner")
          throw new GoalPolicyAuthorizationError("An owner must save goal policies.");
        const result = storage.goalPolicies().saveSnapshot({
          ...input,
          householdId: options.householdId,
          actor: {
            ...principal.identity,
            role: "owner",
            // Bind retries to the grant, while allowing credential rotation on that grant.
            agentId: principal.agentId,
            grantId: principal.grantId,
          },
        });
        if (!result.replayed) {
          storage
            .goalPolicies()
            .insertAudit(
              options.householdId,
              "agent.goal-policy.save",
              "goal-policy-snapshot",
              `${options.householdId}:${result.snapshot.revision}`,
              undefined,
              {
                ...principal.identity,
                agentId: principal.agentId,
                grantId: principal.grantId,
                credentialId: principal.credentialId,
              },
            );
        }
        return result;
      });
    },
  });
}
