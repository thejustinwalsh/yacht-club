"use client";

import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type {
  HouseholdInvitationMetadata,
  HouseholdMember,
  HouseholdMemberRole,
} from "../../packages/storage/household-invitations.ts";
import { Button, Surface } from "../../packages/ui";
import { tokens } from "../../packages/ui/tokens.stylex";

type ShareRole = Exclude<HouseholdMemberRole, "owner">;
type ListResult = Readonly<{
  members: readonly HouseholdMember[];
  invitations: readonly HouseholdInvitationMetadata[];
}>;
type ActionResult = Readonly<Record<string, unknown>>;

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space5, minWidth: 0 },
  heading: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.35rem, 2.5vw, 1.8rem)",
    letterSpacing: "-0.04em",
    margin: 0,
  },
  intro: { color: tokens.colorTextMuted, fontSize: 14, lineHeight: 1.55, margin: 0 },
  section: { display: "grid", gap: tokens.space3, minWidth: 0 },
  sectionTitle: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    fontWeight: 600,
    margin: 0,
  },
  form: {
    alignItems: "end",
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(0, 1fr) auto",
    "@media (max-width: 520px)": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  field: { display: "grid", gap: tokens.space2, minWidth: 0 },
  label: { color: tokens.colorTextMuted, fontSize: 12, fontWeight: 600 },
  select: {
    backgroundColor: tokens.colorField,
    border: `1px solid ${tokens.colorBorder}`,
    borderRadius: tokens.radiusMd,
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: 14,
    fontWeight: 500,
    minHeight: 44,
    padding: `0 ${tokens.space3}`,
    width: "100%",
    ":focus-visible": {
      outlineColor: tokens.colorFocus,
      outlineOffset: 2,
      outlineStyle: "solid",
      outlineWidth: 2,
    },
  },
  list: { display: "grid", gap: tokens.space2, listStyle: "none", margin: 0, padding: 0 },
  row: {
    alignItems: "center",
    borderTop: `1px solid ${tokens.colorBorder}`,
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(0, 1fr) auto auto",
    minWidth: 0,
    paddingBlock: tokens.space3,
    "@media (max-width: 560px)": { gridTemplateColumns: "minmax(0, 1fr) auto" },
  },
  rowMain: { display: "grid", gap: 3, minWidth: 0 },
  identity: {
    color: tokens.colorText,
    fontFamily: tokens.fontMono,
    fontSize: 12,
    overflowWrap: "anywhere",
  },
  detail: { color: tokens.colorTextFaint, fontSize: 12 },
  role: { color: tokens.colorTextMuted, fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" },
  smallSelect: {
    backgroundColor: tokens.colorSurface,
    border: `1px solid ${tokens.colorBorder}`,
    borderRadius: tokens.radiusSm,
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: 13,
    fontWeight: 500,
    minHeight: 44,
    maxWidth: 132,
    paddingInline: tokens.space2,
  },
  status: { color: tokens.colorTextMuted, fontSize: 13, lineHeight: 1.5, margin: 0 },
  error: { color: tokens.colorDanger, fontSize: 13, lineHeight: 1.5, margin: 0 },
  linkBox: {
    alignItems: "center",
    backgroundColor: tokens.colorSurfaceSubtle,
    borderRadius: tokens.radiusMd,
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
    padding: tokens.space3,
  },
  linkNote: { color: tokens.colorTextMuted, fontSize: 13, lineHeight: 1.45, margin: 0 },
  link: {
    color: tokens.colorViolet,
    fontFamily: tokens.fontMono,
    fontSize: 12,
    maxWidth: "100%",
    overflowWrap: "anywhere",
  },
});

