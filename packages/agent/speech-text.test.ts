import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSpeechText, moneyToSpeech } from "./speech-text.ts";
test("money narration preserves exact units, cents and signs", () => {
  assert.equal(
    normalizeSpeechText("USD 1,000.00, USD 100.00 and $1.25."),
    "one thousand dollars, one hundred dollars and one dollar and twenty five cents.",
  );
  assert.equal(
    normalizeSpeechText("USD −0.05 and -$2.00; 4.25%."),
    "minus five cents and minus two dollars; four point two five percent.",
  );
  assert.equal(
    moneyToSpeech("9007199254740993.01", "USD"),
    "nine quadrillion seven trillion one hundred ninety nine billion two hundred fifty four million seven hundred forty thousand nine hundred ninety three dollars and one cent",
  );
});
test("identifiers and unknown currencies are not guessed as amounts", () => {
  assert.equal(
    normalizeSpeechText("Invoice INV-1000.00, account 00123, XYZ 42.00."),
    "invoice number, account reference, XYZ 42.00.",
  );
  assert.equal(normalizeSpeechText("USD 1,00.00"), "USD 1,00.00");
  assert.equal(normalizeSpeechText("Not -0.5%."), "Not minus zero point five percent.");
});

test("ordinary answers speak calendar dates and name opaque references", () => {
  assert.equal(
    normalizeSpeechText("Your payment is due 2026-10-04. Transaction ID TXN-84920173 is posted."),
    "Your payment is due October fourth, two thousand twenty six. Transaction ID is posted.",
  );
  assert.equal(
    normalizeSpeechText("Reference 84920173; record 123456789."),
    "reference number; record reference number.",
  );
  assert.equal(
    normalizeSpeechText("The range is 2026-10-04 through 2026-10-06."),
    "The range is October fourth, two thousand twenty six through October sixth, two thousand twenty six.",
  );
  assert.equal(
    normalizeSpeechText("The APR is 4.25%; the APY is 4.40%."),
    "The annual percentage rate is four point two five percent; the annual percentage yield is four point four zero percent.",
  );
  assert.equal(
    normalizeSpeechText("Your account balance is stable; the invoice is overdue."),
    "Your account balance is stable; the invoice is overdue.",
  );
  assert.equal(
    normalizeSpeechText("Due 2026-10-04; transaction ID TXN-123."),
    "Due October fourth, two thousand twenty six; transaction ID.",
  );
});

test("date validation and numeric boundaries preserve exact financial figures", () => {
  assert.equal(
    normalizeSpeechText("2024-02-29 and 2026-02-29."),
    "February twenty-ninth, two thousand twenty four and 2026-02-29.",
  );
  assert.equal(
    normalizeSpeechText("USD 9007199254740993.01, 12345678.90, 12,345,678 households, and 2026."),
    "nine quadrillion seven trillion one hundred ninety nine billion two hundred fifty four million seven hundred forty thousand nine hundred ninety three dollars and one cent, 12345678.90, 12,345,678 households, and 2026.",
  );
  assert.equal(
    normalizeSpeechText("12,345,678 shares and 10,000,000 shares and 12345678 accounts."),
    "12,345,678 shares and 10,000,000 shares and 12345678 accounts.",
  );
  assert.equal(
    normalizeSpeechText("Opaque 550e8400-e29b-41d4-a716-446655440000."),
    "Opaque reference number.",
  );
});
