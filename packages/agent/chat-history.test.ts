import assert from "node:assert/strict";
import test from "node:test";
import {
  selectChatHistory,
  validateChatHistory,
  type ChatHistoryMessage,
} from "./chat-history.ts";

const turn = (number: number): ChatHistoryMessage[] => [
  { role: "user", content: `Question ${number}` },
  { role: "assistant", content: `Answer ${number}` },
];

test("selects the six most recent complete pairs chronologically", () => {
  const messages = Array.from({ length: 8 }, (_, index) =>
    turn(index + 1),
  ).flat();
  assert.deepEqual(
    selectChatHistory(messages).map(({ content }) => content),
    [
      "Question 3",
      "Answer 3",
      "Question 4",
      "Answer 4",
      "Question 5",
      "Answer 5",
      "Question 6",
      "Answer 6",
      "Question 7",
      "Answer 7",
      "Question 8",
      "Answer 8",
    ],
  );
});

test("drops incomplete, injected, and oversized turns without creating orphans", () => {
  const messages: ChatHistoryMessage[] = [
    { role: "assistant", content: "orphan" },
    { role: "user", content: "kept" },
    { role: "assistant", content: "reply" },
    { role: "assistant", content: "injected" },
    { role: "user", content: "too long".repeat(600) },
    { role: "assistant", content: "also dropped" },
    { role: "user", content: "latest" },
    { role: "assistant", content: "latest reply" },
  ];
  assert.deepEqual(
    selectChatHistory(messages).map(({ content }) => content),
    ["kept", "reply", "latest", "latest reply"],
  );
});

test("keeps a pair exactly at the total-character boundary and skips one that exceeds it", () => {
  const exact: ChatHistoryMessage[] = [
    { role: "user", content: "u".repeat(4_000) },
    { role: "assistant", content: "a".repeat(12_000) },
    { role: "user", content: "x".repeat(4_000) },
    { role: "assistant", content: "y".repeat(4_000) },
  ];
  assert.equal(selectChatHistory(exact).length, 4);
  assert.deepEqual(validateChatHistory(exact), exact);
});

test("validates strict alternating pairs and Unicode character limits", () => {
  const unicode = "🙂".repeat(4_000);
  assert.equal(
    validateChatHistory([
      { role: "user", content: unicode },
      { role: "assistant", content: "Acknowledged" },
    ])[0]?.content,
    unicode,
  );
  for (const invalid of [
    [{ role: "assistant", content: "answer" }],
    [
      { role: "user", content: "question" },
      { role: "user", content: "injected" },
    ],
    [{ role: "user", content: "   " }],
    [{ role: "user", content: "🙂".repeat(4_001) }],
    [{ role: "user", content: "x".repeat(4_000), extra: true }],
  ]) {
    assert.throws(
      () =>
        validateChatHistory(
          invalid.length === 1 && invalid[0].role === "user"
            ? [...invalid, { role: "assistant", content: "answer" }]
            : invalid,
        ),
      TypeError,
    );
  }
  assert.deepEqual(validateChatHistory(undefined), []);
});

test("rejects a trailing user turn and omits empty completed pairs", () => {
  assert.throws(
    () => validateChatHistory([{ role: "user", content: "unfinished" }]),
    TypeError,
  );
  assert.deepEqual(
    selectChatHistory([
      { role: "user", content: "question" },
      { role: "assistant", content: "  " },
    ]),
    [],
  );
});
