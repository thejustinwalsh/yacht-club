/** Plain-text narration only: never HTML, SSML, or executable markup. */
const small = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const scales = ["", "thousand", "million", "billion", "trillion", "quadrillion", "quintillion"];
export function integerToSpeech(value: bigint): string {
  if (value < 0n) return `minus ${integerToSpeech(-value)}`;
  if (value === 0n) return "zero";
  if (value >= 1000n ** BigInt(scales.length))
    return [...String(value)].map((d) => small[Number(d)]).join(" ");
  const groups: string[] = [];
  let scale = 0;
  while (value > 0n) {
    let part = Number(value % 1000n);
    const words: string[] = [];
    if (part >= 100) {
      words.push(small[Math.floor(part / 100)]!, "hundred");
      part %= 100;
    }
    if (part >= 20) {
      words.push(tens[Math.floor(part / 10)]!);
      part %= 10;
    }
    if (part > 0) words.push(small[part]!);
    if (words.length) groups.unshift([...words, scales[scale]].filter(Boolean).join(" "));
    value /= 1000n;
    scale++;
  }
  return groups.join(" ");
}
const currencies = {
  USD: ["dollar", "dollars", "cent", "cents"],
  CAD: ["Canadian dollar", "Canadian dollars", "cent", "cents"],
  AUD: ["Australian dollar", "Australian dollars", "cent", "cents"],
  EUR: ["euro", "euros", "cent", "cents"],
  GBP: ["pound", "pounds", "penny", "pence"],
  JPY: ["yen", "yen", "", ""],
} as const;
export type SpeechCurrency = keyof typeof currencies;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;
const ORDINALS: Record<number, string> = {
  1: "first",
  2: "second",
  3: "third",
  4: "fourth",
  5: "fifth",
  6: "sixth",
  7: "seventh",
  8: "eighth",
  9: "ninth",
  10: "tenth",
  11: "eleventh",
  12: "twelfth",
  13: "thirteenth",
  14: "fourteenth",
  15: "fifteenth",
  16: "sixteenth",
  17: "seventeenth",
  18: "eighteenth",
  19: "nineteenth",
  20: "twentieth",
  21: "twenty-first",
  22: "twenty-second",
  23: "twenty-third",
  24: "twenty-fourth",
  25: "twenty-fifth",
  26: "twenty-sixth",
  27: "twenty-seventh",
  28: "twenty-eighth",
  29: "twenty-ninth",
  30: "thirtieth",
  31: "thirty-first",
};
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strict calendar validation and speech shared by plain and semantic dates. */
export function dateToSpeech(value: string): string | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1]!) return null;
  return `${MONTHS[month - 1]} ${ORDINALS[day]}, ${integerToSpeech(BigInt(match[1]!))}`;
}

