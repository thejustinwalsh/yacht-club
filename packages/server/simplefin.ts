const ALLOWED_HOSTS = new Set([
  "bridge.simplefin.org",
  "beta-bridge.simplefin.org",
]);
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 10_000;
const AMOUNT = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export type SimpleFinFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;
export type SimpleFinCredential = Readonly<{
  origin: string;
  user: string;
  password: string;
  accessPath: string;
}>;
export type SimpleFinTransaction = Readonly<{
  id: string;
  amount: string;
  posted: number;
  pending: boolean;
  description: string;
}>;
export type SimpleFinAccount = Readonly<{
  id: string;
  connectionId: string;
  name: string;
  currency: string;
  balance: string;
  availableBalance?: string;
  balanceDate: number;
  transactions: readonly SimpleFinTransaction[];
  metadata: Readonly<Record<string, unknown>>;
}>;
export type SimpleFinConnection = Readonly<{
  connectionId: string;
  name: string;
  organizationId?: string;
  organizationUrl?: string;
}>;
export type SimpleFinErrorItem = Readonly<{
  code: string;
  message: string;
  connectionId?: string;
  accountId?: string;
}>;
export type SimpleFinAccounts = Readonly<{
  accounts: readonly SimpleFinAccount[];
  connections: readonly SimpleFinConnection[];
  errors: readonly SimpleFinErrorItem[];
}>;
export type SimpleFinOptions = Readonly<{
  fetchImpl?: SimpleFinFetch;
  timeoutMs?: number;
}>;

export class SimpleFinError extends Error {
  override name = "SimpleFinError";
}

function safeUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SimpleFinError("SimpleFIN URL is invalid.");
  }
  if (
    url.protocol !== "https:" ||
    !ALLOWED_HOSTS.has(url.hostname) ||
    url.username ||
    url.password
  )
    throw new SimpleFinError("SimpleFIN URL is not permitted.");
  return url;
}

export function validateSetupToken(token: string): URL {
  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(token) ||
    token.length > 4096 ||
    token.length % 4 !== 0
  )
    throw new SimpleFinError("SimpleFIN setup token is invalid.");
  let decoded: string;
  try {
    decoded = Buffer.from(token, "base64").toString("utf8");
  } catch {
    throw new SimpleFinError("SimpleFIN setup token is invalid.");
  }
  const url = safeUrl(decoded);
  if (
    url.port ||
    url.search ||
    url.hash ||
    !/^\/simplefin\/claim\/[^/]+$/.test(url.pathname)
  )
    throw new SimpleFinError("SimpleFIN setup token is invalid.");
  return url;
}

async function readText(
  response: Response,
  limit = MAX_RESPONSE_BYTES,
): Promise<string> {
  if (!response.ok)
    throw new SimpleFinError(
      response.status === 403
        ? "SimpleFIN authorization was rejected."
        : "SimpleFIN request failed.",
    );
  const reader = response.body?.getReader();
  if (!reader) throw new SimpleFinError("SimpleFIN response is empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > limit) {
      await reader.cancel();
      throw new SimpleFinError("SimpleFIN response is too large.");
    }
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new SimpleFinError("SimpleFIN response is too large.");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size).toString("utf8");
}
async function readJson(response: Response): Promise<unknown> {
  const text = await readText(response);
  try {
    return JSON.parse(text);
  } catch {
    throw new SimpleFinError("SimpleFIN returned malformed JSON.");
  }
}
function validateCredential(input: SimpleFinCredential): void {
  if (
    !input ||
    ![...ALLOWED_HOSTS].some((host) => input.origin === `https://${host}`) ||
    input.accessPath !== "/simplefin" ||
    typeof input.user !== "string" ||
    typeof input.password !== "string" ||
    !input.user ||
    !input.password ||
    input.user.length > 2048 ||
    input.password.length > 2048 ||
    /[:\u0000-\u001f\u007f]/.test(input.user) ||
    /[\u0000-\u001f\u007f]/.test(input.password)
  ) {
    throw new SimpleFinError("SimpleFIN credential is invalid.");
  }
}

function credential(value: unknown): SimpleFinCredential {
  if (typeof value !== "string" || value.length > 4096)
    throw new SimpleFinError("SimpleFIN claim response is invalid.");
  let url: URL;
  try {
    url = new URL(value);
    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    if (
      url.protocol !== "https:" ||
      !ALLOWED_HOSTS.has(url.hostname) ||
      url.port ||
      url.search ||
      url.hash ||
      !user ||
      !password ||
      url.pathname !== "/simplefin"
    )
      throw new Error();
    const result = {
      origin: url.origin,
      user,
      password,
      accessPath: "/simplefin",
    };
    validateCredential(result);
    return Object.freeze(result);
  } catch {
    throw new SimpleFinError("SimpleFIN access credential is invalid.");
  }
}

function amount(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length > 128 || !AMOUNT.test(value))
    throw new SimpleFinError(`SimpleFIN ${label} is invalid.`);
  return value;
}

