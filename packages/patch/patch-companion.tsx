"use client";

import { useEffect, useRef, useState, type HTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  ACESFilmicToneMapping,
  AnimationMixer,
  DirectionalLight,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  Plane,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  Scene,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
  type AnimationAction,
  type AnimationClip,
  type Object3D,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { type DemandScheduler, type ScheduledSurface } from "../behaviors/demand-scheduler";
import { mergeClassName } from "../ui/shared";

import { EyeDisplay } from "./eye-display";
import {
  choosePatchIdleBeat,
  choosePatchSpeechBeat,
  choosePatchWaitingBeat,
} from "./animation-plan";
import { createContactShadowTexture, tunePatchShell } from "./materials";
import { TailIK } from "./tail-ik";

export type PatchIntent = "idle" | "explain" | "celebrate" | "emerge" | "return";
export type PatchSpeechPhase = "idle" | "waiting" | "speaking" | "pause";

export const PATCH_EMERGE_DURATION_MS = 650;
export const PATCH_RETURN_DURATION_MS = 650;

export type PatchPointTarget = Readonly<{
  x: number;
  y: number;
  /** `normalized` is WebGL screen space (-1 through 1); `pixels` is canvas-local CSS pixels. */
  space?: "normalized" | "pixels";
}>;

export type PatchAnimationDiagnostics = Readonly<{
  intent: PatchIntent;
  playing: boolean;
  pointing: boolean;
  drawCount: number;
  completedIntent?: PatchIntent;
  idleState?: "resting" | "blink" | "expression" | "clip";
  blinkCount?: number;
  headAttention?: boolean;
  clipName?: string;
  speechPhase?: PatchSpeechPhase;
}>;

export type PatchCompanionProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  /** Mounting false disposes the renderer and releases the WebGL context. */
  active?: boolean;
  /** A bounded animation mapped to a clip on the rigged Patch asset. */
  intent?: PatchIntent;
  /** Speech lifecycle from the local speaker; phase changes never follow React frames. */
  speechPhase?: PatchSpeechPhase;
  /** Overrides the system motion preference for deterministic host behavior. */
  reducedMotion?: boolean;
  /** Keeps the loaded companion but suspends all rendering while hidden. */
  visible?: boolean;
  /** The application-wide canvas coordinator. A companion waits until it is ready. */
  scheduler?: DemandScheduler | null;
  /** Optional tail-only pointing target. */
  pointAt?: PatchPointTarget | null;
  onError?: (error: Error) => void;
  onAnimationStateChange?: (diagnostics: PatchAnimationDiagnostics) => void;
};

type CompanionController = {
  play(intent: PatchIntent, reducedMotion: boolean): void;
  setVisible(visible: boolean): void;
  setPointAt(pointAt: PatchPointTarget | null | undefined): void;
  setSpeechPhase(phase: PatchSpeechPhase, reducedMotion: boolean): void;
};

function disposeObjectResources(object: Object3D) {
  const textures = new Set<Texture>();
  object.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.geometry.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      for (const value of Object.values(material as unknown as Record<string, unknown>)) {
        if (value instanceof Texture) textures.add(value);
      }
      material.dispose();
    }
  });
  for (const texture of textures) texture.dispose();
}

const styles = stylex.create({
  root: {
    aspectRatio: "1 / 1",
    display: "block",
    marginInline: "auto",
    maxWidth: "100%",
    minWidth: "8rem",
    overflow: "hidden",
    pointerEvents: "none",
    position: "relative",
    width: "min(11.25rem, 100%)",
  },
  canvas: { display: "block", height: "100%", width: "100%" },
  error: {
    clip: "rect(0 0 0 0)",
    clipPath: "inset(50%)",
    height: 1,
    overflow: "hidden",
    position: "absolute",
    whiteSpace: "nowrap",
    width: 1,
  },
});