export function moneyToSpeech(decimal: string, currency: string): string {
  const names = currencies[currency as SpeechCurrency];
  if (!names || !/^[+-]?\d+(?:\.\d+)?$/.test(decimal)) throw new TypeError("Invalid spoken money.");
  const negative = decimal.startsWith("-");
  const [whole, fraction = ""] = decimal.replace(/^[+-]/, "").split(".");
  const units = BigInt(whole!);
  const prefix = negative ? "minus " : "";
  if (fraction.length > 2 || (currency === "JPY" && /[1-9]/.test(fraction))) {
    return `${prefix}${integerToSpeech(units)} point ${[...fraction].map((d) => small[Number(d)]).join(" ")} ${names[1]}`;
  }
  const cents = BigInt(fraction.padEnd(2, "0") || "0");
  const unitText = `${integerToSpeech(units)} ${units === 1n ? names[0] : names[1]}`;
  if (cents === 0n) return prefix + unitText;
  const centText = `${integerToSpeech(cents)} ${cents === 1n ? names[2] : names[3]}`;
  return prefix + (units === 0n ? centText : `${unitText} and ${centText}`);
}
const numeric = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const currencyPattern = new RegExp(
  String.raw`(?<![\w.,])([+\-−]?)(USD|CAD|AUD|EUR|GBP|JPY|\$|€|£)\s*([+\-−]?)(${numeric})(?!\w|[.,]\d)`,
  "g",
);
const symbols: Record<string, SpeechCurrency> = { $: "USD", "€": "EUR", "£": "GBP" };
/** Conservative fallback for legacy text. Unlabelled numbers/IDs are not guessed. */
export function normalizeSpeechText(text: string): string {
  const protectedFigures: string[] = [];
  const protect = (value: string) => {
    const index = protectedFigures.push(value) - 1;
    return `\uE000${index}\uE001`;
  };
  let normalized = text
    .replace(
      currencyPattern,
      (original, before: string, currency: string, after: string, amount: string) => {
        if (before && after) return original;
        const sign = (before || after).replace("−", "-");
        return moneyToSpeech(sign + amount.replaceAll(",", ""), symbols[currency] ?? currency);
      },
    )
    .replace(/(?<![\w.])([−-]?\d+(?:\.\d+)?)%(?!\w)/g, (_match, amount: string) => {
      const normalized = amount.replace("−", "-");
      const [whole, fraction] = normalized.split(".");
      const spoken = integerToSpeech(BigInt(whole!));
      const sign = normalized.startsWith("-") && BigInt(whole!) === 0n ? "minus " : "";
      return `${sign}${spoken}${fraction ? ` point ${[...fraction].map((d) => small[Number(d)]).join(" ")}` : ""} percent`;
    });

  // Keep decimal monetary values exact; without a currency marker they are too
  // ambiguous to reinterpret. Currency and percent figures above are already
  // safely rendered as words.
  normalized = normalized.replace(/(?<![\w.,])([+−-]?\d+\.\d+)(?![\w.,])/g, protect);

  normalized = normalized.replace(
    /\b(\d{4}-\d{2}-\d{2})(?:\s*(?:–|—|\bto\b|\bthrough\b|\buntil\b)\s*(\d{4}-\d{2}-\d{2}))?\b/gi,
    (whole, first: string, second?: string) => {
      const start = dateToSpeech(first);
      if (!start) return whole;
      if (!second) return start;
      const end = dateToSpeech(second);
      return end ? `${start} through ${end}` : whole;
    },
  );

  normalized = normalized
    .replace(/\bAPR\b/gi, "annual percentage rate")
    .replace(/\bAPY\b/gi, "annual percentage yield");

  // Explicit labels carry the useful meaning; omit the opaque value itself.
  const labelled =
    /\b(transaction|payment|invoice|reference|account)\b(\s+(?:id|number|no\.?|#))?\s*(?::|#)?\s*([A-Za-z0-9][A-Za-z0-9._:/-]{0,127})/gi;
  normalized = normalized.replace(
    labelled,
    (
      whole,
      label: string,
      marker: string | undefined,
      value: string,
      offset: number,
      source: string,
    ) => {
      const core = value.replace(/[.,!?;:]+$/, "");
      const ending = value.slice(core.length);
      const looksLikeDate = /^\d{4}-\d{2}-\d{2}$/.test(core);
      const numeric = /^\d+$/.test(core);
      const quantityWords =
        /^(?:households?|transactions?|accounts?|payments?|invoices?|shares?|units?|years?|months?|days?|dollars?|cents?|percent(?:age)?|points?|basis)$/i;
      const followsNumber = source.slice(offset + whole.length).match(/^\s+([A-Za-z]+)/)?.[1];
      const numberWithUnit = numeric && followsNumber && quantityWords.test(followsNumber);
      const idShaped = /\d/.test(core) || /[A-Za-z0-9][-_.:/][A-Za-z0-9]/.test(core);
      if (
        looksLikeDate ||
        numberWithUnit ||
        (!idShaped && !(marker && numeric)) ||
        (!marker && numeric && core.length < 5)
      )
        return whole;
      if (marker) return `${label}${marker}${ending}`;
      return `${
        {
          transaction: "transaction ID",
          payment: "payment reference",
          invoice: "invoice number",
          reference: "reference number",
          account: "account reference",
        }[label.toLowerCase()]!
      }${ending}`;
    },
  );

  normalized = normalized.replace(
    /(?<![\w])(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![\w])/gi,
    "reference number",
  );

  const quantityWords =
    /\b(?:households?|transactions?|accounts?|payments?|invoices?|shares?|units?|years?|months?|days?|dollars?|cents?|percent(?:age)?|points?|basis)\b/i;
  normalized = normalized.replace(
    /(?<![\w.,+\-−])\d{8,}(?![\w,]|\.\d)/g,
    (value, offset: number, source: string) => {
      if (quantityWords.test(source.slice(offset + value.length, offset + value.length + 32)))
        return value;
      return "reference number";
    },
  );

  return normalized.replace(
    /\uE000(\d+)\uE001/g,
    (_match, index: string) => protectedFigures[Number(index)]!,
  );
}
