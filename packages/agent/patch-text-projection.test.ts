import assert from "node:assert/strict";
import test from "node:test";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { createPatchTextProjection, reconcilePatchText } from "./patch-text-projection.ts";

test("Pi populated starts, text blocks and replacements preserve the whole visible reply", () => {
  const p = createPatchTextProjection();
  assert.equal(
    p.apply({ type: "message_start", message: fauxAssistantMessage("First words. ") }),
    "First words. ",
  );
  const usage = fauxAssistantMessage("").usage;
  assert.equal(
    p.apply({
      type: "message_update",
      usage,
      changes: [
        { type: "text_start", contentIndex: 1, block: { type: "text", text: "Middle words. " } },
      ],
    }),
    "First words. Middle words. ",
  );
  assert.equal(
    p.apply({
      type: "message_update",
      usage,
      changes: [{ type: "text_delta", contentIndex: 1, delta: "Last words." }],
    }),
    "First words. Middle words. Last words.",
  );
  assert.equal(
    p.apply({
      type: "message_update",
      usage,
      changes: [
        { type: "block", contentIndex: 1, block: { type: "text", text: "Corrected words." } },
      ],
    }),
    "First words. Corrected words.",
  );
  assert.equal(
    p.apply({
      type: "message_update",
      usage,
      changes: [
        { type: "message", message: fauxAssistantMessage("Complete authoritative answer.") },
      ],
    }),
    "Complete authoritative answer.",
  );
});
test("completion replaces a tail fragment instead of marking it complete or appending duplicate text", () => {
  assert.deepEqual(
    reconcilePatchText(
      "full monthly cost to the plan.",
      "Compare the full monthly cost to the plan.",
    ),
    { type: "text-replace", text: "Compare the full monthly cost to the plan." },
  );
  assert.deepEqual(reconcilePatchText("First ", "First last."), {
    type: "text-delta",
    text: "last.",
  });
  assert.equal(reconcilePatchText("Same.", "Same."), null);
});
test("reasoning is excluded and a new assistant generation replaces tool preamble", () => {
  const p = createPatchTextProjection(fauxAssistantMessage("Let me check."));
  const usage = fauxAssistantMessage("").usage;
  assert.equal(p.apply({ type: "message_start", message: fauxAssistantMessage("") }), "");
  assert.equal(
    p.apply({
      type: "message_update",
      usage,
      changes: [
        {
          type: "thinking_start",
          contentIndex: 0,
          block: { type: "thinking", thinking: "Private reasoning" },
        },
      ],
    }),
    "",
  );
  assert.equal(
    p.apply({
      type: "message_update",
      usage,
      changes: [
        { type: "text_start", contentIndex: 1, block: { type: "text", text: "Final guidance." } },
      ],
    }),
    "Final guidance.",
  );
});
