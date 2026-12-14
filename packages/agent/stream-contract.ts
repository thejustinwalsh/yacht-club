import type { DisplayCommand } from "./display-controller.ts";

/**
 * Provider-neutral events for a local model adapter. They deliberately carry no
 * provider SDK object, credentials, tool invocation, or financial write shape.
 * The app can translate text deltas into assistant-ui's ChatModelAdapter output.
 */
export type AssistantStreamEvent =
  | Readonly<{ type: "text-delta"; turnId: string; text: string }>
  | Readonly<{ type: "display-command"; turnId: string; command: DisplayCommand }>
  | Readonly<{ type: "done"; turnId: string }>
  | Readonly<{ type: "error"; turnId: string; message: string }>;

export type AssistantStreamSource = (request: Readonly<{
  turnId: string;
  abortSignal: AbortSignal;
}>) => AsyncIterable<AssistantStreamEvent>;
