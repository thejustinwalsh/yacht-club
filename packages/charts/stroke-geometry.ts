import type { PathCommand, PathPoint } from "./vector-path.ts";

/** Builds one connected mitered outline in screen pixels, mapped to Slug's normalized GPU coordinates (positive Y points up). */
export function createContinuousStrokeCommands(
  points: readonly Readonly<{ x: number; y: number }>[],
  viewport: Readonly<{ width: number; height: number }>,
  widthPixels = 2,
): readonly PathCommand[] {
  if (points.length === 0 || !(viewport.width > 0 && viewport.height > 0)) return [];
  const screen = points.map((point) => ({
    x: point.x * viewport.width,
    y: point.y * viewport.height,
  }));
  if (screen.length === 1) {
    const point = screen[0]!;
    const radius = widthPixels / 2;
    const circle: readonly Readonly<{ x: number; y: number }>[] = Array.from(
      { length: 12 },
      (_, index) => {
        const angle = (index / 12) * Math.PI * 2;
        return { x: point.x + Math.cos(angle) * radius, y: point.y + Math.sin(angle) * radius };
      },
    );
    const toPathPoint = (point: Readonly<{ x: number; y: number }>): PathPoint => [
      (point.x * 2) / viewport.width - 1,
      1 - (point.y * 2) / viewport.height,
    ];
    const commands: PathCommand[] = [{ type: "M", to: toPathPoint(circle[0]!) }];
    for (const point of circle.slice(1)) commands.push({ type: "L", to: toPathPoint(point) });
    commands.push({ type: "Z" });
    return commands;
  }
  const side = (sign: number) =>
    screen.map((point, index) => {
      const before = screen[Math.max(0, index - 1)]!;
      const after = screen[Math.min(screen.length - 1, index + 1)]!;
      const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;
      let nx = -(after.y - before.y) / length;
      let ny = (after.x - before.x) / length;
      if (index > 0 && index < screen.length - 1) {
        const a = screen[index - 1]!;
        const b = screen[index + 1]!;
        const la = Math.hypot(point.x - a.x, point.y - a.y) || 1;
        const lb = Math.hypot(b.x - point.x, b.y - point.y) || 1;
        const n1 = { x: -(point.y - a.y) / la, y: (point.x - a.x) / la };
        const n2 = { x: -(b.y - point.y) / lb, y: (b.x - point.x) / lb };
        const mx = n1.x + n2.x;
        const my = n1.y + n2.y;
        const ml = Math.hypot(mx, my) || 1;
        nx = mx / ml;
        ny = my / ml;
        const scale = Math.min(
          widthPixels * 2,
          widthPixels / 2 / Math.max(0.25, nx * n2.x + ny * n2.y),
        );
        return { x: point.x + nx * scale * sign, y: point.y + ny * scale * sign };
      }
      return {
        x: point.x + ((nx * widthPixels) / 2) * sign,
        y: point.y + ((ny * widthPixels) / 2) * sign,
      };
    });
  const outline: readonly PathPoint[] = [...side(1), ...side(-1).reverse()].map((point) => [
    (point.x * 2) / viewport.width - 1,
    1 - (point.y * 2) / viewport.height,
  ]);
  const commands: PathCommand[] = [{ type: "M", to: outline[0]! }];
  for (const point of outline.slice(1)) commands.push({ type: "L", to: point });
  commands.push({ type: "Z" });
  return commands;
}
