"use client";
import { PatchPlanningProposalCard } from "./patch-planning-controls";
import {
  loadPatchPlanningContext,
  decidePatchProposal,
  grantPatchPlanningEdits,
  revokePatchPlanningEdits,
} from "./patch-planning-client";
import type { PatchPlanningContext } from "../../packages/agent/patch-planning-contract";
import type { ChatTextUpdate } from "../../packages/agent/patch-text-projection";
import { selectChatHistory, type ChatHistoryMessage } from "../../packages/agent/chat-history";
import {
  createContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useCallback,
  useMemo,
  useReducer,
  useRef,
  useState,
  useContext,
} from "react";
import * as stylex from "@stylexjs/stylex";
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  ThreadPrimitive,
  MessagePrimitive,
  ComposerPrimitive,
  type ChatModelAdapter,
  type MessageStatus,
  useAuiState,
} from "@assistant-ui/react";
import { Button, IconButton } from "../../packages/ui";
import { useGuidance } from "./guidance";
import { useRenderCoordinator } from "./render-coordinator";
import { usePatchSpeech } from "./use-patch-speech";
import {
  hasPatchQuestionPrompts,
  reducePatchDrawer,
  isPatchDrawerOpen,
} from "../../packages/behaviors/patch-drawer";
import { findPatchHandleTop } from "../../packages/behaviors/patch-handle-placement";
import { findPatchSuggestionPlacement } from "../../packages/behaviors/patch-suggestion-placement";
import { PatchCompanion } from "../../packages/patch";
import { projectSemanticText } from "../../packages/agent/semantic-tokens";
import {
  getPatchSpeechPhase,
  narrationTargetForSentence,
} from "../../packages/agent/narration-target";
import { tokens } from "../../packages/ui/tokens.stylex";
import {
  forgetPatchConversationId,
  inspectPatchConversationSession,
  readPatchConversationId,
  rememberPatchConversationId,
  requestPatchConversationDismissal,
} from "./patch-conversation-session";

const assistantStyles = stylex.create({
  root: { display: "flow-root", backgroundColor: tokens.colorCanvas },
});

const PatchSpeechContext = createContext<ReturnType<typeof usePatchSpeech> | null>(null);

const patchControlSelector =
  '[data-route-content] button, [data-route-content] input:not([type="hidden"]), ' +
  "[data-route-content] select, [data-route-content] textarea, [data-route-content] a[href], " +
  '[data-route-content] summary, [data-route-content] [role="button"], ' +
  '[data-route-content] [role="link"], [data-route-content] [role="combobox"], ' +
  '[data-route-content] [contenteditable="true"], ' +
  '[data-route-content] [tabindex]:not([tabindex="-1"])';

function patchObstacleRects(): {
  top: number;
  right: number;
  bottom: number;
  left: number;
}[] {
  const nodes = [
    ...document.querySelectorAll<HTMLElement>("[data-patch-protected], [data-app-navigation]"),
    ...document.querySelectorAll<HTMLElement>(patchControlSelector),
  ];
  const obstacles: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  }[] = [];
  for (const element of nodes) {
    if (element.closest(".patch-assistant, [aria-hidden='true']")) continue;
    const protectedAncestor = element.closest("[data-patch-protected]");
    if (protectedAncestor && protectedAncestor !== element && element.matches(patchControlSelector))
      continue;
    const box = element.getBoundingClientRect();
    if (
      box.width <= 0 ||
      box.height <= 0 ||
      box.right <= 0 ||
      box.left >= innerWidth ||
      box.bottom <= 0 ||
      box.top >= innerHeight ||
      element.getClientRects().length === 0
    )
      continue;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const candidate = {
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      left: box.left,
    };
    if (
      obstacles.some(
        (item) =>
          candidate.left >= item.left &&
          candidate.right <= item.right &&
          candidate.top >= item.top &&
          candidate.bottom <= item.bottom,
      )
    )
      continue;
    obstacles.push(candidate);
  }
  return obstacles;
}

function patchInsets(element: HTMLElement) {
  const computed = getComputedStyle(element);
  const inset = (name: string) => {
    const value = Number.parseFloat(computed.getPropertyValue(name));
    return Number.isFinite(value) ? value : 0;
  };
  return {
    top: inset("--patch-safe-top"),
    right: inset("--patch-safe-right"),
    bottom: inset("--patch-safe-bottom"),
    left: inset("--patch-safe-left"),
  };
}

function fullyVisibleRect(element: HTMLElement): DOMRect | null {
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0 || element.getClientRects().length === 0) return null;
  if (element.closest("[aria-hidden='true']")) return null;
  const visibleViewport = window.visualViewport;
  const viewport = {
    left: visibleViewport?.offsetLeft ?? 0,
    top: visibleViewport?.offsetTop ?? 0,
    right: (visibleViewport?.offsetLeft ?? 0) + (visibleViewport?.width ?? innerWidth),
    bottom: (visibleViewport?.offsetTop ?? 0) + (visibleViewport?.height ?? innerHeight),
  };
  const inside = (bounds: { left: number; top: number; right: number; bottom: number }) =>
    box.left >= bounds.left &&
    box.top >= bounds.top &&
    box.right <= bounds.right &&
    box.bottom <= bounds.bottom;
  if (!inside(viewport)) return null;
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number.parseFloat(style.opacity) === 0
    )
      return null;
    const clipsX = style.overflowX !== "visible";
    const clipsY = style.overflowY !== "visible";
    if (clipsX || clipsY) {
      const clip = ancestor.getBoundingClientRect();
      if (
        (clipsX && (box.left < clip.left || box.right > clip.right)) ||
        (clipsY && (box.top < clip.top || box.bottom > clip.bottom))
      )
        return null;
    }
  }
  const style = getComputedStyle(element);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    Number.parseFloat(style.opacity) === 0
  )
    return null;
  return box;
}

