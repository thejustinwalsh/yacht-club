import type { Capability } from "../../security/access.ts";

const capabilities = ["read", "import:write", "budget:write", "projection:write"] as const;
const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const maxText = 512;
const maxResponseBytes = 262_144;

export type AgentGrantDto = Readonly<{
  id: string;
  agentId: string;
  householdId: string;
  issuer: string;
  subject: string;
  capabilities: readonly Capability[];
  revokedAt: string | null;
  expiresAt: string | null;
}>;

export type CreateAgentGrantInput = Readonly<{
  id: string;
  agentId: string;
  principal: Readonly<{ issuer: string; subject: string }>;
  capabilities: readonly Capability[];
  expiresAt: string | null;
}>;

export type IssuedAgentCredential = Readonly<{
  credentialId: string;
  token: string;
  grantId: string;
  agentId: string;
}>;

export type AgentCredentialDto = Readonly<{
  credentialId: string;
  grantId: string;
  createdAt: string;
  revokedAt: string | null;
}>;

export type AgentCredentialPage = Readonly<{
  credentials: readonly AgentCredentialDto[];
  nextCursor: string | null;
}>;

export class AgentGrantsClientError extends Error {
  override name = "AgentGrantsClientError";
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Fetcher = NonNullable<typeof globalThis.fetch>;

function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...keys].sort().join(",")
  );
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxText;
}

function date(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !value.endsWith("Z"))
    throw new TypeError("Invalid agent grant response.");
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== value)
    throw new TypeError("Invalid agent grant response.");
  return value;
}

function grant(value: unknown): AgentGrantDto {
  if (
    !exact(value, [
      "agentId",
      "capabilities",
      "expiresAt",
      "householdId",
      "id",
      "issuer",
      "revokedAt",
      "subject",
    ])
  )
    throw new TypeError("Invalid agent grant response.");
  const id = value.id as string;
  const agentId = value.agentId as string;
  if (
    typeof value.id !== "string" ||
    typeof value.agentId !== "string" ||
    !identifier.test(value.id) ||
    !identifier.test(value.agentId) ||
    !text(value.householdId) ||
    !text(value.issuer) ||
    !text(value.subject) ||
    !Array.isArray(value.capabilities) ||
    value.capabilities.length === 0 ||
    value.capabilities.length > capabilities.length ||
    new Set(value.capabilities).size !== value.capabilities.length ||
    value.capabilities.some((item) => !capabilities.includes(item as Capability))
  )
    throw new TypeError("Invalid agent grant response.");
  return Object.freeze({
    id,
    agentId,
    householdId: value.householdId,
    issuer: value.issuer,
    subject: value.subject,
    capabilities: Object.freeze([...value.capabilities] as Capability[]),
    revokedAt: date(value.revokedAt),
    expiresAt: date(value.expiresAt),
  });
}

function validIdentifier(value: unknown): value is string {
  return typeof value === "string" && identifier.test(value);
}

function credential(value: unknown, expectedGrantId: string): AgentCredentialDto {
  if (!exact(value, ["createdAt", "credentialId", "grantId", "revokedAt"]))
    throw new TypeError("Invalid credential inventory response.");
  if (!validIdentifier(value.credentialId) || value.grantId !== expectedGrantId)
    throw new TypeError("Invalid credential inventory response.");
  if (typeof value.createdAt !== "string" || date(value.createdAt) === null)
    throw new TypeError("Invalid credential inventory response.");
  const revokedAt = date(value.revokedAt);
  return Object.freeze({
    credentialId: value.credentialId,
    grantId: expectedGrantId,
    createdAt: value.createdAt,
    revokedAt,
  });
}

function credentialPage(
  value: unknown,
  expectedGrantId: string,
  requestedCursor?: string,
): AgentCredentialPage {
  if (
    !exact(value, ["credentials", "nextCursor"]) ||
    !Array.isArray(value.credentials) ||
    value.credentials.length > 100 ||
    (value.nextCursor !== null && !validIdentifier(value.nextCursor))
  )
    throw new TypeError("Invalid credential inventory response.");
  const ids = new Set<string>();
  const credentials = value.credentials.map((item) => {
    const parsed = credential(item, expectedGrantId);
    if (parsed.credentialId === requestedCursor)
      throw new TypeError("Invalid credential inventory response.");
    if (ids.has(parsed.credentialId)) throw new TypeError("Invalid credential inventory response.");
    ids.add(parsed.credentialId);
    return parsed;
  });
  if (
    value.nextCursor !== null &&
    (credentials.length === 0 ||
      value.nextCursor === requestedCursor ||
      value.nextCursor !== credentials[credentials.length - 1]?.credentialId)
  )
    throw new TypeError("Invalid credential inventory response.");
  return Object.freeze({ credentials: Object.freeze(credentials), nextCursor: value.nextCursor });
}

