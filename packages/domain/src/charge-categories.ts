const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_CATEGORIES = 256;
const MAX_MODEL_OUTPUT_BYTES = 32_768;
const MAX_MERCHANT_LENGTH = 256;

export type ChargeCategoryProvenance = "human" | "model" | "rule";
export type ChargeCategoryModelSuggestion = Readonly<{ categoryId: string | null }>;
export type ChargeCategoryBatchSource = Readonly<{ sourceId: string; sourceRevision: number }>;
export type ChargeCategoryBatchSuggestion = ChargeCategoryBatchSource &
  ChargeCategoryModelSuggestion;
export type ChargeCategoryMatchSource = "merchant-rule" | "confirmed-merchant";
export type ChargeCategoryMatch = Readonly<{
  kind: "matched";
  categoryId: string;
  sources: readonly ChargeCategoryMatchSource[];
}>;
export type ChargeCategoryAbstention = Readonly<{
  kind: "abstain";
  reason: "no-match" | "ambiguous" | "conflict";
}>;
export type ChargeCategoryResolution = ChargeCategoryMatch | ChargeCategoryAbstention;

export class InvalidChargeCategoryError extends TypeError {
  override name = "InvalidChargeCategoryError";
}

function fail(message: string): never {
  throw new InvalidChargeCategoryError(message);
}

function validIdentifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !IDENTIFIER.test(value)) fail(`${label} is invalid.`);
  return value;
}

function allowedIds(values: readonly string[]): Set<string> {
  if (!Array.isArray(values) || values.length > MAX_CATEGORIES) fail("Category list is invalid.");
  const result = new Set<string>();
  for (const value of values) {
    const id = validIdentifier(value, "Category id");
    if (result.has(id)) fail("Category list contains a duplicate id.");
    result.add(id);
  }
  return result;
}

/** Accepts only a category identifier. Model output cannot express ledger kinds or amounts. */
export function decodeChargeCategoryModelOutput(
  value: unknown,
  allowedCategoryIds: readonly string[],
): ChargeCategoryModelSuggestion {
  const allowed = allowedIds(allowedCategoryIds);
  let decoded = value;
  if (typeof value === "string") {
    if (new TextEncoder().encode(value).byteLength > MAX_MODEL_OUTPUT_BYTES)
      fail("Model category output is too large.");
    try {
      decoded = JSON.parse(value) as unknown;
    } catch {
      fail("Model category output is not valid JSON.");
    }
  }
  if (decoded === null || typeof decoded !== "object" || Array.isArray(decoded))
    fail("Model category output must be an object.");
  const record = decoded as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || !Object.hasOwn(record, "categoryId"))
    fail("Model category output must contain only categoryId.");
  if (record.categoryId === null) return Object.freeze({ categoryId: null });
  const categoryId = validIdentifier(record.categoryId, "Category id");
  if (!allowed.has(categoryId))
    fail("Model category output is outside the allowed household categories.");
  return Object.freeze({ categoryId });
}