function Message() {
  const message = useAuiState((state) => state.message);
  const messages = useAuiState((state) => state.thread.messages);
  const threadRunning = useAuiState((state) => state.thread.isRunning);
  const speech = useContext(PatchSpeechContext);
  const replyBodyRef = useRef<HTMLDivElement>(null);
  const [overflowResponseId, setOverflowResponseId] = useState<string | null>(null);
  const [expandedResponseId, setExpandedResponseId] = useState<string | null>(null);
  const hasOverflow = overflowResponseId === message.id;
  const expanded = expandedResponseId === message.id;
  const text = message.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join(" ")
    .trim();
  let turnId: string | undefined;
  const messageIndex = messages.findIndex((item) => item.id === message.id);
  for (let index = messageIndex - 1; index >= 0; index -= 1) {
    const previous = messages[index];
    if (previous?.role === "user") {
      turnId = previous.id;
      break;
    }
  }
  const status = message.status;
  const isGenerating =
    message.role === "assistant" &&
    Boolean(turnId) &&
    threadRunning &&
    messages.at(-1)?.id === message.id;
  useLayoutEffect(() => {
    const body = replyBodyRef.current;
    if (!body) return;
    if (body.clientHeight > 0 && body.scrollHeight > body.clientHeight + 1)
      setOverflowResponseId(message.id);
  }, [text, expanded, isGenerating, message.id]);
  useLayoutEffect(() => {
    if (replyBodyRef.current) replyBodyRef.current.scrollTop = 0;
  }, [message.id]);
  const ownsSpeech = Boolean(
    speech?.state?.turnId && (speech.state.turnId === turnId || speech.state.turnId === message.id),
  );
  const phase = ownsSpeech ? speech?.modelState?.phase : undefined;
  const isPlaying = ownsSpeech && phase === "playing";
  const isPaused = ownsSpeech && (speech?.state?.paused || phase === "paused");
  const isPreparingSpeech = ownsSpeech && (phase === "loading" || phase === "synthesizing");
  const showProgress = !isPlaying && !isPaused && (isGenerating || isPreparingSpeech);
  const isThinking = isGenerating && text.length === 0;
  const canReplay =
    message.role === "assistant" && (text.length > 0 || isGenerating) && Boolean(speech);
  return (
    <MessagePrimitive.Root className="assistant-message" data-role={message.role}>
      {message.role === "assistant" ? (
        <div
          ref={replyBodyRef}
          className="assistant-reply-body"
          id={`patch-response-${message.id}`}
          data-expanded={expanded}
          role="group"
          aria-label="Assistant response"
          tabIndex={hasOverflow && !expanded ? 0 : undefined}
        >
          {isThinking ? (
            <div className="assistant-thinking" role="status" aria-live="polite">
              <span className="assistant-reply-spinner" aria-hidden="true" />
              <span>Thinking…</span>
            </div>
          ) : (
            <MessagePrimitive.Parts />
          )}
        </div>
      ) : (
        <MessagePrimitive.Parts />
      )}
      {status?.type === "incomplete" && (
        <p className="assistant-incomplete-status" role="status">
          {incompleteStatusLabel(status)}
        </p>
      )}
      {canReplay && !isThinking && (
        <div className="assistant-reply-actions">
          {hasOverflow && (
            <Button
              className="assistant-reply-expand"
              variant="quiet"
              size="compact"
              aria-expanded={expanded}
              aria-controls={`patch-response-${message.id}`}
              aria-label={expanded ? "Collapse full response" : "Show full response"}
              onClick={() =>
                setExpandedResponseId((value) => (value === message.id ? null : message.id))
              }
            >
              {expanded ? "Collapse" : "Show full reply"}
            </Button>
          )}
          <IconButton
            className="assistant-reply-control"
            label={
              showProgress
                ? "Preparing response"
                : isPlaying
                  ? "Pause speech"
                  : isPaused
                    ? "Resume speech"
                    : "Play response"
            }
            disabled={showProgress || !speech}
            onClick={() => {
              if (!speech) return;
              if (isPlaying) void speech.pause();
              else if (isPaused) void speech.resume();
              else {
                void speech.unlock();
                speech.replay(message.id, text);
              }
            }}
          >
            {showProgress ? (
              <span className="assistant-reply-spinner" aria-hidden="true" />
            ) : isPlaying ? (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M7 5h4v14H7zm6 0h4v14h-4z" />
              </svg>
            ) : isPaused ? (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M8 5v14l11-7z" />
              </svg>
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </IconButton>
        </div>
      )}
    </MessagePrimitive.Root>
  );
}

function ThreadProgressStatus({
  onSpeechStateChange,
}: {
  onSpeechStateChange(running: boolean, hasAssistantOutput: boolean): void;
}) {
  const running = useAuiState((state) => state.thread.isRunning);
  const hasAssistantOutput = useAuiState((state) => {
    const lastMessage = state.thread.messages.at(-1);
    return (
      lastMessage?.role === "assistant" &&
      lastMessage.content.some((part) => part.type === "text" && part.text.trim().length > 0)
    );
  });

  useEffect(() => {
    onSpeechStateChange(running, hasAssistantOutput);
  }, [running, hasAssistantOutput, onSpeechStateChange]);

  return null;
}

function ComposerActions({
  muted,
  pending,
  speaking,
  onMute,
  onStop,
}: {
  muted: boolean;
  pending: boolean;
  speaking: boolean;
  onMute(): void;
  onStop(): void;
}) {
  const running = useAuiState((state) => state.thread.isRunning);
  return (
    <div className="assistant-compose-actions">
      <IconButton label={muted ? "Unmute Patch" : "Mute Patch"} onClick={onMute}>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <path d="M11 5 6 9H3v6h3l5 4V5Z" strokeLinejoin="round" />
          {muted ? (
            <path d="m16 9 5 6m0-6-5 6" strokeLinecap="round" />
          ) : (
            <path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" strokeLinecap="round" />
          )}
        </svg>
      </IconButton>
      {running || speaking ? (
        <Button size="compact" variant="quiet" onClick={onStop}>
          Stop
        </Button>
      ) : (
        <ComposerPrimitive.Send asChild>
          <IconButton label="Send" disabled={pending}>
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12h13" />
              <path d="m13 6 6 6-6 6" />
            </svg>
          </IconButton>
        </ComposerPrimitive.Send>
      )}
    </div>
  );
}
export interface AssistantHelp {
  readonly description: string;
  readonly label?: string;
  readonly placeholder?: string;
  readonly note?: string;
  readonly suggestions: readonly { label: string; prompt: string }[];
  answer(
    input: string,
    signal?: AbortSignal,
    history?: readonly ChatHistoryMessage[],
    onConversationExpired?: () => void,
  ): string | Promise<string> | AsyncIterable<string | ChatTextUpdate>;
}

const fallbackPatchSuggestions = [
  { label: "Explain my savings", prompt: "Explain my savings" },
  { label: "What can I spend?", prompt: "Explain safe to spend" },
] as const;

function restoredAssistantStatus(reason: unknown): MessageStatus | undefined {
  if (reason === "aborted") return { type: "incomplete", reason: "cancelled" };
  if (reason === "error") return { type: "incomplete", reason: "error" };
  if (reason === "length") return { type: "incomplete", reason: "length" };
  if (reason === "interrupted") return { type: "incomplete", reason: "other" };
  return undefined;
}

function incompleteStatusLabel(status: Extract<MessageStatus, { type: "incomplete" }>): string {
  switch (status.reason) {
    case "cancelled":
      return "This reply was stopped before it finished.";
    case "length":
      return "This reply reached its length limit before it finished.";
    case "other":
      return "This reply was interrupted before it finished.";
    case "error":
      return "That response couldn’t finish. Try again.";
    case "content-filter":
      return "This reply could not be shown.";
    case "tool-calls":
      return "This reply needs more information before it can continue.";
  }
}

function rankPatchSuggestions(
  suggestions: readonly { label: string; prompt: string }[],
  routeKey?: string,
) {
  const contextWords = (routeKey ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2);
  return suggestions
    .filter(
      (suggestion, index, all) =>
        all.findIndex((item) => item.prompt === suggestion.prompt) === index,
    )
    .map((suggestion, index) => {
      const text = `${suggestion.label} ${suggestion.prompt}`.toLowerCase();
      const score = contextWords.reduce((total, word) => total + (text.includes(word) ? 2 : 0), 0);
      return { suggestion, index, score };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ suggestion }) => suggestion);
}

export function AssistantPanel({
  help,
  available = true,
  routeKey,
}: { help?: AssistantHelp; available?: boolean; routeKey?: string } = {}) {
  const { controller, snapshot } = useGuidance();
  const scheduler = useRenderCoordinator();
  const historyScope = useRef<{
    help: AssistantHelp | undefined;
    startId: string | undefined;
  } | null>(null);
  useEffect(() => {
    historyScope.current = null;
  }, [help, available]);
  const speech = usePatchSpeech();
  const speechRef = useRef(speech);
  speechRef.current = speech;
  const { bridge, enabledRef } = speech;
  const [threadSpeechState, setThreadSpeechState] = useState({
    running: false,
    hasAssistantOutput: false,
  });
  const onSpeechStateChange = useCallback((running: boolean, hasAssistantOutput: boolean) => {
    setThreadSpeechState((current) =>
      current.running === running && current.hasAssistantOutput === hasAssistantOutput
        ? current
        : { running, hasAssistantOutput },
    );
  }, []);
  const speechPhase = getPatchSpeechPhase({
    threadRunning: threadSpeechState.running,
    hasAssistantOutput: threadSpeechState.hasAssistantOutput,
    speechEnabled: speech.enabled,
    modelPhase: speech.modelState?.phase ?? "idle",
    bridge: speech.state,
  });
  const [intent, setIntent] = useState<"idle" | "explain" | "celebrate">("idle");
  const [drawerHeld, setDrawerHeld] = useState(false);
  const drawerHeldRef = useRef(false);
  const homePlacementScheduleRef = useRef<(() => void) | null>(null);
  const launcherPlacementScheduleRef = useRef<(() => void) | null>(null);
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(false);
  const [drawer, dispatchDrawer] = useReducer(reducePatchDrawer, "home");
  const open = drawer === "chat";
  const [hasMessages, setHasMessages] = useState(false);
  const [planningContext, setPlanningContext] = useState<PatchPlanningContext | null>(null);
  const [planningAccessBusy, setPlanningAccessBusy] = useState(false);
  const [planningAccessError, setPlanningAccessError] = useState<string>();
  const planningSessionId = readPatchConversationId();
  async function refreshPlanning() {
    const id = readPatchConversationId();
    if (!id) return;
    try {
      setPlanningContext(await loadPatchPlanningContext(id));
    } catch {
      /* Written reply remains usable. */
    }
  }
  useEffect(() => {
    if (!open) return;
    let active = true;
    const id = readPatchConversationId();
    if (id)
      loadPatchPlanningContext(id).then(
        (value) => {
          if (active) setPlanningContext(value);
        },
        () => {},
      );
    return () => {
      active = false;
    };
  }, [open]);

  const clearExpiredConversationAfterRun = useRef(false);
  const previousRoute = useRef(routeKey);
  const showSuggestions = hasPatchQuestionPrompts(drawer);
  const emerged = !["home", "opening", "closing"].includes(drawer);
  const leaving = drawer === "returning";
  const rankedSuggestions = useMemo(
    () => rankPatchSuggestions(help?.suggestions ?? fallbackPatchSuggestions, routeKey),
    [help?.suggestions, routeKey],
  );
  const visibleSuggestions = rankedSuggestions.slice(0, 3);
  const additionalSuggestions = rankedSuggestions.slice(3);
  useEffect(() => {
    if (drawer !== "opening" && drawer !== "closing") return;
    if (drawer === "closing" && drawerHeld) return;
    const timer = setTimeout(
      () => dispatchDrawer("phase-complete"),
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220,
    );
    return () => clearTimeout(timer);
  }, [drawer, drawerHeld]);
  const [placement, setPlacement] = useState<{
    x: number;
    y: number;
    targetX: number;
    targetY: number;
  } | null>(null);
  const [narrationPointAt, setNarrationPointAt] = useState<{
    x: number;
    y: number;
    space: "pixels";
  } | null>(null);
  const [launcherClearance, setLauncherClearance] = useState<
    "pending" | "clear" | "compact" | "unavailable" | "guided"
  >("pending");
  const conversationRef = useRef<HTMLElement>(null);
  const assistantRef = useRef<HTMLDivElement>(null);
  const drawerButtonRef = useRef<HTMLButtonElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const suggestionsPlacementScheduleRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const update = () => {
      const viewport = window.visualViewport;
      assistantRef.current?.style.setProperty(
        "--patch-visible-height",
        `${viewport?.height ?? innerHeight}px`,
      );
      assistantRef.current?.style.setProperty(
        "--patch-keyboard-inset",
        `${Math.max(0, innerHeight - (viewport?.height ?? innerHeight) - (viewport?.offsetTop ?? 0))}px`,
      );
    };
    update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
    };
  }, []);
  useEffect(() => {
    const button = drawerButtonRef.current;
    if (!button) return;
    const clearInlinePosition = () => {
      button.style.removeProperty("--patch-home-top");
      button.style.removeProperty("--patch-home-bottom");
      button.style.removeProperty("--patch-home-right");
    };
    if (!available) {
      clearInlinePosition();
      return;
    }
    let frame = 0;
    const visualViewport = window.visualViewport;
    const position = () => {
      frame = 0;
      if (drawerHeldRef.current || document.hidden) return;
      const viewportBox = {
        left: visualViewport?.offsetLeft ?? 0,
        top: visualViewport?.offsetTop ?? 0,
        width: visualViewport?.width ?? window.innerWidth,
        height: visualViewport?.height ?? window.innerHeight,
      };
      const handleBox = button.getBoundingClientRect();
      if (handleBox.width === 0 || handleBox.height === 0) return;
      const computed = getComputedStyle(button);
      const inset = (name: string) => {
        const value = Number.parseFloat(computed.getPropertyValue(name));
        return Number.isFinite(value) ? value : 0;
      };
      let bottomInset = inset("--patch-safe-bottom");
      const navigation = document.querySelector<HTMLElement>("[data-app-navigation]");
      const navigationBox = navigation?.getBoundingClientRect();
      const handleLeft = viewportBox.left + viewportBox.width - handleBox.width;
      if (
        navigationBox &&
        navigationBox.left < viewportBox.left + viewportBox.width &&
        navigationBox.right > handleLeft &&
        navigationBox.bottom >= viewportBox.top + viewportBox.height - 1
      ) {
        bottomInset = Math.max(
          bottomInset,
          viewportBox.top + viewportBox.height - navigationBox.top,
        );
      }
      const viewportRight = viewportBox.left + viewportBox.width;
      const viewportBottom = viewportBox.top + viewportBox.height;
      const obstacles = patchObstacleRects().filter(
        (box) =>
          box.right > handleLeft &&
          box.left < viewportRight &&
          box.bottom > viewportBox.top &&
          box.top < viewportBottom,
      );
      const top = findPatchHandleTop({
        viewport: viewportBox,
        handleWidth: handleBox.width,
        handleHeight: handleBox.height,
        desiredTop: handleBox.top,
        topInset: inset("--patch-safe-top"),
        bottomInset,
        obstacles,
      });
      if (top === null) {
        clearInlinePosition();
        button.dataset.homeClearance = "unavailable";
        return;
      }
      button.dataset.homeClearance = "clear";
      button.style.setProperty("--patch-home-top", top + "px");
      button.style.setProperty("--patch-home-bottom", "auto");
      button.style.setProperty(
        "--patch-home-right",
        Math.max(0, window.innerWidth - viewportBox.left - viewportBox.width) + "px",
      );
    };
    const schedule = () => {
      if (drawerHeldRef.current || frame) return;
      frame = requestAnimationFrame(position);
    };
    homePlacementScheduleRef.current = schedule;
    schedule();

    const routeContent = document.querySelector<HTMLElement>("[data-route-content]");
    const mutations =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    if (routeContent) {
      mutations?.observe(routeContent, {
        attributes: true,
        attributeFilter: [
          "aria-expanded",
          "class",
          "disabled",
          "hidden",
          "open",
          "data-patch-protected",
        ],
        childList: true,
        subtree: true,
      });
    }
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    if (routeContent) sizes?.observe(routeContent);
    const onFocus = () => schedule();
    const onVisibility = () => {
      if (!document.hidden) schedule();
    };
    window.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    visualViewport?.addEventListener("resize", schedule);
    visualViewport?.addEventListener("scroll", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      homePlacementScheduleRef.current = null;
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      visualViewport?.removeEventListener("resize", schedule);
      visualViewport?.removeEventListener("scroll", schedule);
      mutations?.disconnect();
      sizes?.disconnect();
    };
  }, [available, drawer, drawerHeld]);
  useLayoutEffect(() => {
    const button = launcherRef.current;
    if (!button) return;
    const clearPosition = () => {
      for (const property of [
        "--patch-launcher-left",
        "--patch-launcher-top",
        "--patch-launcher-right",
        "--patch-launcher-bottom",
        "--patch-launcher-width",
        "--patch-launcher-height",
        "--patch-model-size",
      ])
        button.style.removeProperty(property);
    };
    const setClearance = (value: typeof launcherClearance) => {
      if (button.dataset.clearance === value) return;
      button.dataset.clearance = value;
      setLauncherClearance(value);
    };
    let movement: Animation | null = null;
    const moveLauncher = (left: number, top: number, previous: DOMRect) => {
      const anchored = Boolean(button.style.getPropertyValue("--patch-launcher-left"));
      button.style.setProperty("--patch-launcher-left", `${left}px`);
      button.style.setProperty("--patch-launcher-top", `${top}px`);
      button.style.setProperty("--patch-launcher-right", "auto");
      button.style.setProperty("--patch-launcher-bottom", "auto");
      // Keep the composer above the resting character, including when the
      // clearance system has moved it. Opening chat must not hide its controls
      // beneath the character's hit target or move the character itself.
      assistantRef.current?.style.setProperty(
        "--patch-conversation-bottom",
        `${window.innerHeight - top + 12}px`,
      );
      const dx = previous.left - left,
        dy = previous.top - top;
      if (
        anchored &&
        (Math.abs(dx) > 1 || Math.abs(dy) > 1) &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        movement?.cancel();
        movement = button.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
          { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
      }
    };
    const place = () => {
      frame = 0;
      if (drawerHeldRef.current || document.hidden) return;
      if (!available) {
        clearPosition();
        setClearance("pending");
        return;
      }
      // Opening controls must not change the character’s resting anchor.
      // Only a viewport change (including the keyboard) can move an open cat.
      if (leaving) return;
      const viewport = window.visualViewport;
      const viewportBox = {
        left: viewport?.offsetLeft ?? 0,
        top: viewport?.offsetTop ?? 0,
        width: viewport?.width ?? innerWidth,
        height: viewport?.height ?? innerHeight,
      };
      const safe = patchInsets(drawerButtonRef.current ?? button);
      const navigation = document.querySelector<HTMLElement>("[data-app-navigation]");
      const navigationRect = navigation?.getBoundingClientRect();
      const bottomInset =
        navigationRect &&
        navigationRect.bottom >= viewportBox.top + viewportBox.height - 1 &&
        (navigationRect.right >= viewportBox.left + viewportBox.width - 1 ||
          navigationRect.width >= viewportBox.width * 0.6)
          ? Math.max(safe.bottom, viewportBox.top + viewportBox.height - navigationRect.top)
          : safe.bottom;
      const obstacles = patchObstacleRects();
      const handle = drawerButtonRef.current?.getBoundingClientRect();
      if (handle && handle.width && handle.height)
        obstacles.push({
          top: handle.top,
          right: handle.right,
          bottom: handle.bottom,
          left: handle.left,
        });
      const desired = button.getBoundingClientRect();
      if (drawer === "chat" && button.style.getPropertyValue("--patch-launcher-left")) {
        const left = Math.max(
          viewportBox.left + safe.left + 12,
          Math.min(
            desired.left,
            viewportBox.left + viewportBox.width - safe.right - desired.width - 12,
          ),
        );
        const top = Math.max(
          viewportBox.top + safe.top + 12,
          Math.min(
            desired.top,
            viewportBox.top + viewportBox.height - bottomInset - desired.height - 12,
          ),
        );
        moveLauncher(left, top, desired);
        return;
      }
      const find = (box: DOMRect) =>
        findPatchSuggestionPlacement({
          viewport: viewportBox,
          width: box.width,
          height: box.height,
          desired: { left: box.left, top: box.top },
          topInset: safe.top,
          rightInset: safe.right,
          bottomInset,
          leftInset: safe.left,
          obstacles,
        });
      let catPlacement = find(desired);
      if (!catPlacement) {
        button.style.setProperty("--patch-launcher-width", "56px");
        button.style.setProperty("--patch-launcher-height", "64px");
        button.style.setProperty("--patch-model-size", "56px");
        catPlacement = find(button.getBoundingClientRect());
      }
      if (!catPlacement) {
        clearPosition();
        setClearance("unavailable");
        if (drawer === "emerging") dispatchDrawer("phase-complete");
        return;
      }
      moveLauncher(catPlacement.left, catPlacement.top, desired);
      setClearance(button.style.getPropertyValue("--patch-launcher-width") ? "compact" : "clear");
    };
    let frame = 0;
    const schedule = () => {
      if (drawerHeldRef.current || frame) return;
      frame = requestAnimationFrame(place);
    };
    launcherPlacementScheduleRef.current = schedule;
    place();
    const routeContent = document.querySelector<HTMLElement>("[data-route-content]");
    const mutations = new MutationObserver(schedule);
    if (routeContent)
      mutations.observe(routeContent, {
        attributes: true,
        attributeFilter: [
          "aria-expanded",
          "class",
          "disabled",
          "hidden",
          "open",
          "data-patch-protected",
        ],
        childList: true,
        subtree: true,
      });
    const sizes = new ResizeObserver(schedule);
    if (routeContent) sizes.observe(routeContent);
    const onVisibility = () => !document.hidden && schedule();
    window.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", onVisibility);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      movement?.cancel();
      launcherPlacementScheduleRef.current = null;
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", onVisibility);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      mutations.disconnect();
      sizes.disconnect();
    };
  }, [available, drawer, drawerHeld, leaving, routeKey]);
  useLayoutEffect(() => {
    const questions = suggestionsRef.current;
    if (!questions || !available || !showSuggestions) return;
    let frame = 0;
    const viewport = window.visualViewport;
    const schedule = () => {
      if (frame || document.hidden) return;
      frame = requestAnimationFrame(position);
    };
    const position = () => {
      frame = 0;
      if (document.hidden || drawerHeldRef.current) return;

      const viewportBox = {
        left: viewport?.offsetLeft ?? 0,
        top: viewport?.offsetTop ?? 0,
        width: viewport?.width ?? innerWidth,
        height: viewport?.height ?? innerHeight,
      };
      const safe = patchInsets(questions);
      const navigation = document
        .querySelector<HTMLElement>("[data-app-navigation]")
        ?.getBoundingClientRect();
      const bottomInset =
        navigation &&
        navigation.bottom >= viewportBox.top + viewportBox.height - 1 &&
        navigation.width >= viewportBox.width * 0.6
          ? Math.max(safe.bottom, viewportBox.top + viewportBox.height - navigation.top)
          : safe.bottom;
      const anchor =
        launcherRef.current?.getBoundingClientRect() ??
        drawerButtonRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const obstacles = patchObstacleRects();
      obstacles.push(anchor);
      const composer = conversationRef.current
        ?.querySelector(".assistant-composer")
        ?.getBoundingClientRect();
      if (composer) obstacles.push(composer);
      const clusterTop = Math.min(anchor.top, composer?.top ?? anchor.top);
      const tryPlacement = (compact: boolean, protectCharts: boolean) => {
        questions.dataset.placement = compact ? "compact" : "overlay";
        const box = questions.getBoundingClientRect();
        const desired = {
          left: anchor.right - box.width,
          top: clusterTop - box.height - 12,
        };
        const candidate = findPatchSuggestionPlacement({
          viewport: viewportBox,
          width: box.width,
          height: box.height,
          desired,
          topInset: safe.top,
          rightInset: safe.right,
          bottomInset,
          leftInset: safe.left,
          obstacles: protectCharts
            ? obstacles
            : [
                ...Array.from(
                  document.querySelectorAll<HTMLElement>(
                    patchControlSelector + ", [data-app-navigation]",
                  ),
                )
                  .filter((e) => !e.closest(".patch-assistant"))
                  .map((e) => e.getBoundingClientRect()),
                anchor,
                ...(composer ? [composer] : []),
              ],
        });
        return candidate &&
          Math.hypot(candidate.left - desired.left, candidate.top - desired.top) <= 128
          ? candidate
          : null;
      };
      // Prefer the three-bubble arc. Dense views use a compact nearby stack;
      // explicitly opened suggestions may cover non-interactive card space,
      // but never disappear into document flow or cover primary controls.
      const candidate =
        tryPlacement(false, true) ?? tryPlacement(true, true) ?? tryPlacement(true, false);
      const box = questions.getBoundingClientRect();
      const left =
        candidate?.left ??
        Math.max(
          viewportBox.left + 12,
          Math.min(
            anchor.left - box.width - 12,
            viewportBox.left + viewportBox.width - box.width - 12,
          ),
        );
      const top =
        candidate?.top ??
        Math.max(
          viewportBox.top + 12,
          Math.min(
            clusterTop - box.height - 12,
            viewportBox.top + viewportBox.height - bottomInset - box.height - 12,
          ),
        );
      questions.style.setProperty("--patch-questions-left", `${left}px`);
      questions.style.setProperty("--patch-questions-top", `${top}px`);
      questions.style.setProperty("--patch-questions-right", "auto");
      questions.style.setProperty("--patch-questions-bottom", "auto");
    };
    suggestionsPlacementScheduleRef.current = schedule;
    position();
    const routeContent = document.querySelector<HTMLElement>("[data-route-content]");
    const mutations = new MutationObserver(schedule);
    if (routeContent)
      mutations.observe(routeContent, {
        attributes: true,
        attributeFilter: [
          "aria-expanded",
          "class",
          "disabled",
          "hidden",
          "open",
          "data-patch-protected",
        ],
        childList: true,
        subtree: true,
      });
    mutations.observe(questions, {
      attributes: true,
      attributeFilter: ["aria-expanded", "data-expanded", "class"],
      childList: true,
      subtree: true,
    });
    const sizes = new ResizeObserver(schedule);
    if (routeContent) sizes.observe(routeContent);
    sizes.observe(questions);
    const onVisibility = () => !document.hidden && schedule();
    window.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", onVisibility);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      suggestionsPlacementScheduleRef.current = null;
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", onVisibility);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      mutations.disconnect();
      sizes.disconnect();
    };
  }, [
    available,
    showSuggestions,
    drawerHeld,
    routeKey,
    suggestionsExpanded,
    visibleSuggestions.length,
  ]);
  const [error, setError] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  useEffect(() => {
    const targetId = snapshot?.highlight?.target;
    if (!targetId) {
      setPlacement(null);
      return;
    }
    // Targets are app-owned semantic IDs validated at the command boundary.
    const candidates = document.querySelectorAll<HTMLElement>(`[data-guide-target="${targetId}"]`);
    const target = Array.from(candidates).find(
      (element) => element.getBoundingClientRect().height > 0,
    );
    if (!target) return;
    target.scrollIntoView({
      block: "center",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    const update = () => {
      const box = target.getBoundingClientRect();
      const viewport = window.visualViewport;
      const width = viewport?.width ?? innerWidth,
        height = viewport?.height ?? innerHeight;
      const left = viewport?.offsetLeft ?? 0,
        top = viewport?.offsetTop ?? 0;
      const cat = launcherRef.current?.getBoundingClientRect();
      const x = cat?.left ?? Math.max(left + 8, Math.min(left + width - 136, box.right - 30));
      const y = cat?.top ?? Math.max(top + 8, Math.min(top + height - 150, box.top - 110));
      setPlacement({
        x,
        y,
        targetX: box.right - 12,
        targetY: box.top + Math.min(box.height / 2, 70),
      });
    };
    const interrupt = () => controller?.cancel("interrupt");
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    window.addEventListener("wheel", interrupt, { passive: true });
    window.addEventListener("touchstart", interrupt, { passive: true });
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.removeEventListener("wheel", interrupt);
      window.removeEventListener("touchstart", interrupt);
    };
  }, [snapshot?.highlight?.commandId, controller]);
  const narrationTarget = narrationTargetForSentence(speech.state?.activeText ?? "");
  useEffect(() => {
    setNarrationPointAt(null);
    if (
      !available ||
      !emerged ||
      placement ||
      document.hidden ||
      speech.modelState?.phase !== "playing" ||
      !narrationTarget
    )
      return;
    const publishPointAt = (next: { x: number; y: number; space: "pixels" } | null) => {
      setNarrationPointAt((current) =>
        current?.x === next?.x && current?.y === next?.y && current?.space === next?.space
          ? current
          : next,
      );
    };
    const update = () => {
      if (document.hidden || speech.modelState?.phase !== "playing") {
        publishPointAt(null);
        return;
      }
      const visibleTarget = Array.from(
        document.querySelectorAll<HTMLElement>("[data-patch-narration-target]"),
      )
        .filter((element) => element.dataset.patchNarrationTarget === narrationTarget)
        .map((element) => ({ element, box: fullyVisibleRect(element) }))
        .find((candidate) => candidate.box !== null);
      const targetBox = visibleTarget?.box ?? null;
      const launcherBox = launcherRef.current?.getBoundingClientRect();
      if (!targetBox || !launcherBox || launcherBox.width <= 0 || launcherBox.height <= 0) {
        publishPointAt(null);
        return;
      }
      publishPointAt({
        x: targetBox.left + targetBox.width / 2 - launcherBox.left,
        y: targetBox.top + targetBox.height / 2 - launcherBox.top,
        space: "pixels",
      });
    };
    update();
    const routeContent = document.querySelector<HTMLElement>("[data-route-content]");
    const mutations = new MutationObserver(update);
    if (routeContent)
      mutations.observe(routeContent, {
        attributes: true,
        attributeFilter: ["aria-hidden", "data-patch-narration-target", "hidden"],
        childList: true,
        subtree: true,
      });
    const sizes = new ResizeObserver(update);
    const target = Array.from(
      document.querySelectorAll<HTMLElement>("[data-patch-narration-target]"),
    ).find(
      (element) =>
        element.dataset.patchNarrationTarget === narrationTarget && fullyVisibleRect(element),
    );
    if (target) sizes.observe(target);
    if (launcherRef.current) sizes.observe(launcherRef.current);
    const onVisibility = () => update();
    window.addEventListener("scroll", update, { capture: true, passive: true });
    window.addEventListener("resize", update);
    document.addEventListener("visibilitychange", onVisibility);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      document.removeEventListener("visibilitychange", onVisibility);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      mutations.disconnect();
      sizes.disconnect();
    };
  }, [
    available,
    emerged,
    placement,
    narrationTarget,
    routeKey,
    speech.modelState?.phase,
    speech.state?.activeText,
  ]);
  const adapter = useMemo<ChatModelAdapter>(
    () => ({
      async *run({ messages, abortSignal }) {
        controller?.cancel("interrupt");
        // The owning user message keeps controls attached to this response across
        // streaming, narration, and replay.
        const turnId = messages.at(-1)?.id ?? crypto.randomUUID();
        bridge?.cancel();
        if (enabledRef.current) bridge?.begin(turnId);
        const abortSpeech = () => {
          bridge?.cancel(turnId);
          speech.cancel();
        };
        abortSignal.addEventListener("abort", abortSpeech, { once: true });
        let completed = false;
        let replacedTextForSpeech: string | undefined;
        try {
          const rawInput =
            messages
              .at(-1)
              ?.content.filter((p) => p.type === "text")
              .map((p) => p.text)
              .join(" ") ?? "";
          if (!historyScope.current || historyScope.current.help !== help) {
            historyScope.current = { help, startId: messages.at(-1)?.id };
          }
          const start = messages.findIndex(
            (message) => message.id === historyScope.current?.startId,
          );
          const history: ChatHistoryMessage[] = [];
          // Only whole completed exchanges from this help scope enter the prompt.
          for (let i = Math.max(start, 0); start >= 0 && i < messages.length - 2; i++) {
            const user = messages[i],
              assistant = messages[i + 1];
            if (
              user.role !== "user" ||
              assistant.role !== "assistant" ||
              assistant.status.type !== "complete"
            )
              continue;
            const content = (message: typeof user | typeof assistant) =>
              message.content
                .filter((part) => part.type === "text")
                .map((part) => part.text)
                .join(" ");
            history.push(
              { role: "user", content: content(user) },
              { role: "assistant", content: content(assistant) },
            );
            i++;
          }
          const input = rawInput.toLowerCase();
          const target = input.includes("saving")
            ? "savings"
            : input.includes("review")
              ? "review"
              : input.includes("allocat") || input.includes("paycheck")
                ? "allocations"
                : "safe-to-spend";
          const context = controller?.getSnapshot().context;

          const answers = {
            "safe-to-spend":
              "Safe to spend is what remains after bills and savings have been reserved for this pay period. The highlighted amount comes from the example budget. It is a planning figure, not your bank balance.",
            savings:
              "Savings is money reserved toward your goals. A month-end review can propose where excess savings goes after obligations and reserves are protected.",
            review:
              "A confirmed paycheck starts a pay-period review. Month-end has a different job: deciding how excess savings supports your goals. This preview does not save or approve changes.",
            allocations:
              "The flow splits this example paycheck into bills, savings, and flexible spending. The three amounts add up to the received total. Tap any allocation to inspect it in both the chart and table.",
          };
          const speechLoad = enabledRef.current ? speech.load().catch(() => undefined) : undefined;
          let answer = "";
          let streamed = false;
          let speechNeedsReplay = false;
          setIntent("explain");
          const result = help
            ? help.answer(rawInput, abortSignal, selectChatHistory(history), () => {
                clearExpiredConversationAfterRun.current = true;
              })
            : /spend|saving|review|allocat|paycheck|budget|hello|hi\b/.test(input)
              ? answers[target]
              : "I’m a scripted preview of Patch, not a connected AI model yet. Try asking about safe to spend, savings, the paycheck flow, or reviews. Your message stays in this browser session.";
          if (result && typeof result !== "string" && Symbol.asyncIterator in result) {
            streamed = true;
            for await (const delta of result) {
              if (abortSignal.aborted) return;
              if (typeof delta !== "string" && delta.type === "planning-update") {
                void refreshPlanning();
                continue;
              }

              if (typeof delta !== "string" && delta.type === "text-replace") {
                answer = delta.text;
                speechNeedsReplay = true;
                speech.cancel();
              } else {
                const text = typeof delta === "string" ? delta : delta.text;
                answer += text;
                if (enabledRef.current && !speechNeedsReplay) bridge?.pushTextDelta(turnId, text);
              }
              yield {
                content: [{ type: "text", text: projectSemanticText(answer, false) }],
              };
            }
          } else {
            answer = await result;
          }
          if (abortSignal.aborted) return;
          if (context && !help)
            controller?.dispatch({
              type: "highlight",
              commandId: crypto.randomUUID(),
              conversationId: context.conversationId,
              viewId: context.viewId,
              viewVersion: context.viewVersion,
              target,
              durationMs: 8000,
            });
          if (abortSignal.aborted) return;
          yield {
            content: [{ type: "text", text: projectSemanticText(answer, true) }],
          };
          if (abortSignal.aborted) return;
          // Loading starts alongside the network stream; text remains usable if
          // local voice is unavailable or still downloading.
          void speechLoad;
          if (enabledRef.current && !streamed) bridge?.pushTextDelta(turnId, answer);
          if (speechNeedsReplay) replacedTextForSpeech = answer;
          completed = true;
        } finally {
          setIntent("idle");
          abortSignal.removeEventListener("abort", abortSpeech);
          if (abortSignal.aborted) {
            bridge?.cancel(turnId);
            controller?.cancel("stop");
          } else if (completed && enabledRef.current) {
            if (replacedTextForSpeech !== undefined)
              bridge?.replayText(turnId, replacedTextForSpeech);
            else bridge?.finish(turnId);
          } else if (!completed) {
            bridge?.cancel(turnId);
            speech.cancel();
          }
        }
      },
    }),
    [help, controller, bridge, enabledRef],
  );
  const runtime = useLocalRuntime(adapter, {
    adapters: bridge ? { speech: bridge.adapter } : undefined,
  });
  useEffect(() => {
    const update = () => {
      const thread = runtime.thread.getState();
      if (!thread.isRunning && clearExpiredConversationAfterRun.current) {
        clearExpiredConversationAfterRun.current = false;
        let lastUserMessage = -1;
        for (let index = 0; index < thread.messages.length; index += 1) {
          if (thread.messages[index]?.role === "user") lastUserMessage = index;
        }
        runtime.thread.reset(lastUserMessage < 0 ? [] : thread.messages.slice(lastUserMessage));
        return;
      }
      setHasMessages(thread.messages.length > 0);
    };
    update();
    return runtime.thread.subscribe(update);
  }, [runtime]);
  useEffect(() => {
    if (!available || help?.label !== "Saved plan") return;
    const conversationId = readPatchConversationId();
    if (!conversationId) return;
    const abort = new AbortController();
    let active = true;
    const initialMessageId = runtime.thread.getState().messages.at(-1)?.id;
    const canApplyHistory = () =>
      active && runtime.thread.getState().messages.at(-1)?.id === initialMessageId;
    setHistoryLoading(true);
    void (async () => {
      try {
        const response = await fetch("/api/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: abort.signal,
          body: JSON.stringify({ action: "history", conversationId }),
        });
        if (response.status === 404) {
          if (!canApplyHistory()) return;
          forgetPatchConversationId();
          runtime.thread.reset([]);
          return;
        }
        if (response.status === 204 || !response.ok) return;
        const result: unknown = await response.json();
        if (
          !result ||
          typeof result !== "object" ||
          !("conversationId" in result) ||
          result.conversationId !== conversationId ||
          !("messages" in result) ||
          !Array.isArray(result.messages)
        )
          return;
        const messages = result.messages.flatMap((message, index) => {
          if (
            !message ||
            typeof message !== "object" ||
            !("role" in message) ||
            !(message.role === "user" || message.role === "assistant") ||
            !("content" in message) ||
            typeof message.content !== "string"
          )
            return [];
          const incompleteReason =
            "incompleteReason" in message ? message.incompleteReason : undefined;
          const incompleteStatus = restoredAssistantStatus(incompleteReason);
          return [
            {
              id: `patch-${conversationId}-${index}`,
              role: message.role,
              content:
                message.role === "assistant"
                  ? projectSemanticText(message.content, true)
                  : message.content,
              ...(message.role === "assistant"
                ? {
                    status: incompleteStatus ?? {
                      type: "complete",
                      reason: "stop",
                    },
                  }
                : {}),
            },
          ];
        });
        if (canApplyHistory()) {
          runtime.thread.reset(messages);
          rememberPatchConversationId(conversationId);
        }
      } catch {
        /* keep the current thread usable when resume is temporarily unavailable */
      } finally {
        if (active) setHistoryLoading(false);
      }
    })();
    return () => {
      active = false;
      abort.abort();
    };
  }, [available, help?.label, runtime]);
  useEffect(() => {
    if (help?.label !== "Saved plan") return;
    const clearIfExpired = () => {
      if (runtime.thread.getState().isRunning) return;
      const session = inspectPatchConversationSession();
      if (session.state !== "expired") return;
      runtime.thread.reset([]);
      setHasMessages(false);
      speechRef.current.cancel();
    };
    const timer = window.setInterval(clearIfExpired, 60_000);
    return () => window.clearInterval(timer);
  }, [help?.label, runtime]);
  useEffect(() => {
    if (previousRoute.current === routeKey) return;
    previousRoute.current = routeKey;
    if (drawer === "home") return;
    if (runtime.thread.getState().isRunning) runtime.thread.cancelRun();
    speechRef.current.cancel();
    controller?.cancel("navigation");
    dispatchDrawer("send-home");
  }, [routeKey, drawer, runtime, controller]);
  useEffect(() => {
    if (available) return;
    if (runtime.thread.getState().isRunning) runtime.thread.cancelRun();
    speechRef.current.cancel();
    controller?.cancel("navigation");
    dispatchDrawer("send-home");
  }, [available, runtime, controller]);
  useEffect(
    () => () => {
      if (runtime.thread.getState().isRunning) runtime.thread.cancelRun();
      speech.cancel();
      controller?.cancel("navigation");
    },
    [runtime, controller, bridge],
  );
  const tuckAway = () => {
    if (runtime.thread.getState().isRunning) runtime.thread.cancelRun();
    speech.cancel();
    controller?.cancel("stop");
    dispatchDrawer("send-home");
  };
  const sendPatchHome = () => {
    const conversationId = readPatchConversationId();
    forgetPatchConversationId();
    setPlanningContext(null);
    void requestPatchConversationDismissal(conversationId);
    if (runtime.thread.getState().isRunning) runtime.thread.cancelRun();
    speechRef.current.cancel();
    controller?.cancel("stop");
    runtime.thread.reset([]);
    setHasMessages(false);
    dispatchDrawer("send-home");
  };
  const releaseDrawerHold = () => {
    drawerHeldRef.current = false;
    setDrawerHeld(false);
    if (drawer === "home") {
      homePlacementScheduleRef.current?.();
      launcherPlacementScheduleRef.current?.();
      suggestionsPlacementScheduleRef.current?.();
      return;
    }
    homePlacementScheduleRef.current?.();
    launcherPlacementScheduleRef.current?.();
    suggestionsPlacementScheduleRef.current?.();
  };
  const toggleSuggestions = () => {
    const willExpand = !suggestionsExpanded;
    setSuggestionsExpanded(willExpand);
  };
  useEffect(() => {
    if (!emerged) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (drawerHeld || runtime.thread.getState().isRunning || bridge?.getSnapshot().speaking) {
          reset();
          return;
        }
        tuckAway();
      }, 45000);
    };
    reset();
    window.addEventListener("pointerdown", reset, { passive: true });
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [emerged, runtime, bridge, controller, drawerHeld]);
  const closeConversation = useEffectEvent(() => {
    if (runtime.thread.getState().isRunning) runtime.thread.cancelRun();
    speech.cancel();
    controller?.cancel("stop");
    dispatchDrawer("toggle-patch");
  });
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (conversationRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".patch-launcher, .patch-questions")) return;
      closeConversation();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeConversation();
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div
        className={`patch-assistant ${stylex.props(assistantStyles.root).className}`}
        ref={assistantRef}
        aria-hidden={!available}
        data-assistant-available={available}
        style={{ display: available ? undefined : "none" }}
        data-voice-phase={speech.modelState?.phase ?? "idle"}
        data-voice-enabled={speech.enabled}
        data-audio-samples={speech.modelState?.audio?.sampleCount ?? 0}
        data-speaking={speech.state?.speaking ?? false}
        data-assistant-open={open}
        data-patch-state={drawer}
      >
        <button
          className="patch-drawer"
          ref={drawerButtonRef}
          data-open={drawerHeld || isPatchDrawerOpen(drawer)}
          aria-label={drawer === "home" ? "Let Patch out" : "Send Patch home"}
          onClick={(event) => {
            if (event.detail === 0) {
              if (drawer === "home") dispatchDrawer("summon");
              else sendPatchHome();
            }
          }}
          onPointerDown={(event) => {
            drawerHeldRef.current = true;
            setDrawerHeld(true);
            event.currentTarget.setPointerCapture(event.pointerId);
            if (drawer === "home" || drawer === "closing" || drawer === "returning")
              dispatchDrawer("summon");
            else sendPatchHome();
          }}
          onPointerUp={releaseDrawerHold}
          onPointerCancel={releaseDrawerHold}
          onLostPointerCapture={releaseDrawerHold}
        >
          <svg viewBox="0 0 48 48" width="28" height="28" fill="none" aria-hidden="true">
            <path
              d="M8 23 7 6l14 10h6L41 6l-1 17 2 7-7 10-11 4-11-4-7-10 2-7Z"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path
              d="m12 24 8-4h8l8 4-2 10-10 5-10-5-2-10Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M19 26v6m10-6v6"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
          <span className="sr-only">Tap or pull inward to summon Patch</span>
        </button>
        {emerged && (
          <div
            className="patch-stage"
            data-leaving={leaving}
            onAnimationEnd={(event) => {
              // The DOM exit can finish after visibility suspends the model.
              // Its completion must release the drawer without hidden GPU work.
              if (leaving && event.animationName === "patch-tuck") dispatchDrawer("phase-complete");
            }}
          >
            <button
              className="patch-launcher"
              ref={launcherRef}
              data-clearance={launcherClearance}
              data-patch-owned="companion"
              aria-label={open ? "Close Patch assistant" : "Talk to Patch"}
              aria-expanded={open}
              aria-controls="patch-conversation"
              onClick={() => {
                if (!open) speech.unlock();
                dispatchDrawer("toggle-patch");
                if (open) {
                  if (runtime.thread.getState().isRunning) runtime.thread.cancelRun();
                  speech.cancel();
                  controller?.cancel("stop");
                }
              }}
            >
              {scheduler && (
                <PatchCompanion
                  className="patch-floating-model"
                  scheduler={scheduler}
                  active={
                    available &&
                    launcherClearance !== "pending" &&
                    launcherClearance !== "unavailable"
                  }
                  pointAt={
                    placement
                      ? {
                          x: placement.targetX - placement.x,
                          y: placement.targetY - placement.y,
                          space: "pixels",
                        }
                      : narrationPointAt
                  }
                  speechPhase={speechPhase}
                  intent={
                    drawer === "emerging"
                      ? "emerge"
                      : drawer === "returning"
                        ? "return"
                        : speech.state?.speaking
                          ? "explain"
                          : intent
                  }
                  onAnimationStateChange={(state) => {
                    if (
                      (drawer === "emerging" && state.completedIntent === "emerge") ||
                      (drawer === "returning" && state.completedIntent === "return")
                    )
                      dispatchDrawer("phase-complete");
                  }}
                  onError={() => {
                    setError(true);
                    dispatchDrawer("phase-complete");
                  }}
                />
              )}
              {error && <span className="patch-bubble">Patch unavailable</span>}
            </button>
          </div>
        )}
        {showSuggestions && (
          <div
            className="patch-questions"
            ref={suggestionsRef}
            data-patch-owned="suggestions"
            data-placement="pending"
            role="group"
            aria-label="Patch suggestions"
            data-expanded={suggestionsExpanded}
          >
            <div className="patch-suggestion-orbit" aria-label="Suggested questions">
              {visibleSuggestions.map((item, index) => (
                <Button
                  key={item.prompt}
                  className={`patch-suggestion patch-suggestion-${index + 1}`}
                  variant="secondary"
                  onClick={() => {
                    dispatchDrawer("open-chat");
                    speech.unlock();
                    runtime.thread.append(item.prompt);
                  }}
                >
                  {item.label}
                </Button>
              ))}
            </div>
            {rankedSuggestions.length > 0 && (
              <>
                {suggestionsExpanded && (
                  <div id="patch-more-suggestions" className="patch-more-suggestions">
                    {rankedSuggestions.map((item) => (
                      <Button
                        key={item.prompt}
                        variant="secondary"
                        size="compact"
                        onClick={() => {
                          dispatchDrawer("open-chat");
                          speech.unlock();
                          runtime.thread.append(item.prompt);
                        }}
                      >
                        {item.label}
                      </Button>
                    ))}
                  </div>
                )}
              </>
            )}
            <div className="patch-suggestions-actions">
              {rankedSuggestions.length > 0 && (
                <Button
                  className={
                    additionalSuggestions.length > 0
                      ? "patch-suggestions-toggle"
                      : "patch-fallback-toggle"
                  }
                  aria-label={suggestionsExpanded ? "Fewer suggestions" : "More suggestions"}
                  variant="secondary"
                  size="compact"
                  aria-expanded={suggestionsExpanded}
                  aria-controls="patch-more-suggestions"
                  onClick={toggleSuggestions}
                >
                  {suggestionsExpanded ? "Less" : "More"}
                </Button>
              )}
              <Button
                className="patch-chat-open"
                variant="secondary"
                onClick={() => {
                  speech.unlock();
                  dispatchDrawer("open-chat");
                }}
              >
                Open chat
              </Button>
            </div>
          </div>
        )}
        {open && (
          <section
            className="assistant-panel floating-conversation"
            id="patch-conversation"
            aria-label="Patch conversation"
            ref={conversationRef}
          >
            <PatchSpeechContext.Provider value={speech}>
              <ThreadPrimitive.Root className="assistant-thread">
                <ThreadPrimitive.Viewport
                  scrollToBottomOnInitialize={false}
                  scrollToBottomOnThreadSwitch={false}
                  className="assistant-transcript"
                >
                  <ThreadPrimitive.Messages components={{ Message }} />
                  {planningContext &&
                    planningSessionId &&
                    planningContext.pendingProposals
                      .filter((proposal) => proposal.sessionId === planningSessionId)
                      .slice(0, 1)
                      .map((proposal) => (
                        <PatchPlanningProposalCard
                          key={proposal.id}
                          context={planningContext}
                          proposal={proposal}
                          action={proposal.action}
                          conversationId={planningSessionId}
                          onCommit={async (_action, choice) => {
                            if (choice === "apply")
                              await decidePatchProposal(planningContext, proposal.id, "apply");
                            await refreshPlanning();
                          }}
                          onGrant={async (resources) => {
                            await grantPatchPlanningEdits(planningSessionId, resources);
                            await refreshPlanning();
                          }}
                          onRevoke={async (id) => {
                            await revokePatchPlanningEdits(planningSessionId, id);
                            await refreshPlanning();
                          }}
                        />
                      ))}
                </ThreadPrimitive.Viewport>
                <ThreadProgressStatus onSpeechStateChange={onSpeechStateChange} />
                <ComposerPrimitive.Root
                  className="assistant-composer"
                  onSubmitCapture={() => {
                    if (help?.label === "Saved plan" && !runtime.thread.getState().isRunning) {
                      const session = inspectPatchConversationSession();
                      if (session.state === "expired") {
                        runtime.thread.reset([]);
                        setHasMessages(false);
                        speechRef.current.cancel();
                      }
                    }
                    speech.unlock();
                  }}
                >
                  <ComposerPrimitive.Input
                    aria-label="Ask Patch"
                    placeholder={help?.placeholder ?? "Ask Patch…"}
                    rows={1}
                    disabled={historyLoading}
                  />
                  <ComposerActions
                    muted={!speech.enabled}
                    pending={historyLoading}
                    speaking={speech.state?.speaking ?? false}
                    onMute={() => {
                      speech.setEnabled(!speech.enabled);
                      if (speech.enabledRef.current) speech.unlock();
                    }}
                    onStop={() => {
                      if (runtime.thread.getState().isRunning) runtime.thread.cancelRun();
                      speech.cancel();
                      controller?.cancel("stop");
                    }}
                  />
                </ComposerPrimitive.Root>
                {planningContext && planningSessionId && planningContext.grants.length > 0 && (
                  <div className="patch-planning-access">
                    <span>Patch edits enabled for approved items</span>
                    <Button
                      variant="quiet"
                      size="compact"
                      disabled={planningAccessBusy}
                      onClick={async () => {
                        setPlanningAccessBusy(true);
                        setPlanningAccessError(undefined);
                        try {
                          for (const grant of planningContext.grants)
                            await revokePatchPlanningEdits(planningSessionId, grant.id);
                          await refreshPlanning();
                        } catch {
                          setPlanningAccessError("Could not turn off Patch edits. Try again.");
                        } finally {
                          setPlanningAccessBusy(false);
                        }
                      }}
                    >
                      Turn off
                    </Button>
                  </div>
                )}
                {planningAccessError ? <p role="alert">{planningAccessError}</p> : null}
                {(speech.failure ||
                  (speech.enabled && hasMessages && speech.modelState?.phase === "loading")) && (
                  <div className="patch-voice-failure" role="status">
                    <span>
                      {speech.failure?.phase === "unsupported"
                        ? "Voice isn’t supported in this browser."
                        : speech.failure
                          ? "Voice couldn’t start."
                          : "Preparing voice…"}
                    </span>
                    {speech.failure?.retryable && (
                      <Button
                        variant="quiet"
                        size="compact"
                        onClick={async () => {
                          await speech.unlock();
                          try {
                            await speech.load();
                          } catch {
                            return;
                          }
                          if (!speech.enabledRef.current || !bridge) return;
                          const message = runtime.thread
                            .getState()
                            .messages.filter((message) => message.role === "assistant")
                            .at(-1);
                          if (!message) return;
                          const text = message.content
                            .filter((part) => part.type === "text")
                            .map((part) => part.text)
                            .join(" ");
                          const turn = crypto.randomUUID();
                          bridge.begin(turn);
                          bridge.pushTextDelta(turn, text);
                          bridge.finish(turn);
                        }}
                      >
                        Retry voice
                      </Button>
                    )}
                  </div>
                )}
              </ThreadPrimitive.Root>
            </PatchSpeechContext.Provider>
          </section>
        )}
      </div>
    </AssistantRuntimeProvider>
  );
}