async function post(action: string, fields: Record<string, unknown>, signal?: AbortSignal) {
  const response = await fetch("/api/household-sharing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  const result = (await response.json().catch(() => ({}))) as ActionResult;
  if (!response.ok) {
    const error = new Error(
      typeof result.error === "string" ? result.error : "Household access could not be updated.",
    );
    Object.assign(error, { status: response.status });
    throw error;
  }
  return result;
}

function roleLabel(role: HouseholdMemberRole | ShareRole) {
  return role === "owner" ? "Owner" : role === "editor" ? "Can edit" : "View only";
}

function invitationState(invitation: HouseholdInvitationMetadata) {
  if (invitation.revokedAt) return "Revoked";
  if (invitation.acceptedAt) return "Accepted";
  if (Date.parse(invitation.expiresAt) <= Date.now()) return "Expired";
  return "Waiting for response";
}

/** Owner-managed household access. Mount this component with the authenticated household scope. */
export function HouseholdSharingSettings({
  householdId,
  owner,
}: Readonly<{ householdId: string; owner: boolean }>) {
  const [loaded, setLoaded] = useState<Readonly<{
    key: string;
    data?: ListResult;
    error?: string;
  }> | null>(null);
  const [role, setRole] = useState<ShareRole>("read-only");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [invitationLink, setInvitationLink] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const loadKey = `${householdId}:${refresh}`;
  const currentLoad = loaded?.key === loadKey ? loaded : null;
  const data = currentLoad?.data ?? null;
  const loading = owner && currentLoad === null;

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    void post("list", { householdId }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setLoaded({
            key: loadKey,
            data: {
              members: Array.isArray(result.members) ? (result.members as HouseholdMember[]) : [],
              invitations: Array.isArray(result.invitations)
                ? (result.invitations as HouseholdInvitationMetadata[])
                : [],
            },
          });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setLoaded({
            key: loadKey,
            error:
              cause instanceof Error && cause.message
                ? cause.message
                : "Household access is temporarily unavailable.",
          });
        }
      });
    return () => controller.abort();
  }, [householdId, loadKey, owner]);

  useEffect(() => {
    if (!invitationLink) return;
    const clear = () => setInvitationLink(null);
    window.addEventListener("pagehide", clear);
    return () => window.removeEventListener("pagehide", clear);
  }, [invitationLink]);

  async function createInvitation() {
    if (!owner || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setInvitationLink(null);
    try {
      const result = await post("create", { householdId, role });
      if (typeof result.token !== "string")
        throw new Error("The invitation link was not returned.");
      const url = new URL("/join", window.location.origin);
      url.hash = `invite=${encodeURIComponent(result.token)}`;
      setInvitationLink(url.toString());
      setNotice("Invitation created. Copy the link and share it with the recipient.");
      setRefresh((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invitation could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function mutate(action: string, fields: Record<string, unknown>, done: string) {
    if (!owner || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await post(action, { householdId, ...fields });
      setNotice(done);
      setRefresh((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Household access could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function copyInvitation() {
    if (!invitationLink) return;
    try {
      await navigator.clipboard.writeText(invitationLink);
      setNotice("Invitation link copied. Anyone with this link can accept it until it expires.");
    } catch {
      setError("Copy is unavailable in this browser. The invitation link remains visible here.");
    }
  }

  if (!owner) {
    return (
      <Surface padding="md">
        <section {...stylex.props(styles.root)} aria-label="Household access">
          <h2 {...stylex.props(styles.heading)}>Household access</h2>
          <p {...stylex.props(styles.status)}>
            Only a household owner can manage members and invitations.
          </p>
        </section>
      </Surface>
    );
  }

  return (
    <Surface padding="md">
      <section
        {...stylex.props(styles.root)}
        aria-label="Household access"
        aria-busy={busy || loading}
      >
        <div>
          <h2 {...stylex.props(styles.heading)}>Household access</h2>
          <p {...stylex.props(styles.intro)}>
            Invite someone to help with your household plan or view it.
          </p>
        </div>

        <div {...stylex.props(styles.section)}>
          <h3 {...stylex.props(styles.sectionTitle)}>Invite a member</h3>
          <div {...stylex.props(styles.form)}>
            <label {...stylex.props(styles.field)}>
              <span {...stylex.props(styles.label)}>Access level</span>
              <select
                value={role}
                onChange={(event) => setRole(event.currentTarget.value as ShareRole)}
                {...stylex.props(styles.select)}
              >
                <option value="read-only">View only</option>
                <option value="editor">Can edit</option>
              </select>
            </label>
            <Button disabled={busy || loading} onClick={() => void createInvitation()}>
              {busy ? "Working…" : "Create invitation"}
            </Button>
          </div>
          {invitationLink ? (
            <div {...stylex.props(styles.linkBox)}>
              <div>
                <p {...stylex.props(styles.linkNote)}>
                  This link is shown once and expires in seven days.
                </p>
                <p {...stylex.props(styles.link)}>{invitationLink}</p>
              </div>
              <Button variant="secondary" onClick={() => void copyInvitation()}>
                Copy link
              </Button>
            </div>
          ) : null}
        </div>

        {error || currentLoad?.error ? (
          <p role="alert" {...stylex.props(styles.error)}>
            {error ?? currentLoad?.error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" {...stylex.props(styles.status)}>
            {notice}
          </p>
        ) : null}
        {loading ? (
          <p role="status" {...stylex.props(styles.status)}>
            Loading household access…
          </p>
        ) : null}

        {data ? (
          <>
            <div {...stylex.props(styles.section)}>
              <h3 {...stylex.props(styles.sectionTitle)}>Members</h3>
              {data.members.length ? (
                <ul {...stylex.props(styles.list)}>
                  {data.members.map((member) => (
                    <li
                      key={`${member.identity.issuer}:${member.identity.subject}`}
                      {...stylex.props(styles.row)}
                    >
                      <span {...stylex.props(styles.identity)}>{member.identity.subject}</span>
                      {member.role === "owner" ? (
                        <span {...stylex.props(styles.role)}>Owner</span>
                      ) : (
                        <>
                          <label>
                            <select
                              aria-label={`Access for ${member.identity.subject}`}
                              value={member.role}
                              disabled={busy}
                              onChange={(event) => {
                                const next = event.currentTarget.value as ShareRole;
                                void mutate(
                                  "change-role",
                                  { target: member.identity, role: next },
                                  "Member access updated.",
                                );
                              }}
                              {...stylex.props(styles.smallSelect)}
                            >
                              <option value="editor">Can edit</option>
                              <option value="read-only">View only</option>
                            </select>
                          </label>
                          <Button
                            variant="quiet"
                            size="compact"
                            disabled={busy}
                            onClick={() =>
                              void mutate(
                                "revoke-member",
                                { target: member.identity },
                                "Member access removed.",
                              )
                            }
                          >
                            Remove
                          </Button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p {...stylex.props(styles.status)}>No members yet.</p>
              )}
            </div>

            <div {...stylex.props(styles.section)}>
              <h3 {...stylex.props(styles.sectionTitle)}>Invitations</h3>
              {data.invitations.length ? (
                <ul {...stylex.props(styles.list)}>
                  {data.invitations.map((invitation) => {
                    const state = invitationState(invitation);
                    const pending = state === "Waiting for response";
                    return (
                      <li key={invitation.id} {...stylex.props(styles.row)}>
                        <span {...stylex.props(styles.rowMain)}>
                          <span {...stylex.props(styles.role)}>{roleLabel(invitation.role)}</span>
                          <span {...stylex.props(styles.detail)}>
                            {state} · expires {new Date(invitation.expiresAt).toLocaleDateString()}
                          </span>
                        </span>
                        <span {...stylex.props(styles.detail)}>
                          {invitation.target ? "For a specific identity" : "Link invitation"}
                        </span>
                        {pending ? (
                          <Button
                            variant="quiet"
                            size="compact"
                            disabled={busy}
                            onClick={() =>
                              void mutate(
                                "revoke-invite",
                                { invitationId: invitation.id },
                                "Invitation revoked.",
                              )
                            }
                          >
                            Revoke
                          </Button>
                        ) : (
                          <span aria-hidden="true" />
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p {...stylex.props(styles.status)}>No invitations yet.</p>
              )}
            </div>
          </>
        ) : null}
      </section>
    </Surface>
  );
}
