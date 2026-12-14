"use client";

import { useCallback, useId, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Capability } from "../security/access.ts";
import { Button } from "./button";
import { BehaviorDisclosure } from "./behavior-disclosure";
import { Cluster } from "./layout";
import { CalendarDateField } from "./date-picker";
import { DecisionActions, FieldGroup, ReviewRow } from "./setup";
import { Status } from "./status";
import { Surface } from "./surface";
import { Timestamp } from "./timestamp";
import { tokens } from "./tokens.stylex";
import { Field } from "./field";

export type AgentGrantsHeadingContext = "standalone" | "embedded";

export type AgentGrantRecord = Readonly<{
  id: string;
  agentId: string;
  householdId: string;
  issuer: string;
  subject: string;
  capabilities: readonly Capability[];
  expiresAt: string | null;
  revokedAt: string | null;
}>;

export type AgentGrantFormInput = Readonly<{
  agentId: string;
  principal: Readonly<{ issuer: string; subject: string }>;
  capabilities: readonly Capability[];
  expiresAt: string | null;
}>;

export type AgentCredentialHandoff = Readonly<{
  credentialId: string;
  token: string;
  grantId: string;
  agentId: string;
}>;

export type AgentCredentialRecord = Readonly<{
  credentialId: string;
  grantId: string;
  createdAt: string;
  revokedAt: string | null;
}>;

export type AgentCredentialInventory = Readonly<{
  credentials: readonly AgentCredentialRecord[];
  nextCursor: string | null;
  loading?: boolean;
  error?: string | null;
}>;

export type AgentGrantsProps = Readonly<{
  grants: readonly AgentGrantRecord[];
  loading: boolean;
  readOnly: boolean;
  busy: boolean;
  error: string | null;
  onRetry: () => void;
  onCreate: (input: AgentGrantFormInput) => Promise<void> | void;
  onRevoke: (id: string) => Promise<void> | void;
  onIssueCredential?: (grantId: string) => Promise<void> | void;
  credential?: AgentCredentialHandoff | null;
  onDismissCredential?: () => void;
  onRevokeCredential?: (credentialId: string, grantId?: string) => Promise<void> | void;
  credentialInventory?: Readonly<Record<string, AgentCredentialInventory>>;
  onLoadCredentials?: (grantId: string, cursor?: string) => Promise<void> | void;
  headingContext?: AgentGrantsHeadingContext;
}>;

