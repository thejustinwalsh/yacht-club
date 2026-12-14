import { strict as assert } from "node:assert";
import test from "node:test";
import { createSentenceChunker, createSentenceSpeechBridge } from "./sentence-speech.ts";

test("sentence chunker waits across split deltas and flushes a final fragment", () => {
  const chunker = createSentenceChunker();
  assert.deepEqual(chunker.push("Reserved money stays"), []);
  assert.deepEqual(chunker.push(" available. Savings is next"), [
    "Reserved money stays available.",
  ]);
  assert.deepEqual(chunker.flush(), ["Savings is next"]);
});

test("sentence chunker defers a trailing decimal point and fails an unbroken oversized token", () => {
  const money = createSentenceChunker();
  assert.deepEqual(money.push("The reserve is $1."), []);
  assert.deepEqual(money.push("28. Next."), ["The reserve is $1.28."]);
  assert.deepEqual(money.flush(), ["Next."]);

  const bounded = createSentenceChunker(8);
  assert.deepEqual(bounded.push("abcdefghijk"), []);
  assert.equal(bounded.hasOverflowed(), true);
  assert.deepEqual(bounded.flush(), []);
});

test("speech bridge parses a semantic money token split at every character", async () => {
  const spoken: string[] = [];
  const bridge = createSentenceSpeechBridge({
    speak(text) {
      spoken.push(text);
    },
  });
  bridge.begin("money-turn");
  const answer = "The payment is [[money|USD|1000.00]]. ";
  for (const character of answer) bridge.pushTextDelta("money-turn", character);
  bridge.finish("money-turn");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(spoken, ["The payment is one thousand dollars."]);
  assert.equal(
    spoken.some((text) => text.includes("[[") || text.includes("]]")),
    false,
  );
  bridge.dispose();
});

test("streamed dates and opaque identifiers reach the speech sink as human language", async () => {
  const spoken: string[] = [];
  const bridge = createSentenceSpeechBridge({
    speak(text) {
      spoken.push(text);
    },
  });
  bridge.begin("dated-turn");
  const answer = "Due 2026-10-04; transaction ID TXN-84920173. ";
  for (const character of answer) bridge.pushTextDelta("dated-turn", character);
  bridge.finish("dated-turn");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(spoken, ["Due October fourth, two thousand twenty six; transaction ID."]);
  assert.equal(
    spoken.some((text) => text.includes("84920173")),
    false,
  );
  bridge.dispose();
});

test("speech bridge ignores stale turns and bounds its sentence queue", async () => {
  const spoken: string[] = [];
  const pending: Array<() => void> = [];
  const bridge = createSentenceSpeechBridge(
    {
      speak: async (text) => {
        spoken.push(text);
        await new Promise<void>((resolve) => pending.push(resolve));
      },
    },
    { maxQueuedSentences: 2 },
  );

  bridge.begin("turn-a");
  bridge.pushTextDelta("turn-a", "One. Two. Three.");
  bridge.pushTextDelta("turn-old", "Never speak.");
  assert.deepEqual(spoken, ["One."]);
  pending.shift()!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(spoken, ["One.", "Two."]);
  bridge.cancel("turn-a");
  bridge.pushTextDelta("turn-a", "No stale audio.");
  assert.equal(spoken.includes("No stale audio."), false);
  bridge.dispose();
});

test("pause holds queued sentences and resume drains them in FIFO order", async () => {
  const spoken: string[] = [];
  const pending: Array<() => void> = [];
  const bridge = createSentenceSpeechBridge({
    speak(text) {
      spoken.push(text);
      return new Promise<void>((resolve) => pending.push(resolve));
    },
  });
  bridge.begin("pause-turn");
  bridge.pushTextDelta("pause-turn", "First. Second. Third.");
  bridge.finish("pause-turn");
  assert.deepEqual(spoken, ["First."]);
  bridge.pause();
  assert.equal(bridge.getSnapshot().paused, true);
  pending.shift()!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(spoken, ["First."]);
  assert.equal(bridge.getSnapshot().queuedSentences, 2);

  bridge.resume();
  assert.deepEqual(spoken, ["First.", "Second."]);
  pending.shift()!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(spoken, ["First.", "Second.", "Third."]);
  pending.shift()!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(bridge.getSnapshot().paused, false);
  bridge.dispose();
});

test("completed replay text uses the same normalization and semantic projection", async () => {
  const spoken: string[] = [];
  const bridge = createSentenceSpeechBridge({ speak: (text) => void spoken.push(text) });
  const turnId = "assistant-replay-id";
  bridge.begin(turnId);
  bridge.pushTextDelta(turnId, "The reserve is [[money|USD|2400.00]]. ");
  bridge.finish(turnId);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(spoken, ["The reserve is two thousand four hundred dollars."]);
  bridge.dispose();
});

