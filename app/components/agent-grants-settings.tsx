"use client";

import { useEffect, useRef, useState } from "react";
import {
  AgentGrants,
  type AgentCredentialInventory,
  type AgentGrantFormInput,
  type AgentGrantsHeadingContext,
} from "../../packages/ui/agent-grants";
import {
  AgentGrantsClientError,
  createAgentGrantsClient,
  type AgentGrantDto,
  type IssuedAgentCredential,
} from "../../packages/data/src/agent-grants-client.ts";

/** Mount keyed by household/role so a changed session cannot retain another scope. */
export function AgentGrantsSettings({
  owner,
  headingContext,
}: Readonly<{ owner: boolean; headingContext?: AgentGrantsHeadingContext }>) {
  const [client] = useState(() => createAgentGrantsClient());
  const [grants, setGrants] = useState<readonly AgentGrantDto[]>([]);
  const [loading, setLoading] = useState(owner);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const active = useRef<AbortController | null>(null);
  const receipt = useRef<{ payload: string; id: string } | null>(null);
  const [credential, setCredential] = useState<IssuedAgentCredential | null>(null);
  const [credentialInventory, setCredentialInventory] = useState<
    Readonly<Record<string, AgentCredentialInventory>>
  >({});
  const issuing = useRef(false);
  const credentialLoads = useRef(new Map<string, AbortController>());

  function abortCredentialLoads() {
    for (const controller of credentialLoads.current.values()) controller.abort();
    credentialLoads.current.clear();
  }

  function abortActive(expected?: AbortController) {
    const controller = active.current;
    if (!controller || (expected && controller !== expected)) return;
    controller.abort();
    if (active.current === controller) {
      active.current = null;
      setBusy(false);
      setLoading(false);
    }
  }

  function failure(cause: unknown) {
    abortCredentialLoads();
    setError(
      cause instanceof AgentGrantsClientError
        ? cause.message
        : "Agent settings unavailable. Try again.",
    );
    if (cause instanceof AgentGrantsClientError && (cause.status === 401 || cause.status === 403)) {
      abortActive();
      setGrants([]);
      setCredential(null);
      setCredentialInventory({});
      setDenied(true);
    }
  }

  useEffect(() => {
    const clear = () => {
      setCredential(null);
      setCredentialInventory({});
      abortActive();
      abortCredentialLoads();
      if (issuing.current) {
        issuing.current = false;
        setError("Token handoff was interrupted. Revoke the grant before issuing another token.");
      }
    };
    const visibility = () => {
      if (document.hidden) clear();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", clear);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", clear);
      abortCredentialLoads();
    };
  }, []);

  useEffect(() => {
    if (!credential) return;
    const timer = setTimeout(() => setCredential(null), 120_000);
    return () => clearTimeout(timer);
  }, [credential]);

  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    if (owner) {
      void client
        .list(controller.signal)
        .then((rows) => {
          if (!controller.signal.aborted) {
            setGrants(rows);
            setDenied(false);
          }
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) failure(cause);
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoading(false);
            active.current = null;
          }
        });
    }
    return () => {
      controller.abort();
      abortActive(controller);
      abortCredentialLoads();
    };
  }, [client, owner, refresh]);

  async function loadCredentials(grantId: string, cursor?: string) {
    if (!owner || denied) return;
    credentialLoads.current.get(grantId)?.abort();
    const controller = new AbortController();
    credentialLoads.current.set(grantId, controller);
    setCredentialInventory((current) => ({
      ...current,
      [grantId]: {
        credentials: cursor ? (current[grantId]?.credentials ?? []) : [],
        nextCursor: cursor ? (current[grantId]?.nextCursor ?? null) : null,
        loading: true,
        error: null,
      },
    }));
    try {
      const page = await client.listCredentials(grantId, cursor, controller.signal);
      if (controller.signal.aborted) return;
      setCredentialInventory((current) => ({
        ...current,
        [grantId]: {
          credentials: cursor
            ? [...(current[grantId]?.credentials ?? []), ...page.credentials]
            : page.credentials,
          nextCursor: page.nextCursor,
          loading: false,
          error: null,
        },
      }));
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message =
        cause instanceof AgentGrantsClientError
          ? cause.message
          : "Agent settings unavailable. Try again.";
      setCredentialInventory((current) => ({
        ...current,
        [grantId]: {
          credentials: current[grantId]?.credentials ?? [],
          nextCursor: current[grantId]?.nextCursor ?? null,
          loading: false,
          error: message,
        },
      }));
      if (
        cause instanceof AgentGrantsClientError &&
        (cause.status === 401 || cause.status === 403)
      ) {
        abortActive();
        abortCredentialLoads();
        setGrants([]);
        setCredential(null);
        setCredentialInventory({});
        setDenied(true);
      }
    } finally {
      if (credentialLoads.current.get(grantId) === controller)
        credentialLoads.current.delete(grantId);
    }
  }

  async function perform<T>(
    work: (signal: AbortSignal) => Promise<T>,
    receive: (value: T) => void,
  ) {
    if (!owner || denied || active.current) throw new Error("Agent settings are not ready.");
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(null);
    try {
      const result = await work(controller.signal);
      if (controller.signal.aborted) throw new DOMException("Canceled", "AbortError");
      receive(result);
    } catch (cause) {
      if (!controller.signal.aborted) failure(cause);
      throw cause;
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  const mutate = (work: (signal: AbortSignal) => Promise<AgentGrantDto>) =>
    perform(work, (grant) => {
      setGrants((rows) => [grant, ...rows.filter((row) => row.id !== grant.id)]);
      if (grant.revokedAt !== null)
        setCredential((current) => (current?.grantId === grant.id ? null : current));
    });

  async function issueCredential(grantId: string) {
    if (!owner || denied || active.current) throw new Error("Agent settings are not ready.");
    setCredential(null);
    issuing.current = true;
    try {
      await perform((signal) => client.issueCredential(grantId, signal), setCredential);
      await loadCredentials(grantId);
    } finally {
      issuing.current = false;
    }
  }

  async function create(input: AgentGrantFormInput) {
    const canonical = { ...input, capabilities: [...input.capabilities].sort() };
    const payload = JSON.stringify(canonical);
    if (receipt.current?.payload !== payload)
      receipt.current = { payload, id: crypto.randomUUID() };
    const id = receipt.current.id;
    await mutate((signal) => client.create({ ...canonical, id }, signal));
    receipt.current = null;
  }

  return (
    <AgentGrants
      headingContext={headingContext}
      grants={grants}
      loading={loading}
      busy={busy}
      readOnly={!owner || denied}
      error={error}
      onRetry={() => {
        if (active.current) return;
        setLoading(true);
        setError(null);
        setRefresh((value) => value + 1);
      }}
      onCreate={create}
      onRevoke={(id) => mutate((signal) => client.revoke(id, signal))}
      credential={credential}
      onIssueCredential={issueCredential}
      onDismissCredential={() => setCredential(null)}
      onRevokeCredential={async (id, grantId) => {
        await perform(
          (signal) => client.revokeCredential(id, signal),
          () => setCredential(null),
        );
        if (grantId) await loadCredentials(grantId);
      }}
      credentialInventory={credentialInventory}
      onLoadCredentials={loadCredentials}
    />
  );
}