const capabilities: readonly Readonly<{ id: Capability; label: string }>[] = [
  { id: "read", label: "Read records" },
  { id: "import:write", label: "Import records" },
  { id: "budget:write", label: "Update budget" },
  { id: "projection:write", label: "Update projections" },
];

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space5, minWidth: 0 },
  heading: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.75rem, 4vw, 2.5rem)",
    lineHeight: 1.05,
    letterSpacing: "-0.045em",
    margin: 0,
  },
  embeddedHeading: {
    fontSize: "1.25rem",
    letterSpacing: "-0.035em",
    lineHeight: 1.15,
  },
  list: {
    display: "grid",
    gap: tokens.space2,
    listStyle: "none",
    margin: 0,
    padding: tokens.space4,
  },
  empty: { padding: tokens.space4 },
  identity: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.125rem",
    fontWeight: 650,
    overflowWrap: "anywhere",
    margin: 0,
  },
  metadata: {
    color: tokens.colorTextMuted,
    display: "grid",
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    gap: tokens.space1,
    lineHeight: 1.45,
    overflowWrap: "anywhere",
  },
  pills: { alignItems: "center", display: "flex", flexWrap: "wrap", gap: tokens.space2 },
  permission: {
    backgroundColor: tokens.colorSurfaceRaised,
    borderColor: tokens.colorViolet,
    borderRadius: tokens.radiusPill,
    borderStyle: "solid",
    borderWidth: 1,
    color: tokens.colorViolet,
    fontSize: "0.8125rem",
    fontWeight: 600,
    paddingBlock: tokens.space1,
    paddingInline: tokens.space2,
  },
  actions: { alignItems: "start", display: "flex", gap: tokens.space2, flexWrap: "wrap" },
  credential: {
    backgroundColor: tokens.colorSurfaceSubtle,
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusMd,
    borderStyle: "solid",
    borderWidth: 1,
    display: "grid",
    gap: tokens.space2,
    marginTop: tokens.space2,
    padding: tokens.space3,
  },
  credentialLabel: {
    display: "block",
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    fontWeight: 650,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  credentialInput: {
    backgroundColor: tokens.colorField,
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    boxSizing: "border-box",
    color: tokens.colorText,
    fontFamily: tokens.fontMono,
    fontSize: "0.8125rem",
    minHeight: 44,
    minWidth: 0,
    padding: tokens.space3,
    width: "100%",
  },
  form: { display: "grid", gap: tokens.space4 },
  fields: {
    display: "grid",
    gap: tokens.space4,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    minWidth: 0,
    "@container field-group (max-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  permissions: {
    display: "grid",
    gap: tokens.space2,
    margin: 0,
    padding: 0,
    borderWidth: 0,
    borderStyle: "none",
    minWidth: 0,
  },
  permissionLegend: {
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    fontWeight: 600,
    marginBottom: tokens.space2,
  },
  checkLabel: {
    alignItems: "center",
    display: "flex",
    gap: tokens.space3,
    minHeight: 44,
    fontFamily: tokens.fontUi,
    lineHeight: 1.35,
    cursor: "pointer",
  },
  checkbox: { accentColor: tokens.colorPrimary, height: 20, width: 20 },
  note: { color: tokens.colorTextMuted, lineHeight: 1.45, margin: 0 },
  revoke: {
    backgroundColor: tokens.colorDangerSurface,
    borderColor: tokens.colorDanger,
    borderRadius: tokens.radiusMd,
    borderStyle: "solid",
    borderWidth: 1,
    display: "grid",
    gap: tokens.space2,
    marginTop: tokens.space2,
    padding: tokens.space3,
  },
  revokeTitle: { fontFamily: tokens.fontHeading, fontWeight: 650, margin: 0 },
  error: { color: tokens.colorDanger, margin: 0 },
  hint: { color: tokens.colorTextMuted, fontSize: "0.8125rem", lineHeight: 1.4, margin: 0 },
  tokenDisclosure: {
    display: "block",
    marginTop: tokens.space2,
  },
  tokenPanel: {
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusMd,
    borderStyle: "solid",
    borderWidth: 1,
    containerName: "agent-tokens",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space3,
    marginTop: tokens.space3,
    minWidth: 0,
    padding: tokens.space3,
  },
  tokenList: { display: "grid", gap: tokens.space2, listStyle: "none", margin: 0, padding: 0 },
  tokenRow: {
    alignItems: "center",
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    display: "grid",
    gap: tokens.space2,
    gridTemplateColumns: "minmax(0, 1fr) auto",
    minWidth: 0,
    "@container agent-tokens (max-width: 34rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
    padding: tokens.space3,
  },
  tokenDetail: { minWidth: 0 },
  tokenMeta: {
    color: tokens.colorTextMuted,
    display: "flex",
    flexWrap: "wrap",
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    gap: tokens.space2,
    lineHeight: 1.45,
    overflowWrap: "anywhere",
  },
  tokenActions: {
    alignItems: "center",
    display: "flex",
    gap: tokens.space2,
    justifyContent: "end",
    flexWrap: "wrap",
    "@container agent-tokens (max-width: 34rem)": { justifyContent: "start" },
  },
});

const emptyForm = (): AgentGrantFormInput => ({
  agentId: "",
  principal: { issuer: "", subject: "" },
  capabilities: ["read"],
  expiresAt: null,
});

function dateOnly(value: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : "";
}

function capabilityLabel(value: Capability): string {
  return capabilities.find((item) => item.id === value)?.label ?? value;
}

function grantStatus(grant: AgentGrantRecord): {
  label: string;
  tone: "success" | "neutral" | "danger";
} {
  if (grant.revokedAt) return { label: "Revoked", tone: "danger" };
  if (grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now())
    return { label: "Expired", tone: "neutral" };
  return { label: "Active", tone: "success" };
}

