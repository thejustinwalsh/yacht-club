"use client";

import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { AccountEditor, type AccountEditorValue } from "../../packages/ui/ledger";
import {
  AgentGrants,
  type AgentGrantFormInput,
  type AgentGrantRecord,
} from "../../packages/ui/agent-grants";
import { PushDeviceControls } from "../../packages/ui/push-device-controls";
import { Button, ReviewRow, Status, Surface } from "../../packages/ui";
import { s } from "./workshop-operations.stylex";
import { ActivityRow } from "../../packages/ui/activity-row";

const initialAccount: AccountEditorValue = {
  name: "Everyday checking",
  kind: "checking",
  currency: "USD",
};

const sampleGrant = (readOnly: boolean): AgentGrantRecord => ({
  id: "workshop-grant",
  agentId: "planning-assistant",
  householdId: "workshop-household",
  issuer: "issuer.example.test",
  subject: "planning-assistant",
  capabilities: readOnly ? ["read"] : ["read", "import:write"],
  expiresAt: null,
  revokedAt: null,
});

/** Synthetic, controlled compositions for the operations/setup half of the workshop. */
export function WorkshopOperations() {
  const [account, setAccount] = useState(initialAccount);
  const [accounts, setAccounts] = useState<readonly AccountEditorValue[]>([initialAccount]);
  const [accountMessage, setAccountMessage] = useState("Draft is local to this specimen.");
  const [readOnly, setReadOnly] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(true);
  const [privacyMode, setPrivacyMode] = useState<"full" | "minimal">("minimal");
  const [grants, setGrants] = useState<readonly AgentGrantRecord[]>([sampleGrant(false)]);

  return (
    <section {...stylex.props(s.root)} aria-labelledby="workshop-operations-title">
      <header {...stylex.props(s.header)}>
        <h2 id="workshop-operations-title" {...stylex.props(s.title)}>
          Accounts & access
        </h2>
      </header>
      <div {...stylex.props(s.grid)}>
        <Surface as="article" padding="lg">
          <div {...stylex.props(s.card)}>
            <div>
              <h3 {...stylex.props(s.cardTitle)}>Accounts & activity</h3>
            </div>
            <ul {...stylex.props(s.rows)}>
              {accounts.map((item) => (
                <ReviewRow
                  key={`${item.name}-${item.currency}`}
                  title={item.name || "Unnamed account"}
                  description={item.kind ?? "Account kind not selected"}
                  status={
                    <span {...stylex.props(s.note)}>
                      {item.currency || "Currency not selected"}
                    </span>
                  }
                />
              ))}
            </ul>
            <ul {...stylex.props(s.rows)}>
              <ActivityRow
                title="Paycheck"
                account="Everyday checking"
                postedAt="2025-04-15T12:00:00Z"
                amount="+$2,350.00"
                source="Manual entry"
                status={<Status tone="success">Posted</Status>}
              />
              <ActivityRow
                title="Transfer to savings"
                account="Savings"
                description="Awaiting match"
                postedAt="2025-04-16T12:00:00Z"
                amount="−$300.00"
                source="Imported entry"
                status={
                  <Status tone="warning" icon="clock">
                    Pending
                  </Status>
                }
              />
            </ul>
            <AccountEditor
              value={account}
              onChange={(value) => {
                setAccount(value);
                setAccountMessage("Draft changed; persistence belongs to the route.");
              }}
              onSubmit={async (value) => {
                setAccounts((current) => [
                  value,
                  ...current.filter((item) => item.name !== value.name),
                ]);
                setAccountMessage("Account saved in this specimen.");
              }}
              submitLabel="Preview save"
            />
            <p {...stylex.props(s.note)} role="status">
              {accountMessage}
            </p>
          </div>
        </Surface>
        <div {...stylex.props(s.card)}>
          <Surface as="article" padding="lg">
            <PushDeviceControls
              state={pushEnabled ? "subscribed" : "unconfigured"}
              enabled={pushEnabled}
              privacyMode={privacyMode}
              onEnable={() => setPushEnabled(true)}
              onDisable={() => setPushEnabled(false)}
              onEnabledChange={setPushEnabled}
              onPrivacyChange={setPrivacyMode}
            />
          </Surface>
          <Surface as="article" padding="lg">
            <div {...stylex.props(s.card)}>
              <div {...stylex.props(s.actions)}>
                <Button
                  variant="secondary"
                  onClick={() => {
                    const next = !readOnly;
                    setReadOnly(next);
                    setGrants((current) =>
                      current.map((grant) => ({
                        ...grant,
                        capabilities: next ? ["read"] : ["read", "import:write"],
                      })),
                    );
                  }}
                >
                  {readOnly ? "Show editor scope" : "Show read-only scope"}
                </Button>
                <Status tone={readOnly ? "info" : "success"}>
                  {readOnly ? "Read only" : "Read + import"}
                </Status>
              </div>
              <AgentGrants
                grants={grants}
                loading={false}
                readOnly={readOnly}
                busy={false}
                error={null}
                onRetry={() => undefined}
                onCreate={async (input: AgentGrantFormInput) => {
                  const grant: AgentGrantRecord = {
                    id: `workshop-${input.agentId || "agent"}`,
                    agentId: input.agentId,
                    householdId: "workshop-household",
                    issuer: input.principal.issuer,
                    subject: input.principal.subject,
                    capabilities: input.capabilities,
                    expiresAt: input.expiresAt,
                    revokedAt: null,
                  };
                  setGrants((current) => [
                    grant,
                    ...current.filter((item) => item.id !== grant.id),
                  ]);
                }}
                onRevoke={async (id: string) => {
                  setGrants((current) =>
                    current.map((grant) =>
                      grant.id === id ? { ...grant, revokedAt: new Date().toISOString() } : grant,
                    ),
                  );
                }}
              />
            </div>
          </Surface>
        </div>
      </div>
    </section>
  );
}
