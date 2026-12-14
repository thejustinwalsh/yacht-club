/** Pure presentation timing. Never interpolates or changes financial values. */
export function marketSeriesMotion(
  time: number,
  start: number,
  until: number,
  reveal: boolean,
  reduced: boolean,
): readonly [number, number, number, number] {
  if (reduced || until <= start || time >= until) return [2, 2, 0, 0.16];
  const progress = Math.max(0, Math.min(1, (time - start) / (until - start)));
  const travel = reveal ? 1 - Math.pow(1 - progress, 2) : progress;
  const front = -1.06 + travel * 2.12;
  return [
    reveal ? front : 2,
    front,
    Math.sin(progress * Math.PI) * 0.9,
    reveal ? 0.12 : 0.22,
  ];
}
