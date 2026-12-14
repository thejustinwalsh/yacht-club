export type PatchIdleClip =
  | "idle_ear_flick"
  | "look_left"
  | "look_right"
  | "settle"
  | "playful_tilt";

export type PatchSpeechClip = "attend" | "acknowledge" | "explain";
export type PatchAnimationBeat =
  | Readonly<{ kind: "blink" }>
  | Readonly<{ kind: "clip"; clipName: PatchIdleClip | PatchSpeechClip }>;

function bucket(sample: number) {
  return Math.max(0, Math.min(0.999999, sample));
}

/** Calm idle beats favor blinks; the longer character clips stay occasional. */
export function choosePatchIdleBeat(sample: number): PatchAnimationBeat {
  const value = bucket(sample);
  if (value < 0.48) return { kind: "blink" };
  if (value < 0.62) return { kind: "clip", clipName: "idle_ear_flick" };
  if (value < 0.74) return { kind: "clip", clipName: "look_left" };
  if (value < 0.86) return { kind: "clip", clipName: "look_right" };
  if (value < 0.95) return { kind: "clip", clipName: "settle" };
  return { kind: "clip", clipName: "playful_tilt" };
}

/** Speech adds frequent blinks and sparse, finite listening/explanation accents. */
export function choosePatchSpeechBeat(sample: number): PatchAnimationBeat {
  const value = bucket(sample);
  if (value < 0.64) return { kind: "blink" };
  if (value < 0.8) return { kind: "clip", clipName: "attend" };
  if (value < 0.94) return { kind: "clip", clipName: "acknowledge" };
  return { kind: "clip", clipName: "explain" };
}

/** Waiting stays attentive: mostly blinks with sparse, restrained listening motions. */
export function choosePatchWaitingBeat(sample: number): PatchAnimationBeat {
  const value = bucket(sample);
  if (value < 0.58) return { kind: "blink" };
  if (value < 0.75) return { kind: "clip", clipName: "attend" };
  if (value < 0.85) return { kind: "clip", clipName: "look_left" };
  if (value < 0.95) return { kind: "clip", clipName: "look_right" };
  return { kind: "clip", clipName: "idle_ear_flick" };
}
