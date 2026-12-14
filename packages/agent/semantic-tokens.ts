import { moneyToSpeech, dateToSpeech, normalizeSpeechText } from "./speech-text.ts";

/**
 * A deliberately small, provider-neutral value contract for assistant
 * rendering. Tokens are plain text, never HTML, SSML, selectors, or aria data.
 */
export type SemanticToken = Readonly<
  | {
      kind: "money";
      currency: string;
      value: string;
      display: string;
      speech: string;
    }
  | { kind: "date"; value: string; display: string; speech: string }
  | { kind: "percent"; value: string; display: string; speech: string }
  | { kind: "identifier"; value: string; display: string; speech: string }
>;

export type SemanticTextSegment = Readonly<
  { kind: "text"; value: string } | { kind: "token"; token: SemanticToken }
>;

const TOKEN = /\[\[(money|date|percent|identifier)\|([^\]|]{1,128})(?:\|([^\]]{1,256}))?\]\]/g;
const CURRENCY = /^[A-Z]{3}$/;
const MONEY = /^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;
const PERCENT = /^-?(?:0|[1-9]\d*)(?:\.\d{1,4})?$/;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
function identifierSpeech(value: string): string {
  const prefix = /^(transaction|txn|payment|invoice|inv|reference|ref|account|acct)(?:[-_.:]|$)/i
    .exec(value)?.[1]
    ?.toLowerCase();
  if (prefix === "transaction" || prefix === "txn") return "transaction ID";
  if (prefix === "invoice" || prefix === "inv") return "invoice number";
  if (prefix === "reference" || prefix === "ref") return "reference number";
  if (prefix === "account" || prefix === "acct") return "account reference";
  if (prefix === "payment") return "payment reference";
  return "reference number";
}

function token(kind: string, first: string, second: string | undefined): SemanticToken | null {
  if (kind === "money" && second !== undefined && CURRENCY.test(first) && MONEY.test(second))
    try {
      return {
        kind,
        currency: first,
        value: second,
        display: `${first} ${second}`,
        speech: moneyToSpeech(second, first),
      };
    } catch {
      return null;
    }
  if (kind === "date" && second === undefined) {
    const speech = dateToSpeech(first);
    if (speech) return { kind, value: first, display: first, speech };
  }
  if (kind === "percent" && second === undefined && PERCENT.test(first))
    return {
      kind,
      value: first,
      display: `${first}%`,
      speech: normalizeSpeechText(`${first}%`),
    };
  if (kind === "identifier" && second === undefined && IDENTIFIER.test(first))
    return {
      kind,
      value: first,
      display: first,
      speech: identifierSpeech(first),
    };
  return null;
}

/** Parse only the strict token forms; malformed or unknown tokens remain text. */
export function parseSemanticText(input: string): readonly SemanticTextSegment[] {
  if (typeof input !== "string" || input.length === 0)
    return input === "" ? [] : [{ kind: "text", value: String(input) }];
  const segments: SemanticTextSegment[] = [];
  let cursor = 0;
  for (const match of input.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    if (start > cursor) segments.push({ kind: "text", value: input.slice(cursor, start) });
    const parsed = token(match[1]!, match[2]!, match[3]);
    if (!parsed) segments.push({ kind: "text", value: match[0] });
    else segments.push({ kind: "token", token: parsed });
    cursor = start + match[0].length;
  }
  if (cursor < input.length) segments.push({ kind: "text", value: input.slice(cursor) });
  return segments;
}

/** Plain DOM projection. A token split across deltas stays hidden until closed. */
export function projectSemanticText(input: string, final = true): string {
  const open = input.lastIndexOf("[[");
  const close = input.lastIndexOf("]]");
  const pendingStart = open > close ? open : input.endsWith("[") ? input.length - 1 : -1;
  const parsed = parseSemanticText(
    pendingStart >= 0 && !final ? input.slice(0, pendingStart) : input,
  );
  const projected = parsed
    .map((segment) => (segment.kind === "text" ? segment.value : segment.token.display))
    .join("");
  return projected;
}

/** Speech projection removes token syntax before shared narration normalization. */
export function projectSemanticSpeech(input: string): string {
  return parseSemanticText(input)
    .map((segment) => (segment.kind === "text" ? segment.value : segment.token.speech))
    .join("");
}