function CredentialHandoff({
  credential,
  busy,
  onDismiss,
  onRevoke,
}: Readonly<{
  credential: AgentCredentialHandoff;
  busy: boolean;
  onDismiss: () => void;
  onRevoke?: (credentialId: string, grantId?: string) => Promise<void> | void;
}>) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable.");
      await navigator.clipboard.writeText(credential.token);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  };
  const revoke = async () => {
    if (!onRevoke) return;
    try {
      await onRevoke(credential.credentialId, credential.grantId);
      setConfirmRevoke(false);
    } catch {
      // Keep the inline confirmation open; the parent owns the safe error message.
    }
  };

  return (
    <div {...stylex.props(styles.credential)}>
      <span {...stylex.props(styles.credentialLabel)}>Agent token</span>
      <p {...stylex.props(styles.hint)}>
        Copy this token now. It cannot be revealed again after you leave or dismiss it.
      </p>
      <input
        {...stylex.props(styles.credentialInput)}
        aria-label="Agent token"
        type="password"
        readOnly
        value={credential.token}
      />
      <div {...stylex.props(styles.actions)}>
        <Button variant="secondary" onClick={() => void copy()} disabled={busy}>
          Copy token
        </Button>
        <Button variant="quiet" onClick={onDismiss} disabled={busy}>
          Done
        </Button>
        {onRevoke && !confirmRevoke ? (
          <Button variant="danger" onClick={() => setConfirmRevoke(true)} disabled={busy}>
            Revoke token
          </Button>
        ) : null}
      </div>
      {copyState === "copied" ? <span role="status">Token copied.</span> : null}
      {copyState === "error" ? (
        <span role="alert">Clipboard access failed. Allow clipboard access and try again.</span>
      ) : null}
      {confirmRevoke ? (
        <div {...stylex.props(styles.revoke)} role="alertdialog" aria-label="Revoke agent token">
          <p {...stylex.props(styles.revokeTitle)}>Revoke this token?</p>
          <div {...stylex.props(styles.actions)}>
            <Button variant="secondary" onClick={() => setConfirmRevoke(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void revoke()} disabled={busy}>
              Revoke token
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AgentGrants({
  grants,
  loading,
  readOnly,
  busy,
  error,
  onRetry,
  onCreate,
  onRevoke,
  onIssueCredential,
  credential = null,
  onDismissCredential,
  onRevokeCredential,
  credentialInventory = {},
  onLoadCredentials,
  headingContext = "standalone",
}: AgentGrantsProps) {
  const [form, setForm] = useState<AgentGrantFormInput>(() => emptyForm());
  const [showForm, setShowForm] = useState(false);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [tokenRevokeId, setTokenRevokeId] = useState<string | null>(null);
  const focusConfirmation = useCallback((node: HTMLButtonElement | null) => {
    node?.focus();
  }, []);
  const formId = useId();

  const update = <K extends keyof AgentGrantFormInput>(key: K, value: AgentGrantFormInput[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const submit = async () => {
    if (!form.agentId.trim() || !form.principal.issuer.trim() || !form.principal.subject.trim()) {
      setFormError("Enter an agent ID, issuer, and subject.");
      return;
    }
    if (form.capabilities.length === 0) {
      setFormError("Choose at least one permission.");
      return;
    }
    setFormError(null);
    try {
      await onCreate(form);
      setForm(emptyForm());
      setShowForm(false);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "The agent could not be approved.");
    }
  };
  const revoke = async (id: string) => {
    try {
      await onRevoke(id);
      setRevokeId(null);
    } catch {
      // The parent error remains visible; keep confirmation open for retry.
    }
  };
  const revokeToken = async (credentialId: string, grantId: string) => {
    if (!onRevokeCredential) return;
    try {
      await onRevokeCredential(credentialId, grantId);
      setTokenRevokeId(null);
    } catch {
      // Keep confirmation open; the parent owns the safe error message.
    }
  };

  return (
    <section {...stylex.props(styles.root)} aria-labelledby={`${formId}-heading`}>
      <h2
        id={`${formId}-heading`}
        {...stylex.props(
          styles.heading,
          headingContext === "embedded" ? styles.embeddedHeading : null,
        )}
      >
        Approved agents
      </h2>
      {error ? (
        <FieldGroup legend="Agent settings unavailable" description={error} state="invalid">
          <Button variant="secondary" onClick={onRetry} disabled={busy}>
            Try again
          </Button>
        </FieldGroup>
      ) : null}
      {loading ? (
        <p role="status">Loading approved agents…</p>
      ) : (
        <>
          <Surface as="section" padding="none" aria-label="Approved agent list">
            <ul {...stylex.props(styles.list)}>
              {grants.length === 0 ? (
                <li {...stylex.props(styles.empty)}>
                  <p role="status">No agents are approved for this household.</p>
                </li>
              ) : null}
              {grants.map((grant) => {
                const status = grantStatus(grant);
                return (
                  <ReviewRow
                    key={grant.id}
                    layout="inline"
                    title={<span {...stylex.props(styles.identity)}>{grant.agentId}</span>}
                    description={
                      <span {...stylex.props(styles.metadata)}>
                        {grant.issuer} · {grant.subject}
                      </span>
                    }
                    status={<Status tone={status.tone}>{status.label}</Status>}
                    action={
                      !readOnly && !grant.revokedAt ? (
                        <div {...stylex.props(styles.actions)}>
                          {onIssueCredential && credential?.grantId !== grant.id ? (
                            <Button
                              variant="secondary"
                              onClick={() => void onIssueCredential(grant.id)}
                              disabled={busy}
                            >
                              Create token
                            </Button>
                          ) : null}
                          <Button
                            variant="secondary"
                            onClick={() => setRevokeId(grant.id)}
                            disabled={busy}
                          >
                            Revoke
                          </Button>
                        </div>
                      ) : null
                    }
                    source={
                      <>
                        <div {...stylex.props(styles.pills)}>
                          {grant.capabilities.map((capability) => (
                            <span key={capability} {...stylex.props(styles.permission)}>
                              {capabilityLabel(capability)}
                            </span>
                          ))}
                        </div>
                        <div {...stylex.props(styles.metadata)}>
                          <span>
                            {grant.expiresAt ? (
                              <>
                                Expires <Timestamp value={grant.expiresAt} />.
                              </>
                            ) : (
                              "No expiry"
                            )}
                          </span>
                        </div>
                        {revokeId === grant.id ? (
                          <div
                            {...stylex.props(styles.revoke)}
                            role="alertdialog"
                            aria-label={`Revoke ${grant.agentId}`}
                          >
                            <p {...stylex.props(styles.revokeTitle)}>Revoke access?</p>
                            <div {...stylex.props(styles.actions)}>
                              <Button
                                ref={focusConfirmation}
                                variant="secondary"
                                onClick={() => setRevokeId(null)}
                                disabled={busy}
                              >
                                Cancel
                              </Button>
                              <Button
                                variant="danger"
                                onClick={() => void revoke(grant.id)}
                                disabled={busy}
                              >
                                Revoke access
                              </Button>
                            </div>
                          </div>
                        ) : null}
                        {credential?.grantId === grant.id && onDismissCredential ? (
                          <CredentialHandoff
                            key={credential.credentialId}
                            credential={credential}
                            busy={busy}
                            onDismiss={onDismissCredential}
                            onRevoke={onRevokeCredential}
                          />
                        ) : null}
                        {!readOnly && onLoadCredentials ? (
                          <BehaviorDisclosure>
                            <BehaviorDisclosure.Disclosure
                              id={`tokens-${grant.id}`}
                              disabled={busy}
                              label="Manage tokens"
                              expandedLabel="Hide tokens"
                              className={stylex.props(styles.tokenDisclosure).className}
                              panelClassName={stylex.props(styles.tokenPanel).className}
                              onExpand={() => {
                                if (!credentialInventory[grant.id])
                                  void onLoadCredentials(grant.id);
                              }}
                            >
                              {credentialInventory[grant.id]?.loading ? (
                                <p role="status">Loading token history…</p>
                              ) : null}
                              {credentialInventory[grant.id]?.error ? (
                                <div {...stylex.props(styles.actions)}>
                                  <p {...stylex.props(styles.error)} role="alert">
                                    {credentialInventory[grant.id]?.error}
                                  </p>
                                  <Button
                                    variant="secondary"
                                    onClick={() => void onLoadCredentials(grant.id)}
                                    disabled={busy}
                                  >
                                    Retry tokens
                                  </Button>
                                </div>
                              ) : null}
                              {credentialInventory[grant.id]?.credentials.length ? (
                                <ul {...stylex.props(styles.tokenList)}>
                                  {credentialInventory[grant.id].credentials.map((item) => (
                                    <li key={item.credentialId} {...stylex.props(styles.tokenRow)}>
                                      <div {...stylex.props(styles.tokenDetail)}>
                                        <strong {...stylex.props(styles.credentialLabel)}>
                                          {item.credentialId}
                                        </strong>
                                        <div {...stylex.props(styles.tokenMeta)}>
                                          <span>
                                            Created <Timestamp value={item.createdAt} />
                                          </span>
                                          {item.revokedAt ? (
                                            <span>
                                              Revoked <Timestamp value={item.revokedAt} />
                                            </span>
                                          ) : (
                                            <Status tone="success">Active</Status>
                                          )}
                                        </div>
                                      </div>
                                      {!item.revokedAt && onRevokeCredential ? (
                                        <div {...stylex.props(styles.tokenActions)}>
                                          {tokenRevokeId === item.credentialId ? (
                                            <>
                                              <span>Revoke access?</span>
                                              <Button
                                                ref={focusConfirmation}
                                                variant="secondary"
                                                onClick={() => setTokenRevokeId(null)}
                                                disabled={busy}
                                              >
                                                Cancel
                                              </Button>
                                              <Button
                                                variant="danger"
                                                onClick={() =>
                                                  void revokeToken(item.credentialId, grant.id)
                                                }
                                                disabled={busy}
                                              >
                                                Revoke access
                                              </Button>
                                            </>
                                          ) : (
                                            <Button
                                              variant="secondary"
                                              onClick={() => setTokenRevokeId(item.credentialId)}
                                              disabled={busy}
                                            >
                                              Revoke token
                                            </Button>
                                          )}
                                        </div>
                                      ) : null}
                                    </li>
                                  ))}
                                </ul>
                              ) : !credentialInventory[grant.id]?.loading &&
                                !credentialInventory[grant.id]?.error ? (
                                <p {...stylex.props(styles.hint)}>
                                  No issued tokens for this agent.
                                </p>
                              ) : null}
                              {credentialInventory[grant.id]?.nextCursor ? (
                                <Button
                                  variant="quiet"
                                  onClick={() =>
                                    void onLoadCredentials(
                                      grant.id,
                                      credentialInventory[grant.id]?.nextCursor ?? undefined,
                                    )
                                  }
                                  disabled={busy || credentialInventory[grant.id]?.loading}
                                >
                                  Show more
                                </Button>
                              ) : null}
                            </BehaviorDisclosure.Disclosure>
                          </BehaviorDisclosure>
                        ) : null}
                      </>
                    }
                  />
                );
              })}
            </ul>
          </Surface>
          {!readOnly ? (
            showForm ? (
              <section aria-labelledby={`${formId}-add-heading`}>
                <FieldGroup legend={<span id={`${formId}-add-heading`}>Add agent</span>}>
                  <div {...stylex.props(styles.form)}>
                    <div {...stylex.props(styles.fields)}>
                      <Field label="Agent ID" hint="Use the stable agent identifier.">
                        <input
                          value={form.agentId}
                          onChange={(event) => update("agentId", event.target.value)}
                          placeholder="e.g. household-reader"
                          disabled={busy}
                        />
                      </Field>
                      <Field label="Identity issuer">
                        <input
                          value={form.principal.issuer}
                          onChange={(event) =>
                            update("principal", { ...form.principal, issuer: event.target.value })
                          }
                          placeholder="issuer.example.test"
                          disabled={busy}
                        />
                      </Field>
                      <Field label="Identity subject">
                        <input
                          value={form.principal.subject}
                          onChange={(event) =>
                            update("principal", { ...form.principal, subject: event.target.value })
                          }
                          placeholder="household-reader"
                          disabled={busy}
                        />
                      </Field>
                    </div>
                    <fieldset {...stylex.props(styles.permissions)}>
                      <legend {...stylex.props(styles.permissionLegend)}>Permissions</legend>
                      {capabilities.map((capability) => {
                        const checked = form.capabilities.includes(capability.id);
                        return (
                          <label key={capability.id} {...stylex.props(styles.checkLabel)}>
                            <input
                              className={stylex.props(styles.checkbox).className}
                              type="checkbox"
                              checked={checked}
                              disabled={busy}
                              onChange={() =>
                                update(
                                  "capabilities",
                                  checked
                                    ? form.capabilities.filter((value) => value !== capability.id)
                                    : [...form.capabilities, capability.id],
                                )
                              }
                            />
                            {capability.label}
                          </label>
                        );
                      })}
                    </fieldset>
                    <CalendarDateField
                      label="Expires (optional)"
                      value={dateOnly(form.expiresAt)}
                      onChange={(value) =>
                        update("expiresAt", value ? `${value}T00:00:00.000Z` : null)
                      }
                      disabled={busy}
                      hint="Ends at 00:00 UTC on the chosen date. Leave blank for no expiry."
                    />
                    {formError ? (
                      <p {...stylex.props(styles.error)} role="alert">
                        {formError}
                      </p>
                    ) : null}
                    <DecisionActions
                      align="end"
                      state={busy ? "loading" : formError ? "invalid" : "ready"}
                      message={busy ? "Saving agent access…" : undefined}
                      secondary={
                        <Button
                          variant="secondary"
                          onClick={() => {
                            if (!busy) {
                              setShowForm(false);
                              setFormError(null);
                            }
                          }}
                          disabled={busy}
                        >
                          Cancel
                        </Button>
                      }
                      primary={
                        <Button onClick={() => void submit()} disabled={busy}>
                          Approve agent
                        </Button>
                      }
                    />
                  </div>
                </FieldGroup>
              </section>
            ) : (
              <Cluster>
                <Button onClick={() => setShowForm(true)} disabled={busy}>
                  Add agent
                </Button>
              </Cluster>
            )
          ) : (
            <p {...stylex.props(styles.hint)}>Only a household owner can manage approved agents.</p>
          )}
        </>
      )}
    </section>
  );
}
