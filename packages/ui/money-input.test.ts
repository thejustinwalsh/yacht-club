import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decimalToMinor,
  minorToDecimal,
  formatMoneyValue,
  shouldReplaceMoneyText,
} from "./money-input.ts";
test("human amounts preserve cents beyond JS safe integers without rounding", () => {
  assert.equal(
    decimalToMinor("9007199254740993.27", "USD"),
    "900719925474099327",
  );
  assert.equal(minorToDecimal("-123", "USD"), "-1.23");
  assert.equal(decimalToMinor("12", "JPY"), "12");
  assert.equal(decimalToMinor("12.345", "KWD"), "12345");
  assert.throws(() => decimalToMinor("12.345", "USD"));
  assert.equal(
    formatMoneyValue({ minor: "123456", currency: "USD" }),
    "USD 1,234.56",
  );
});

test("controlled money text preserves parent echoes but accepts external corrections", () => {
  assert.equal(
    shouldReplaceMoneyText(
      { currency: "USD", minor: "1200" },
      { currency: "USD", minor: "1200" },
    ),
    false,
  );
  assert.equal(
    shouldReplaceMoneyText(
      { currency: "USD", minor: "1250" },
      { currency: "USD", minor: "1200" },
    ),
    true,
  );
  assert.equal(
    shouldReplaceMoneyText(
      { currency: "JPY", minor: "12" },
      { currency: "USD", minor: "12" },
    ),
    true,
  );
});