test("long replay feeds the bounded FIFO queue until every sentence is spoken", async () => {
  const spoken: string[] = [];
  const pending: Array<() => void> = [];
  const bridge = createSentenceSpeechBridge(
    {
      speak(text) {
        spoken.push(text);
        return new Promise<void>((resolve) => pending.push(resolve));
      },
    },
    { maxQueuedSentences: 4 },
  );
  const text = "One. Two. Three. Four. Five. Six. Seven.";
  bridge.replayText("long-replay", text);
  assert.deepEqual(spoken, ["One."]);
  assert.equal(bridge.getSnapshot().queuedSentences, 3);
  assert.ok(bridge.getSnapshot().queuedSentences + Number(bridge.getSnapshot().speaking) <= 4);

  while (pending.length > 0) {
    pending.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(bridge.getSnapshot().queuedSentences + Number(bridge.getSnapshot().speaking) <= 4);
  }
  assert.deepEqual(spoken, ["One.", "Two.", "Three.", "Four.", "Five.", "Six.", "Seven."]);
  assert.equal(bridge.getSnapshot().turnId, null);
  bridge.dispose();
});

test("cancelling a long replay discards unspoken text without restarting the active sentence", async () => {
  const spoken: string[] = [];
  let finishActive: (() => void) | undefined;
  const bridge = createSentenceSpeechBridge({
    speak(text) {
      spoken.push(text);
      return new Promise<void>((resolve) => {
        finishActive = resolve;
      });
    },
  });
  bridge.replayText("cancel-replay", "One. Two. Three. Four. Five. Six.");
  assert.equal(bridge.getSnapshot().queuedSentences, 3);
  bridge.cancel("cancel-replay");
  finishActive!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(spoken, ["One."]);
  assert.equal(bridge.getSnapshot().turnId, null);
  assert.equal(bridge.getSnapshot().queuedSentences, 0);
  bridge.dispose();
});

test("speech snapshots expose only the current sentence and clear it on completion or cancel", async () => {
  let resolveSpeech: (() => void) | undefined;
  const bridge = createSentenceSpeechBridge({
    speak() {
      return new Promise<void>((resolve) => {
        resolveSpeech = resolve;
      });
    },
  });

  bridge.begin("transient-turn");
  assert.equal(bridge.getSnapshot().activeText, null);
  bridge.pushTextDelta("transient-turn", "Your mortgage is on track. ");
  assert.equal(bridge.getSnapshot().activeText, "Your mortgage is on track.");
  bridge.finish("transient-turn");
  resolveSpeech!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(bridge.getSnapshot().activeText, null);
  assert.equal(bridge.getSnapshot().turnId, null);

  bridge.begin("cancelled-turn");
  bridge.pushTextDelta("cancelled-turn", "Savings stay protected. ");
  assert.equal(bridge.getSnapshot().activeText, "Savings stay protected.");
  bridge.cancel("cancelled-turn");
  assert.equal(bridge.getSnapshot().activeText, null);

  bridge.begin("disposed-turn");
  bridge.pushTextDelta("disposed-turn", "Paycheck review is ready. ");
  assert.equal(bridge.getSnapshot().activeText, "Paycheck review is ready.");
  bridge.dispose();
  assert.equal(bridge.getSnapshot().activeText, null);
});

test("speech queue exposes overflow and synchronous sink failures without omitting text silently", async () => {
  const bridge = createSentenceSpeechBridge(
    {
      speak() {
        throw new Error("local voice failed");
      },
    },
    { maxQueuedSentences: 1, maxSentenceCharacters: 8 },
  );
  bridge.begin("turn-a");
  bridge.pushTextDelta("turn-a", "unbroken-token");
  assert.equal(bridge.getSnapshot().status, "error");
  assert.equal(bridge.getSnapshot().error, "sentence-overflow");

  bridge.begin("turn-b");
  bridge.pushTextDelta("turn-b", "One. Two.");
  bridge.finish("turn-b");
  assert.equal(bridge.getSnapshot().error, "queue-overflow");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(bridge.getSnapshot().error, "queue-overflow");
  bridge.dispose();

  const failing = createSentenceSpeechBridge({
    speak() {
      throw new Error("local voice failed");
    },
  });
  failing.begin("turn-c");
  failing.pushTextDelta("turn-c", "One. ");
  assert.equal(failing.getSnapshot().activeText, "One.");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(failing.getSnapshot().status, "error");
  assert.equal(failing.getSnapshot().activeText, null);
  assert.equal(failing.getSnapshot().error, "sink-error");
  failing.dispose();
});