function responseError(status: number): AgentGrantsClientError {
  const message =
    status === 401
      ? "Sign in to manage agents."
      : status === 403
        ? "Owner access required."
        : status === 409
          ? "This grant request conflicts with an existing grant."
          : status === 404
            ? "Grant not found."
            : "Agent settings unavailable.";
  return new AgentGrantsClientError(status, message);
}

async function boundedResponseText(response: Response, signal?: AbortSignal): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader)
    throw new AgentGrantsClientError(500, "Agent settings returned an invalid response.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxResponseBytes) {
        await reader.cancel();
        throw new AgentGrantsClientError(500, "Agent settings returned an invalid response.");
      }
      chunks.push(next.value);
    }
  } catch (error) {
    if (error instanceof AgentGrantsClientError) throw error;
    if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError"))
      throw error;
    throw new AgentGrantsClientError(500, "Agent settings returned an invalid response.");
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function createAgentGrantsClient(options: Readonly<{ fetch?: Fetcher }> = {}) {
  const fetcher = options.fetch ?? globalThis.fetch;
  async function request(
    body: unknown,
    signal?: AbortSignal,
    path: "/api/agent/grants" | "/api/agent/credentials" = "/api/agent/grants",
  ): Promise<unknown> {
    const response = await fetcher(path, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) throw responseError(response.status);
    try {
      const payload = await boundedResponseText(response, signal);
      return JSON.parse(payload);
    } catch (error) {
      if (error instanceof AgentGrantsClientError) throw error;
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError"))
        throw error;
      throw new AgentGrantsClientError(500, "Agent settings returned an invalid response.");
    }
  }
  return Object.freeze({
    async listCredentials(
      grantId: string,
      cursor?: string,
      signal?: AbortSignal,
    ): Promise<AgentCredentialPage> {
      if (!validIdentifier(grantId)) throw new TypeError("Invalid grant ID.");
      if (cursor !== undefined && !validIdentifier(cursor))
        throw new TypeError("Invalid credential cursor.");
      const body =
        cursor === undefined ? { action: "list", grantId } : { action: "list", grantId, cursor };
      const value = await request(body, signal, "/api/agent/credentials");
      try {
        return credentialPage(value, grantId, cursor);
      } catch (error) {
        if (error instanceof AgentGrantsClientError) throw error;
        throw new AgentGrantsClientError(500, "Credential inventory response was invalid.");
      }
    },
    async issueCredential(grantId: string, signal?: AbortSignal): Promise<IssuedAgentCredential> {
      const value = await request({ grantId }, signal, "/api/agent/credentials");
      if (
        !exact(value, ["credentialId", "token", "grantId", "agentId"]) ||
        typeof value.credentialId !== "string" ||
        !identifier.test(value.credentialId) ||
        value.grantId !== grantId ||
        typeof value.agentId !== "string" ||
        !identifier.test(value.agentId) ||
        typeof value.token !== "string" ||
        !/^yca_[A-Za-z0-9_-]{43}$/.test(value.token)
      ) {
        throw new AgentGrantsClientError(
          500,
          "Credential response was invalid. Revoke the grant before issuing another token.",
        );
      }
      return Object.freeze({
        credentialId: value.credentialId,
        grantId,
        agentId: value.agentId,
        token: value.token,
      });
    },
    async revokeCredential(credentialId: string, signal?: AbortSignal): Promise<void> {
      const value = await request(
        { action: "revoke", credentialId },
        signal,
        "/api/agent/credentials",
      );
      if (
        !exact(value, ["credentialId", "revokedAt"]) ||
        value.credentialId !== credentialId ||
        date(value.revokedAt) === null
      ) {
        throw new AgentGrantsClientError(500, "Credential revocation could not be confirmed.");
      }
    },
    async list(signal?: AbortSignal): Promise<readonly AgentGrantDto[]> {
      const value = await request({ action: "list" }, signal);
      if (!exact(value, ["grants"]) || !Array.isArray(value.grants))
        throw new TypeError("Invalid agent grant response.");
      return Object.freeze(value.grants.map(grant));
    },
    async create(input: CreateAgentGrantInput, signal?: AbortSignal): Promise<AgentGrantDto> {
      const value = await request(
        {
          action: "create",
          id: input.id,
          agentId: input.agentId,
          principal: input.principal,
          capabilities: input.capabilities,
          expiresAt: input.expiresAt,
        },
        signal,
      );
      if (!exact(value, ["grant"])) throw new TypeError("Invalid agent grant response.");
      return grant(value.grant);
    },
    async revoke(id: string, signal?: AbortSignal): Promise<AgentGrantDto> {
      const value = await request({ action: "revoke", id }, signal);
      if (!exact(value, ["grant"])) throw new TypeError("Invalid agent grant response.");
      return grant(value.grant);
    },
  });
}
