import type { MoneyDto } from "./money.ts";

/** Provider data is kept separate from canonical ledger classifications. */
export type ProviderName = "simplefin";
export type ProviderRecordStatus = "pending" | "posted";

export type ProviderAccountInput = Readonly<{
  provider: ProviderName;
  providerConnectionId: string;
  providerAccountId: string;
  name: string;
  currency: string;
  balanceMajor: string;
  observedAt: string;
}>;

export type StagedProviderAccount = Readonly<
  ProviderAccountInput & {
    sourceAccountId: string;
    balance: MoneyDto;
  }
>;

export type ProviderTransactionInput = Readonly<{
  provider: ProviderName;
  providerConnectionId: string;
  providerAccountId: string;
  providerTransactionId: string;
  /** Our staging revision; corrections retain the provider transaction id and advance it. */
  revision: number;
  postedAt: string;
  amountMajor: string;
  currency: string;
  pending: boolean;
  description?: string;
}>;

export type StagedProviderTransaction = Readonly<
  ProviderTransactionInput & {
    sourceId: string;
    supersedesSourceId?: string;
    amount: MoneyDto;
    status: ProviderRecordStatus;
    /** Reconciliation must choose the canonical classification later. */
    classification: "unclassified";
  }
>;

export const SUPPORTED_PROVIDER_CURRENCY_EXPONENTS = Object.freeze({ USD: 2 });

const MAX_TEXT_LENGTH = 256;
function opaque(value: string, label: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.trim() !== value ||
    value.length > MAX_TEXT_LENGTH
  )
    throw new TypeError(`${label} is required.`);
  return value;
}
function provider(value: ProviderName): ProviderName {
  if (value !== "simplefin") throw new TypeError("Unsupported provider.");
  return value;
}
function instant(value: string, label: string): string {
  const text = opaque(value, label);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(text) ||
    Number.isNaN(Date.parse(text))
  )
    throw new TypeError(`${label} must be a valid UTC instant.`);
  return text;
}

function sourceKey(
  provider: ProviderName,
  connectionId: string,
  accountId: string,
  transactionId: string,
  revision: number,
): string {
  return [provider, connectionId, accountId, transactionId, String(revision)]
    .map((part) => `${part.length}:${part}`)
    .join("");
}

export function providerSourceAccountId(
  provider: ProviderName,
  providerConnectionId: string,
  providerAccountId: string,
): string {
  return `provider-account:${sourceKey(provider, opaque(providerConnectionId, "Provider connection id"), opaque(providerAccountId, "Provider account id"), "", 0)}`;
}

export function providerSourceId(
  input: Pick<
    ProviderTransactionInput,
    | "provider"
    | "providerConnectionId"
    | "providerAccountId"
    | "providerTransactionId"
    | "revision"
  >,
): string {
  provider(input.provider);
  if (!Number.isSafeInteger(input.revision) || input.revision < 1)
    throw new RangeError("Provider revision must be a positive safe integer.");
  return `provider-source:${sourceKey(input.provider, opaque(input.providerConnectionId, "Provider connection id"), opaque(input.providerAccountId, "Provider account id"), opaque(input.providerTransactionId, "Provider transaction id"), input.revision)}`;
}

function minorFromMajor(value: string, currency: string): string {
  const code = opaque(currency, "Currency").toUpperCase();
  const exponent = Object.hasOwn(SUPPORTED_PROVIDER_CURRENCY_EXPONENTS, code)
    ? SUPPORTED_PROVIDER_CURRENCY_EXPONENTS[code as "USD"]
    : undefined;
  if (exponent === undefined)
    throw new RangeError(
      `Provider currency ${code} is unsupported; no exponent is configured.`,
    );
  const major = opaque(value, "Amount");
  if (major.replace("-", "").replace(".", "").length > 30)
    throw new RangeError("Provider amount is too long.");
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(major))
    throw new TypeError("Provider amount must be a canonical decimal string.");
  const negative = major.startsWith("-");
  const unsigned = negative ? major.slice(1) : major;
  const [whole, fraction = ""] = unsigned.split(".");
  if (fraction.length > exponent && /[1-9]/.test(fraction.slice(exponent)))
    throw new RangeError(
      `Provider amount has more than ${exponent} fractional digits for ${code}.`,
    );
  const minor =
    BigInt(whole) * 10n ** BigInt(exponent) +
    BigInt((fraction + "0".repeat(exponent)).slice(0, exponent) || "0");
  return (negative ? -minor : minor).toString();
}

export function stageProviderAccount(
  input: ProviderAccountInput,
): StagedProviderAccount {
  provider(input.provider);
  if (typeof input.providerConnectionId !== "string")
    throw new TypeError("Provider connection id is required.");
  const currency = opaque(input.currency, "Currency").toUpperCase();
  const providerConnectionId = opaque(
    input.providerConnectionId,
    "Provider connection id",
  );
  const providerAccountId = opaque(
    input.providerAccountId,
    "Provider account id",
  );
  return Object.freeze({
    provider: input.provider,
    providerConnectionId,
    providerAccountId,
    name: opaque(input.name, "Account name"),
    currency,
    balanceMajor: opaque(input.balanceMajor, "Balance"),
    observedAt: instant(input.observedAt, "Observed timestamp"),
    sourceAccountId: providerSourceAccountId(
      input.provider,
      providerConnectionId,
      providerAccountId,
    ),
    balance: { currency, minor: minorFromMajor(input.balanceMajor, currency) },
  });
}

export function stageProviderTransaction(
  input: ProviderTransactionInput,
  priorRevision?: number,
): StagedProviderTransaction {
  provider(input.provider);
  if (typeof input.pending !== "boolean")
    throw new TypeError("Pending must be boolean.");
  const sourceId = providerSourceId(input);
  const supersedesSourceId =
    priorRevision === undefined
      ? undefined
      : providerSourceId({ ...input, revision: priorRevision });
  if (
    priorRevision !== undefined &&
    (!Number.isSafeInteger(priorRevision) ||
      priorRevision < 1 ||
      priorRevision >= input.revision)
  )
    throw new RangeError(
      "A correction revision must supersede an earlier revision.",
    );
  const currency = opaque(input.currency, "Currency").toUpperCase();
  const providerConnectionId = opaque(
    input.providerConnectionId,
    "Provider connection id",
  );
  const providerAccountId = opaque(
    input.providerAccountId,
    "Provider account id",
  );
  const providerTransactionId = opaque(
    input.providerTransactionId,
    "Provider transaction id",
  );
  return Object.freeze({
    provider: input.provider,
    providerConnectionId,
    providerAccountId,
    providerTransactionId,
    revision: input.revision,
    postedAt: instant(input.postedAt, "Posted timestamp"),
    amountMajor: opaque(input.amountMajor, "Amount"),
    pending: input.pending,
    currency,
    sourceId,
    ...(supersedesSourceId ? { supersedesSourceId } : {}),
    amount: { currency, minor: minorFromMajor(input.amountMajor, currency) },
    status: input.pending ? "pending" : "posted",
    classification: "unclassified",
  });
}