function useReducedMotion(override: boolean | undefined) {
  const [systemPreference, setSystemPreference] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setSystemPreference(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return override ?? systemPreference;
}

const clipForIntent: Record<PatchIntent, string> = {
  idle: "idle_ear_flick",
  explain: "explain",
  celebrate: "acknowledge",
  emerge: "rest",
  return: "rest",
};

const expressionForIntent: Record<PatchIntent, "calm" | "focused" | "happy"> = {
  idle: "calm",
  explain: "focused",
  celebrate: "happy",
  emerge: "calm",
  return: "calm",
};

const RETURN_YAW_RADIANS = 0.9;
const RETURN_Y_OFFSET = -0.16;

type ProceduralTransition = {
  intent: "emerge" | "return";
  elapsed: number;
};

function easeOutCubic(progress: number) {
  return 1 - (1 - progress) ** 3;
}

/**
 * A transparent, demand-rendered Patch companion. It retains the original
 * rigged Tripo geometry and plays only finite clips, leaving no idle RAF loop.
 */
export function PatchCompanion({
  active = true,
  className,
  intent = "idle",
  speechPhase = "idle",
  onError,
  onAnimationStateChange,
  pointAt,
  reducedMotion: reducedMotionOverride,
  scheduler = null,
  visible = true,
  ...props
}: PatchCompanionProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<CompanionController | null>(null);
  const onErrorRef = useRef(onError);
  const onAnimationStateChangeRef = useRef(onAnimationStateChange);
  const [error, setError] = useState<Error | null>(null);
  const reducedMotion = useReducedMotion(reducedMotionOverride);
  const intentRef = useRef(intent);
  const speechPhaseRef = useRef(speechPhase);
  const pointAtRef = useRef(pointAt);
  const reducedMotionRef = useRef(reducedMotion);

  onErrorRef.current = onError;
  onAnimationStateChangeRef.current = onAnimationStateChange;
  intentRef.current = intent;
  speechPhaseRef.current = speechPhase;
  pointAtRef.current = pointAt;
  reducedMotionRef.current = reducedMotion;

  useEffect(() => {
    controllerRef.current?.play(intent, reducedMotion);
  }, [intent, reducedMotion]);

  useEffect(() => {
    controllerRef.current?.setSpeechPhase(speechPhase, reducedMotion);
  }, [speechPhase, reducedMotion]);

  useEffect(() => {
    controllerRef.current?.setVisible(visible);
  }, [visible]);

  useEffect(() => {
    controllerRef.current?.setPointAt(pointAt);
  }, [pointAt]);

  useEffect(() => {
    const host = hostRef.current;
    if (!active || !host || !scheduler) return;

    setError(null);
    let disposed = false;
    let ready = false;
    let documentVisible = !document.hidden;
    let viewportVisible = typeof IntersectionObserver === "undefined";
    let propVisible = visible;
    let animationRunning = false;
    let proceduralTransition: ProceduralTransition | null = null;
    let pendingIntent: PatchIntent | null = null;
    let currentIntent = intentRef.current;
    let currentSpeechPhase: PatchSpeechPhase = "idle";
    let appliedSpeechPhase: PatchSpeechPhase = "idle";
    let phaseReducedMotion = false;
    let activeClipName: string | undefined;
    let drawCount = 0;
    let lastFrameTime = performance.now();
    let version = 0;
    let action: AnimationAction | null = null;
    let mixer: AnimationMixer | null = null;
    let asset: Object3D | null = null;
    let eyes: EyeDisplay | null = null;
    let tail: TailIK | null = null;
    let clips: AnimationClip[] = [];
    let idleTimer: number | null = null;
    let speechTimer: number | null = null;
    let waitingTimer: number | null = null;
    let idleBeat: "blink" | "expression" | "clip" | null = null;
    let idleState: "resting" | "blink" | "expression" | "clip" = "resting";
    let blinkCount = 0;
    let headBone: Object3D | null = null;
    let headPose: import("three").Quaternion | null = null;
    let headAttentionTarget = new Vector2();
    let headAttention = new Vector2();

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ alpha: true, antialias: true });
    } catch (cause) {
      const failure = cause instanceof Error ? cause : new Error("Patch needs WebGL to render.");
      setError(failure);
      onErrorRef.current?.(failure);
      return;
    }
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = stylex.props(styles.canvas).className ?? "";
    host.append(renderer.domElement);
    host.dataset.drawCount = "0";
    host.dataset.animation = "settled";
    host.dataset.tailPointing = "false";
    host.dataset.speechPhase = currentSpeechPhase;
    delete host.dataset.animationComplete;

    const scene = new Scene();
    // The rig's forward axis is +X. A frontal portrait keeps Patch's OLED face
    // legible in the 128px floating companion without altering source geometry.
    const camera = new PerspectiveCamera(30, 1, 0.01, 100);
    camera.position.set(2.9, 0.8, 0);
    camera.lookAt(0, 0.5, 0);

    const pmrem = new PMREMGenerator(renderer);
    const roomEnvironment = new RoomEnvironment();
    const environmentTarget = pmrem.fromScene(roomEnvironment, 0.04);
    const environment = environmentTarget.texture;
    pmrem.dispose();
    scene.environment = environment;
    scene.environmentIntensity = 0.8;

    const key = new DirectionalLight(0xffebd9, 2.5);
    key.position.set(2, 3, 4);
    const rim = new DirectionalLight(0xb1a1ff, 1.25);
    rim.position.set(-2, 1, -2);
    const fill = new DirectionalLight(0xe4ecff, 0.55);
    fill.position.set(1, 1, -3);
    scene.add(key, rim, fill);

    const shadowTexture = createContactShadowTexture();
    const floor = shadowTexture
      ? new Mesh(
          new PlaneGeometry(1.35, 1),
          new MeshBasicMaterial({
            depthWrite: false,
            map: shadowTexture,
            transparent: true,
          }),
        )
      : null;
    if (floor) {
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(0.03, -0.002, 0);
      scene.add(floor);
    }

    let surface: ScheduledSurface;
    const invalidate = () => surface.invalidate(++version);
    const isEligible = () => propVisible && viewportVisible && documentVisible;
    const setEligibility = () => {
      surface.setVisible(isEligible());
    };
    const report = (completedIntent?: PatchIntent) => {
      const diagnostics: PatchAnimationDiagnostics = {
        intent: currentIntent,
        playing: animationRunning || proceduralTransition !== null,
        pointing: tail?.isActive ?? false,
        drawCount,
        completedIntent,
        idleState,
        blinkCount,
        headAttention: headAttention.lengthSq() > 0.0001,
        clipName: activeClipName,
        speechPhase: currentSpeechPhase,
      };
      host.dataset.drawCount = String(drawCount);
      host.dataset.animation = diagnostics.playing ? "playing" : "settled";
      host.dataset.tailPointing = String(diagnostics.pointing);
      host.dataset.idleState = diagnostics.idleState ?? "resting";
      host.dataset.blinkCount = String(diagnostics.blinkCount ?? 0);
      host.dataset.headAttention = String(diagnostics.headAttention ?? false);
      host.dataset.speechPhase = currentSpeechPhase;
      if (activeClipName) host.dataset.clipName = activeClipName;
      else delete host.dataset.clipName;
      if (completedIntent) host.dataset.animationComplete = completedIntent;
      onAnimationStateChangeRef.current?.(diagnostics);
    };
    const clearIdleTimer = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      idleTimer = null;
    };
    const clearSpeechTimer = () => {
      if (speechTimer !== null) window.clearTimeout(speechTimer);
      speechTimer = null;
    };
    const clearWaitingTimer = () => {
      if (waitingTimer !== null) window.clearTimeout(waitingTimer);
      waitingTimer = null;
    };
    const scheduleWaitingBeat = () => {
      clearWaitingTimer();
      if (reducedMotionRef.current || currentSpeechPhase !== "waiting" || !isEligible()) return;
      waitingTimer = window.setTimeout(
        () => {
          waitingTimer = null;
          if (reducedMotionRef.current || currentSpeechPhase !== "waiting" || !isEligible()) return;
          if (animationRunning || idleBeat === "blink") {
            scheduleWaitingBeat();
            return;
          }
          const beat = choosePatchWaitingBeat(Math.random());
          idleBeat = beat.kind === "clip" ? "clip" : "blink";
          idleState = idleBeat;
          if (beat.kind === "clip") {
            playClip(beat.clipName, false);
            return;
          }
          eyes?.blink();
          blinkCount += 1;
          invalidate();
        },
        3000 + Math.random() * 3000,
      );
    };
    const scheduleSpeechBeat = () => {
      clearSpeechTimer();
      if (reducedMotionRef.current || currentSpeechPhase !== "speaking" || !isEligible()) return;
      speechTimer = window.setTimeout(
        () => {
          speechTimer = null;
          if (reducedMotionRef.current || currentSpeechPhase !== "speaking" || !isEligible())
            return;
          const beat = animationRunning
            ? { kind: "blink" as const }
            : choosePatchSpeechBeat(Math.random());
          if (beat.kind === "blink") {
            eyes?.blink();
            blinkCount += 1;
            idleState = "blink";
            idleBeat = "blink";
            invalidate();
          } else {
            playClip(beat.clipName, false);
          }
          scheduleSpeechBeat();
        },
        1800 + Math.random() * 1500,
      );
    };
    const scheduleIdleBeat = () => {
      clearIdleTimer();
      if (
        reducedMotionRef.current ||
        !isEligible() ||
        currentIntent !== "idle" ||
        currentSpeechPhase !== "idle"
      )
        return;
      idleTimer = window.setTimeout(
        () => {
          idleTimer = null;
          if (
            !isEligible() ||
            reducedMotionRef.current ||
            currentIntent !== "idle" ||
            currentSpeechPhase !== "idle"
          )
            return;
          const beat = choosePatchIdleBeat(Math.random());
          idleBeat = beat.kind === "clip" ? "clip" : "blink";
          idleState = idleBeat;
          if (beat.kind === "clip") {
            playClip(beat.clipName, false);
            return;
          }
          eyes?.setExpression("calm");
          eyes?.blink();
          blinkCount += 1;
          invalidate();
        },
        3600 + Math.random() * 3600,
      );
    };
    const onPointerMove = (event: PointerEvent) => {
      if (
        reducedMotionRef.current ||
        !isEligible() ||
        currentIntent !== "idle" ||
        pointAtRef.current
      )
        return;
      const bounds = host.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      headAttentionTarget.set(
        Math.max(-1, Math.min(1, ((event.clientX - bounds.left) / bounds.width) * 2 - 1)),
        Math.max(-1, Math.min(1, 1 - ((event.clientY - bounds.top) / bounds.height) * 2)),
      );
      invalidate();
    };
    const applyProceduralPose = (
      transition: ProceduralTransition,
      delta: number,
      reduced: boolean,
    ) => {
      if (!asset) return false;
      const duration =
        transition.intent === "emerge" ? PATCH_EMERGE_DURATION_MS : PATCH_RETURN_DURATION_MS;
      transition.elapsed += reduced ? duration : delta * 1000;
      const rawProgress = Math.min(transition.elapsed / duration, 1);
      const progress = easeOutCubic(rawProgress);
      const fromDrawer = transition.intent === "emerge";
      const fromYaw = fromDrawer ? RETURN_YAW_RADIANS : 0;
      const toYaw = fromDrawer ? 0 : RETURN_YAW_RADIANS;
      const fromY = fromDrawer ? RETURN_Y_OFFSET : 0;
      const toY = fromDrawer ? 0 : RETURN_Y_OFFSET;
      asset.rotation.y = fromYaw + (toYaw - fromYaw) * progress;
      asset.position.y = fromY + (toY - fromY) * progress;
      if (rawProgress >= 1) {
        const completedIntent = transition.intent;
        proceduralTransition = null;
        report(completedIntent);
        return false;
      }
      return true;
    };

    surface = scheduler.register({
      draw: (_latestVersion, frameTime) => {
        if (disposed || !ready) return;
        const delta = Math.min(Math.max((frameTime - lastFrameTime) / 1000, 0), 0.05);
        lastFrameTime = frameTime;
        tail?.restore();
        if (headBone && headPose) headBone.quaternion.copy(headPose);
        if (animationRunning) mixer?.update(delta);
        if (headBone && headPose) {
          headPose.copy(headBone.quaternion);
          if (!reducedMotionRef.current && currentIntent === "idle" && !pointAtRef.current) {
            const alpha = 1 - Math.exp(-5 * delta);
            headAttention.lerp(headAttentionTarget, alpha);
            const yaw = headAttention.x * 0.22;
            // The rig faces +X with Y up, so pitch is local Z; X would roll
            // around the face-forward axis and makes attention look broken.
            const pitch = -headAttention.y * 0.12;
            headBone.rotation.y += yaw;
            headBone.rotation.z += pitch;
          } else {
            headAttention.set(0, 0);
            headAttentionTarget.set(0, 0);
          }
        }
        const proceduralAnimating = proceduralTransition
          ? applyProceduralPose(proceduralTransition, delta, reducedMotionRef.current)
          : false;
        if (proceduralTransition === null && appliedSpeechPhase !== currentSpeechPhase) {
          setSpeechPhase(currentSpeechPhase, reducedMotionRef.current);
        }
        tail?.capture();
        const tailAnimating = tail?.update(delta, reducedMotionRef.current) ?? false;
        const eyeAnimating = eyes?.update(delta, reducedMotionRef.current) ?? false;
        renderer.render(scene, camera);
        drawCount += 1;
        report();
        if (
          animationRunning ||
          proceduralAnimating ||
          eyeAnimating ||
          tailAnimating ||
          headAttention.lengthSq() > 0.0001
        )
          invalidate();
        if (idleBeat === "blink" && !eyeAnimating) {
          idleState = "resting";
          idleBeat = null;
          report();
          if (currentSpeechPhase === "waiting") scheduleWaitingBeat();
          else scheduleIdleBeat();
        }
      },
    });

    const resize = () => {
      const { height, width } = host.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      const dprCap = reducedMotionRef.current ? 1 : 1.5;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      setPointAt(pointAtRef.current);
      invalidate();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);

    const onVisibilityChange = () => {
      documentVisible = !document.hidden;
      if (documentVisible) {
        lastFrameTime = performance.now();
      } else {
        clearIdleTimer();
        clearSpeechTimer();
        clearWaitingTimer();
        headAttentionTarget.set(0, 0);
      }
      setEligibility();
      if (documentVisible) {
        setSpeechPhase(currentSpeechPhase, reducedMotionRef.current);
        if (currentSpeechPhase === "speaking") scheduleSpeechBeat();
        else if (currentSpeechPhase === "waiting" && !animationRunning && idleBeat !== "blink")
          scheduleWaitingBeat();
        else scheduleIdleBeat();
      }
      resumePending();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const intersectionObserver =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => {
            viewportVisible = entry?.isIntersecting ?? false;
            setEligibility();
            if (viewportVisible) {
              setSpeechPhase(currentSpeechPhase, reducedMotionRef.current);
              if (currentSpeechPhase === "speaking") scheduleSpeechBeat();
              else if (
                currentSpeechPhase === "waiting" &&
                !animationRunning &&
                idleBeat !== "blink"
              )
                scheduleWaitingBeat();
              else scheduleIdleBeat();
            } else {
              clearIdleTimer();
              clearSpeechTimer();
              clearWaitingTimer();
            }
            resumePending();
          });
    intersectionObserver?.observe(host);

    const setPointAt = (nextTarget: PatchPointTarget | null | undefined) => {
      if (!tail) return;
      if (!nextTarget) {
        tail.release();
        report();
        invalidate();
        return;
      }
      const bounds = host.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      const x =
        nextTarget.space === "pixels" ? (nextTarget.x / bounds.width) * 2 - 1 : nextTarget.x;
      const y =
        nextTarget.space === "pixels" ? 1 - (nextTarget.y / bounds.height) * 2 : nextTarget.y;
      const raycaster = new Raycaster();
      raycaster.setFromCamera(new Vector2(x, y), camera);
      camera.updateMatrixWorld();
      const plane = new Plane().setFromNormalAndCoplanarPoint(
        camera.getWorldDirection(new Vector3()),
        tail.getRootPosition(),
      );
      const target = raycaster.ray.intersectPlane(plane, new Vector3());
      if (!target) return;
      tail.setTarget(target);
      report();
      invalidate();
    };

    const playClip = (clipName: string, reduced: boolean) => {
      if (!ready || !mixer || !asset || disposed) return;
      if (!isEligible()) {
        return;
      }
      const clip = clips.find(({ name }) => name === clipName);
      if (!clip) return;
      const previousAction = action;
      previousAction?.fadeOut(0.14);
      proceduralTransition = null;
      asset.rotation.y = 0;
      asset.position.y = 0;
      action = mixer.clipAction(clip);
      if (action === previousAction) action.stop();
      action.reset();
      action.setEffectiveWeight(1).fadeIn(0.14);
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.setEffectiveTimeScale(0.7);
      action.play();
      activeClipName = clipName;
      animationRunning = !reduced;
      if (reduced) {
        mixer.update(clip.duration * 0.5);
        action.paused = true;
      }
      report();
      invalidate();
    };

    const play = (nextIntent: PatchIntent, reduced: boolean) => {
      if (!ready || !mixer || !asset || disposed) return;
      if (!isEligible()) {
        pendingIntent = nextIntent;
        return;
      }
      pendingIntent = null;
      currentIntent = nextIntent;
      clearIdleTimer();
      clearSpeechTimer();
      idleBeat = null;
      idleState = "resting";
      headAttentionTarget.set(0, 0);
      eyes?.setExpression(expressionForIntent[nextIntent]);
      eyes?.blink();
      if (nextIntent === "emerge" || nextIntent === "return") {
        action?.fadeOut(0.16);
        animationRunning = action !== null && !reduced;
        activeClipName = undefined;
        proceduralTransition = { intent: nextIntent, elapsed: 0 };
        if (nextIntent === "emerge") {
          asset.rotation.y = RETURN_YAW_RADIANS;
          asset.position.y = RETURN_Y_OFFSET;
        } else {
          asset.rotation.y = 0;
          asset.position.y = 0;
        }
        if (reduced) applyProceduralPose(proceduralTransition, 0, true);
        report();
        invalidate();
        return;
      }
      playClip(clipForIntent[nextIntent], reduced);
      if (appliedSpeechPhase !== currentSpeechPhase)
        setSpeechPhase(currentSpeechPhase, reducedMotionRef.current);
      if (currentSpeechPhase === "speaking") scheduleSpeechBeat();
      else if (nextIntent === "idle" && currentSpeechPhase === "idle") scheduleIdleBeat();
    };

    const setSpeechPhase = (phase: PatchSpeechPhase, reduced: boolean) => {
      const changed = phase !== currentSpeechPhase;
      const needsApply = changed || appliedSpeechPhase !== phase || phaseReducedMotion !== reduced;
      if (!needsApply) return;
      if (changed) {
        currentSpeechPhase = phase;
        clearSpeechTimer();
        clearIdleTimer();
        clearWaitingTimer();
        idleBeat = null;
        idleState = "resting";
      }
      phaseReducedMotion = reduced;
      if (!ready || !isEligible()) return;
      if (proceduralTransition !== null) return;
      appliedSpeechPhase = phase;
      if (phase === "pause" || phase === "idle") {
        mixer?.stopAllAction();
        action = null;
        animationRunning = false;
        activeClipName = undefined;
        proceduralTransition = null;
        if (asset && currentIntent !== "return") {
          asset.rotation.y = 0;
          asset.position.y = 0;
        }
        eyes?.setExpression("calm");
        eyes?.open();
        if (phase === "idle") scheduleIdleBeat();
        report();
        invalidate();
        return;
      }
      if (phase === "waiting") {
        eyes?.setExpression("focused");
        playClip("thinking", reduced);
        return;
      }
      eyes?.setExpression("focused");
      eyes?.blink();
      blinkCount += 1;
      playClip("explain", reduced);
      scheduleSpeechBeat();
    };

    function resumePending() {
      if (!pendingIntent || !ready || !isEligible()) return;
      const nextIntent = pendingIntent;
      pendingIntent = null;
      play(nextIntent, reducedMotionRef.current);
    }

    const onFinished = (event: { action: AnimationAction }) => {
      if (event.action !== action) return;
      animationRunning = false;
      activeClipName = undefined;
      if (idleBeat === "clip") idleBeat = null;
      report();
      invalidate();
      if (currentSpeechPhase === "speaking") scheduleSpeechBeat();
      else if (currentSpeechPhase === "waiting") scheduleWaitingBeat();
      else if (currentIntent === "idle" && currentSpeechPhase === "idle") scheduleIdleBeat();
    };

    const controller: CompanionController = {
      play,
      setVisible(nextVisible) {
        propVisible = nextVisible;
        if (!nextVisible) {
          clearIdleTimer();
          clearSpeechTimer();
          clearWaitingTimer();
        }
        setEligibility();
        if (nextVisible) {
          setSpeechPhase(currentSpeechPhase, reducedMotionRef.current);
          if (currentSpeechPhase === "speaking") scheduleSpeechBeat();
          else if (currentSpeechPhase === "waiting" && !animationRunning && idleBeat !== "blink")
            scheduleWaitingBeat();
          else scheduleIdleBeat();
        }
        resumePending();
      },
      setPointAt,
      setSpeechPhase,
    };
    controllerRef.current = controller;
    controller.setVisible(visible);

    void (async () => {
      try {
        const gltf = await new GLTFLoader().loadAsync("/patch/patch.glb");
        if (disposed) {
          disposeObjectResources(gltf.scene);
          return;
        }
        asset = gltf.scene;
        headBone = asset.getObjectByName("head") ?? asset.getObjectByName("Head") ?? null;
        headPose = headBone?.quaternion.clone() ?? null;
        clips = gltf.animations;
        asset.traverse((node) => {
          if ("isMesh" in node && node.isMesh) {
            node.castShadow = false;
            node.receiveShadow = false;
          }
        });
        scene.add(asset);
        tunePatchShell(asset);
        try {
          const createdEyes = await EyeDisplay.create(asset);
          if (disposed) {
            createdEyes.dispose();
            return;
          }
          eyes = createdEyes;
        } catch {
          // The body animation remains useful when a GPU/browser rejects shader augmentation.
        }
        if (disposed) return;
        mixer = new AnimationMixer(asset);
        mixer.addEventListener("finished", onFinished);
        try {
          tail = new TailIK(asset);
          setPointAt(pointAtRef.current);
        } catch {
          // Companion animation remains available if an asset revision lacks its tail chain.
        }
        ready = true;
        resize();
        play(intentRef.current, reducedMotionRef.current);
        setSpeechPhase(speechPhaseRef.current, reducedMotionRef.current);
      } catch (cause) {
        if (disposed) return;
        const failure = cause instanceof Error ? cause : new Error("Patch could not load.");
        setError(failure);
        onErrorRef.current?.(failure);
      }
    })();

    return () => {
      disposed = true;
      clearIdleTimer();
      clearWaitingTimer();
      if (controllerRef.current === controller) controllerRef.current = null;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointermove", onPointerMove);
      intersectionObserver?.disconnect();
      resizeObserver.disconnect();
      mixer?.removeEventListener("finished", onFinished);
      mixer?.stopAllAction();
      eyes?.dispose();
      surface.dispose();
      disposeObjectResources(scene);
      disposeObjectResources(roomEnvironment);
      environmentTarget.dispose();
      asset = null;
      headBone = null;
      headPose = null;
      tail = null;
      delete host.dataset.drawCount;
      delete host.dataset.animation;
      delete host.dataset.tailPointing;
      delete host.dataset.animationComplete;
      delete host.dataset.idleState;
      delete host.dataset.blinkCount;
      delete host.dataset.headAttention;
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [active, scheduler]);

  if (!active) return null;

  const styleProps = stylex.props(styles.root);
  return (
    <div
      {...props}
      {...styleProps}
      ref={hostRef}
      aria-hidden={!visible}
      aria-label="Patch, the Yacht Club companion"
      role="img"
      className={mergeClassName(styleProps.className, className)}
    >
      {error ? (
        <span {...stylex.props(styles.error)} role="status">
          Patch is unavailable.
        </span>
      ) : null}
    </div>
  );
}