function normalizeAccounts(value: unknown): SimpleFinAccounts {
  if (
    !value ||
    typeof value !== "object" ||
    !Array.isArray((value as Record<string, unknown>).accounts)
  )
    throw new SimpleFinError("SimpleFIN accounts response is invalid.");
  const root = value as Record<string, unknown>;
  if (
    (root.connections !== undefined && !Array.isArray(root.connections)) ||
    (root.errlist !== undefined && !Array.isArray(root.errlist)) ||
    (root.errors !== undefined && !Array.isArray(root.errors))
  )
    throw new SimpleFinError("SimpleFIN response status is invalid.");
  // Never promote a legacy error response to a complete v2 snapshot.
  if (Array.isArray(root.errors) && root.errors.length > 0)
    throw new SimpleFinError("SimpleFIN returned legacy provider errors.");
  const accounts = (root.accounts as unknown[]).map((item) => {
    if (!item || typeof item !== "object")
      throw new SimpleFinError("SimpleFIN account is invalid.");
    const row = item as Record<string, unknown>;
    if (
      typeof row.id !== "string" ||
      typeof row.conn_id !== "string" ||
      !row.conn_id ||
      typeof row.name !== "string" ||
      typeof row.currency !== "string"
    )
      throw new SimpleFinError("SimpleFIN account is invalid.");
    const transactions = Array.isArray(row.transactions)
      ? row.transactions.map((tx) => {
          if (!tx || typeof tx !== "object")
            throw new SimpleFinError("SimpleFIN transaction is invalid.");
          const t = tx as Record<string, unknown>;
          if (
            typeof t.id !== "string" ||
            typeof t.description !== "string" ||
            typeof t.posted !== "number" ||
            !Number.isSafeInteger(t.posted) ||
            (typeof t.pending !== "boolean" && t.pending !== undefined)
          )
            throw new SimpleFinError("SimpleFIN transaction is invalid.");
          return Object.freeze({
            id: t.id,
            amount: amount(t.amount, "transaction amount"),
            description: t.description,
            posted: t.posted,
            pending: t.pending ?? false,
          });
        })
      : [];
    if (row.transactions !== undefined && !Array.isArray(row.transactions))
      throw new SimpleFinError("SimpleFIN transactions are invalid.");
    if (
      typeof row["balance-date"] !== "number" ||
      !Number.isSafeInteger(row["balance-date"])
    )
      throw new SimpleFinError("SimpleFIN balance date is invalid.");
    return Object.freeze({
      id: row.id,
      connectionId: row.conn_id,
      name: row.name,
      currency: row.currency,
      balance: amount(row.balance, "balance"),
      availableBalance:
        row["available-balance"] === undefined
          ? undefined
          : amount(row["available-balance"], "available balance"),
      balanceDate: row["balance-date"],
      transactions: Object.freeze(transactions),
      metadata: Object.freeze({}),
    });
  });
  const connections = Array.isArray(root.connections)
    ? root.connections.map((c) => {
        const x = c as Record<string, unknown>;
        if (!x || typeof x.conn_id !== "string" || typeof x.name !== "string")
          throw new SimpleFinError("SimpleFIN connection is invalid.");
        return Object.freeze({
          connectionId: x.conn_id,
          name: x.name,
          organizationId: typeof x.org_id === "string" ? x.org_id : undefined,
          organizationUrl:
            typeof x.org_url === "string" ? x.org_url : undefined,
        });
      })
    : [];
  const errors = Array.isArray(root.errlist)
    ? root.errlist.map((e) => {
        const x = e as Record<string, unknown>;
        if (!x || typeof x.code !== "string" || typeof x.msg !== "string")
          throw new SimpleFinError("SimpleFIN error is invalid.");
        return Object.freeze({
          code: x.code,
          message: x.msg,
          connectionId: typeof x.conn_id === "string" ? x.conn_id : undefined,
          accountId:
            typeof x.account_id === "string" ? x.account_id : undefined,
        });
      })
    : [];
  return Object.freeze({
    accounts: Object.freeze(accounts),
    connections: Object.freeze(connections),
    errors: Object.freeze(errors),
  });
}

export class SimpleFinTransport {
  readonly #fetch: SimpleFinFetch;
  readonly #timeoutMs: number;
  constructor(options: SimpleFinOptions = {}) {
    this.#fetch = options.fetchImpl ?? fetch;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isSafeInteger(this.#timeoutMs) || this.#timeoutMs < 1)
      throw new TypeError("SimpleFIN timeout must be positive.");
  }
  async claimSetupToken(token: string): Promise<SimpleFinCredential> {
    const url = validateSetupToken(token);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      return credential(
        await readText(
          await this.#fetch(url, {
            method: "POST",
            redirect: "error",
            headers: { accept: "text/plain" },
            signal: controller.signal,
          }),
          4096,
        ),
      );
    } catch (error) {
      if (error instanceof SimpleFinError) throw error;
      throw new SimpleFinError("SimpleFIN claim failed.");
    } finally {
      clearTimeout(timer);
    }
  }
  async fetchAccounts(
    input: SimpleFinCredential,
    window: Readonly<{ startDate: number; endDate: number }>,
  ): Promise<SimpleFinAccounts> {
    if (
      !Number.isSafeInteger(window.startDate) ||
      !Number.isSafeInteger(window.endDate) ||
      window.startDate < 0 ||
      window.endDate < window.startDate ||
      window.endDate - window.startDate > 90 * 86400
    )
      throw new SimpleFinError("SimpleFIN fetch window is invalid.");
    validateCredential(input);
    const url = new URL(
      input.accessPath.replace(/\/$/, "") + "/accounts",
      input.origin,
    );
    url.searchParams.set("version", "2");
    url.searchParams.set("start-date", String(window.startDate));
    url.searchParams.set("end-date", String(window.endDate));
    if (url.origin !== input.origin || url.username || url.password)
      throw new SimpleFinError("SimpleFIN credential is invalid.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      return normalizeAccounts(
        await readJson(
          await this.#fetch(url, {
            method: "GET",
            redirect: "error",
            headers: {
              accept: "application/json",
              authorization: `Basic ${Buffer.from(`${input.user}:${input.password}`).toString("base64")}`,
            },
            signal: controller.signal,
          }),
        ),
      );
    } catch (error) {
      if (error instanceof SimpleFinError) throw error;
      throw new SimpleFinError("SimpleFIN account fetch failed.");
    } finally {
      clearTimeout(timer);
    }
  }
}
