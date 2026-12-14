export const narrationTargets = [
  "available-spending",
  "budget",
  "mortgage",
  "reserves",
  "paycheck",
] as const;

export type NarrationTarget = (typeof narrationTargets)[number];
export type PatchSpeechPhase = "idle" | "waiting" | "speaking" | "pause";

export function getPatchSpeechPhase(
  input: Readonly<{
    threadRunning: boolean;
    hasAssistantOutput: boolean;
    speechEnabled: boolean;
    modelPhase:
      | "idle"
      | "loading"
      | "ready"
      | "synthesizing"
      | "playing"
      | "paused"
      | "unsupported"
      | "error";
    bridge: Readonly<{
      turnId: string | null;
      status: "idle" | "running" | "cancelled" | "error";
      activeText: string | null;
      spokenSentences: number;
    }> | null;
  }>,
): PatchSpeechPhase {
  if (input.modelPhase === "playing") return "speaking";
  if (input.modelPhase === "paused") return "pause";
  if (input.threadRunning && !input.hasAssistantOutput) return "waiting";
  if (
    input.speechEnabled &&
    input.bridge !== null &&
    input.bridge.turnId !== null &&
    input.bridge.activeText !== null &&
    input.bridge.spokenSentences === 0
  )
    return "waiting";
  if (
    input.speechEnabled &&
    input.modelPhase === "synthesizing" &&
    input.bridge !== null &&
    input.bridge.turnId !== null &&
    input.bridge.spokenSentences > 0
  )
    return "pause";
  if (
    input.speechEnabled &&
    (input.modelPhase === "loading" || input.modelPhase === "synthesizing")
  )
    return "waiting";
  if (
    input.speechEnabled &&
    input.bridge !== null &&
    input.bridge.turnId !== null &&
    (input.bridge.status === "running" || (input.threadRunning && input.bridge.status === "idle"))
  )
    return "pause";
  return "idle";
}

const sentenceTargetRules: readonly Readonly<{
  target: NarrationTarget;
  pattern: RegExp;
}>[] = [
  {
    target: "available-spending",
    pattern:
      /\b(?:available\s+to\s+spend|safe\s+to\s+spend|available\s+spending|spendable|flexible\s+spending)\b/i,
  },
  { target: "mortgage", pattern: /\b(?:mortgage|principal|payoff)\b/i },
  { target: "paycheck", pattern: /\b(?:paycheck|pay\s+period|payday|paycheque)\b/i },
  { target: "reserves", pattern: /\b(?:reserve|reserves|savings|emergency\s+fund)\b/i },
  { target: "budget", pattern: /\b(?:budget|allocation|allocations|bills)\b/i },
];

/** Maps only the sentence currently being spoken to a fixed app-owned target. */
export function narrationTargetForSentence(sentence: string): NarrationTarget | null {
  for (const rule of sentenceTargetRules) {
    if (rule.pattern.test(sentence)) return rule.target;
  }
  return null;
}