/** Validates a bounded model batch against the exact source revisions supplied to the model. */
export function decodeChargeCategoryBatchOutput(
  value: unknown,
  sources: readonly ChargeCategoryBatchSource[],
  allowedCategoryIds: readonly string[],
): readonly ChargeCategoryBatchSuggestion[] {
  if (!Array.isArray(sources) || sources.length < 1 || sources.length > 100)
    fail("Charge category source batch must contain 1 to 100 sources.");
  const expected = new Map<string, number>();
  for (const source of sources) {
    const sourceId = validIdentifier(source.sourceId, "Source id");
    if (
      !Number.isSafeInteger(source.sourceRevision) ||
      source.sourceRevision < 1 ||
      expected.has(sourceId)
    )
      fail("Charge category source batch is invalid.");
    expected.set(sourceId, source.sourceRevision);
  }
  let decoded = value;
  if (typeof value === "string") {
    if (new TextEncoder().encode(value).byteLength > MAX_MODEL_OUTPUT_BYTES)
      fail("Model category output is too large.");
    try {
      decoded = JSON.parse(value) as unknown;
    } catch {
      fail("Model category output is not valid JSON.");
    }
  }
  if (!Array.isArray(decoded) || decoded.length !== sources.length)
    fail("Model category output must answer each source in its batch.");
  const seen = new Set<string>();
  const result = decoded.map((item) => {
    if (item === null || typeof item !== "object" || Array.isArray(item))
      fail("Model category output item must be an object.");
    const record = item as Record<string, unknown>;
    if (
      Object.keys(record).length !== 3 ||
      !Object.hasOwn(record, "sourceId") ||
      !Object.hasOwn(record, "sourceRevision") ||
      !Object.hasOwn(record, "categoryId")
    )
      fail("Model category output item has an invalid shape.");
    const sourceId = validIdentifier(record.sourceId, "Source id");
    if (seen.has(sourceId) || expected.get(sourceId) !== record.sourceRevision)
      fail("Model category output source identity or revision does not match the batch.");
    seen.add(sourceId);
    const suggestion = decodeChargeCategoryModelOutput(
      { categoryId: record.categoryId },
      allowedCategoryIds,
    );
    return Object.freeze({
      sourceId,
      sourceRevision: Number(record.sourceRevision),
      ...suggestion,
    });
  });
  return Object.freeze(result);
}

/** Normalize merchant text for exact household matching; this does not infer a category. */
export function normalizeChargeMerchant(value: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_MERCHANT_LENGTH ||
    hasControlCharacters(value)
  )
    fail("Merchant description is invalid.");
  const normalized = value
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("en-US")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (!normalized) fail("Merchant description has no matchable characters.");
  return normalized;
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0)!;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** Exact merchant evidence must agree. Empty, conflicting, or multi-category evidence abstains. */
export function resolveChargeCategoryMatch(
  input: Readonly<{
    merchantKey: string;
    rules: readonly Readonly<{ merchantKey: string; categoryId: string }>[];
    confirmedMatches: readonly Readonly<{ merchantKey: string; categoryId: string }>[];
    allowedCategoryIds: readonly string[];
  }>,
): ChargeCategoryResolution {
  const merchantKey = normalizeChargeMerchant(input.merchantKey);
  const allowed = allowedIds(input.allowedCategoryIds);
  if (
    !Array.isArray(input.rules) ||
    input.rules.length > 256 ||
    !Array.isArray(input.confirmedMatches) ||
    input.confirmedMatches.length > 1_000
  )
    fail("Merchant matching evidence exceeds its limit.");

  const ruleIds = new Set<string>();
  for (const rule of input.rules) {
    if (normalizeChargeMerchant(rule.merchantKey) !== merchantKey) continue;
    const categoryId = validIdentifier(rule.categoryId, "Rule category id");
    if (!allowed.has(categoryId)) continue;
    ruleIds.add(categoryId);
  }
  const confirmedIds = new Set<string>();
  for (const match of input.confirmedMatches) {
    if (normalizeChargeMerchant(match.merchantKey) !== merchantKey) continue;
    const categoryId = validIdentifier(match.categoryId, "Confirmed category id");
    if (allowed.has(categoryId)) confirmedIds.add(categoryId);
  }
  if (ruleIds.size > 1 || confirmedIds.size > 1)
    return Object.freeze({ kind: "abstain", reason: "ambiguous" });
  const allIds = new Set([...ruleIds, ...confirmedIds]);
  if (allIds.size > 1) return Object.freeze({ kind: "abstain", reason: "conflict" });
  const categoryId = allIds.values().next().value as string | undefined;
  if (!categoryId) return Object.freeze({ kind: "abstain", reason: "no-match" });
  const sources: ChargeCategoryMatchSource[] = [];
  if (ruleIds.has(categoryId)) sources.push("merchant-rule");
  if (confirmedIds.has(categoryId)) sources.push("confirmed-merchant");
  return Object.freeze({ kind: "matched", categoryId, sources: Object.freeze(sources) });
}
