import tgpu, { d, std, type TgpuRoot } from "typegpu";
import { calcCoverage } from "./vendor/glyph-slug/coverage";
import {
  slugHorizontalCurveContribution,
  slugVerticalCurveContribution,
  slugPixelsPerEm,
} from "./vendor/glyph-slug/band";
import type { QuadraticCurve, CurveBounds } from "./vector-path";
const Curve = d.struct({ p0: d.vec2f, p1: d.vec2f, p2: d.vec2f });
const Paint = d.struct({
  bounds: d.vec4f,
  startColor: d.vec4f,
  endColor: d.vec4f,
  gradient: d.vec4f,
  count: d.u32,
  motionWeight: d.f32,
});
const layout = tgpu.bindGroupLayout({
  paint: { uniform: Paint },
  curves: { storage: d.arrayOf(Curve), access: "readonly" },
});
const frameLayout = tgpu.bindGroupLayout({
  frame: { uniform: d.vec4f },
  selection: { uniform: d.vec4f },
});
const vertex = tgpu.vertexFn({
  in: { index: d.builtin.vertexIndex },
  out: { position: d.builtin.position, coordinate: d.vec2f },
})((input) => {
  "use gpu";
  let corner = d.vec2f(0, 0);
  if (input.index === 1 || input.index === 4) corner = d.vec2f(1, 0);
  if (input.index === 2 || input.index === 3) corner = d.vec2f(0, 1);
  if (input.index === 5) corner = d.vec2f(1, 1);
  const bounds = layout.$.paint.bounds;
  const coordinate = std.mix(bounds.xy, bounds.zw, corner);
  return { position: d.vec4f(coordinate, 0, 1), coordinate };
});
const fragment = tgpu.fragmentFn({ in: { coordinate: d.vec2f }, out: d.vec4f })((input) => {
  "use gpu";
  const scale = slugPixelsPerEm(input.coordinate);
  let xCoverage = d.f32(0);
  let yCoverage = d.f32(0);
  let xWeight = d.f32(0);
  let yWeight = d.f32(0);
  for (let index = d.u32(0); index < layout.$.paint.count; index++) {
    const curve = layout.$.curves[index];
    const x = slugHorizontalCurveContribution(
      curve.p0,
      curve.p1,
      curve.p2,
      input.coordinate,
      scale.x,
      1,
    );
    const y = slugVerticalCurveContribution(
      curve.p0,
      curve.p1,
      curve.p2,
      input.coordinate,
      scale.y,
      1,
    );
    xCoverage += x.x;
    yCoverage += y.x;
    xWeight = std.max(xWeight, x.y);
    yWeight = std.max(yWeight, y.y);
  }
  const coverage = calcCoverage(xCoverage, xWeight, yCoverage, yWeight, false, false, 0, scale.z);
  const gradient = layout.$.paint.gradient;
  const direction = gradient.zw.sub(gradient.xy);
  const progress = std.saturate(
    std.dot(input.coordinate.sub(gradient.xy), direction) /
      std.max(std.dot(direction, direction), 0.000001),
  );
  const color = std.mix(layout.$.paint.startColor, layout.$.paint.endColor, progress);
  let rgb = color.rgb;
  let alpha = color.a * coverage;
  if (layout.$.paint.motionWeight > 0) {
    const motion = frameLayout.$.frame;
    const light =
      (1 - std.smoothstep(0, motion.w, std.abs(input.coordinate.x - motion.y))) * motion.z;
    // selection.w selects ink-like emphasis on light surfaces instead of white bloom.
    const lightTheme = frameLayout.$.selection.w > 0.5;
    const illumination = lightTheme ? rgb.mul(0.65) : d.vec3f(1, 0.96, 1);
    rgb = std.mix(rgb, illumination, light * (lightTheme ? 0.4 : 1));
    alpha *= 1 - std.smoothstep(motion.x - 0.025, motion.x + 0.025, input.coordinate.x);
    const selection = frameLayout.$.selection;
    if (selection.z > 0) {
      const selectionStrength = std.saturate(selection.z);
      const distance = input.coordinate.x - selection.x;
      const rim = 1 - std.smoothstep(0, selection.y, std.abs(distance));
      const dim = std.smoothstep(0, 0.006, distance);
      alpha *= std.mix(1, std.mix(1, 0.22, dim), selectionStrength);
      rgb = std.mix(rgb, illumination, rim * (lightTheme ? 0.45 : 0.85) * selectionStrength);
      if (layout.$.paint.motionWeight > 1) alpha *= rim * selectionStrength;
    } else if (layout.$.paint.motionWeight > 1) alpha = 0;
  }
  return d.vec4f(rgb, alpha);
});
export interface SlugVectorPath {
  readonly id: string;
  readonly curves: readonly QuadraticCurve[];
  readonly bounds: CurveBounds;
  readonly startColor: readonly [number, number, number, number];
  readonly endColor: readonly [number, number, number, number];
  readonly gradient: readonly [number, number, number, number];
  readonly motionWeight?: number;
}
/** Ordered analytic paths. Host owns scheduling, context and device lifecycle. */
export function createSlugVectorRenderer(root: TgpuRoot) {
  const pipeline = root.createRenderPipeline({
    vertex,
    fragment,
    targets: {
      blend: {
        color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
        alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
      },
    },
  });
  const frame = root.createBuffer(d.vec4f, d.vec4f(2, 2, 0, 0.16)).$usage("uniform");
  const selection = root.createBuffer(d.vec4f, d.vec4f(0, 0.14, 0, 0)).$usage("uniform");
  const frameBinding = root.createBindGroup(frameLayout, { frame, selection });
  const cache = new Map<
    string,
    {
      key: string;
      curves: ReturnType<typeof makeCurves>;
      paint: ReturnType<typeof makePaint>;
      binding: ReturnType<typeof makeBinding>;
      paintKey: string;
      sourceCurves: readonly QuadraticCurve[];
    }
  >();
  function makeCurves(curves: readonly QuadraticCurve[]) {
    return root
      .createBuffer(
        d.arrayOf(Curve, curves.length),
        curves.map((c) => ({
          p0: d.vec2f(...c.p0),
          p1: d.vec2f(...c.p1),
          p2: d.vec2f(...c.p2),
        })),
      )
      .$usage("storage");
  }
  function makePaint() {
    return root.createBuffer(Paint).$usage("uniform");
  }
  function makeBinding(curves: ReturnType<typeof makeCurves>, paint: ReturnType<typeof makePaint>) {
    return root.createBindGroup(layout, { curves, paint });
  }
  return {
    draw(
      view: GPUTextureView,
      paths: readonly SlugVectorPath[],
      width: number,
      height: number,
      motion: readonly [number, number, number, number] = [2, 2, 0, 0.16],
      selected: readonly [number, number, number, number] = [0, 0.14, 0, 0],
    ) {
      if (!motion.every(Number.isFinite) || motion[3] <= 0)
        throw new Error("Invalid vector motion frame.");
      if (!selected.every(Number.isFinite) || selected[1] <= 0)
        throw new Error("Invalid vector selection frame.");
      frame.write(d.vec4f(...motion));
      selection.write(d.vec4f(...selected));
      const ids = new Set(paths.map((path) => path.id));
      if (ids.size !== paths.length) throw new Error("Vector path IDs must be unique.");
      if (!(width > 0 && height > 0)) throw new Error("Vector viewport must be positive.");
      for (const path of paths) {
        if (path.curves.length > 512)
          throw new Error("Slug vector path exceeds the bounded direct traversal limit.");
        const values = [
          ...path.bounds.min,
          ...path.bounds.max,
          ...path.startColor,
          ...path.endColor,
          ...path.gradient,
          path.motionWeight ?? 0,
          ...path.curves.flatMap((curve) => [...curve.p0, ...curve.p1, ...curve.p2]),
        ];
        if (!values.every(Number.isFinite)) throw new Error("Vector values must be finite.");
      }
      for (const [id, resource] of cache)
        if (!ids.has(id)) {
          resource.curves.destroy();
          resource.paint.destroy();
          cache.delete(id);
        }
      const encoder = root.device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view, loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }],
      });
      for (const path of paths) {
        if (!path.curves.length) continue;
        let resource = cache.get(path.id);
        const key =
          resource?.sourceCurves === path.curves ? resource.key : JSON.stringify(path.curves);
        if (!resource || resource.key !== key) {
          resource?.curves.destroy();
          resource?.paint.destroy();
          const curves = makeCurves(path.curves),
            paint = makePaint();
          resource = {
            key,
            curves,
            paint,
            binding: makeBinding(curves, paint),
            paintKey: "",
            sourceCurves: path.curves,
          };
          cache.set(path.id, resource);
        }
        resource.sourceCurves = path.curves;
        const paintKey = JSON.stringify([
          path.bounds,
          path.startColor,
          path.endColor,
          path.gradient,
          path.motionWeight ?? 0,
          width,
          height,
        ]);
        if (resource.paintKey !== paintKey) {
          resource.paintKey = paintKey;
          resource.paint.write({
            bounds: d.vec4f(
              path.bounds.min[0] - 2 / width,
              path.bounds.min[1] - 2 / height,
              path.bounds.max[0] + 2 / width,
              path.bounds.max[1] + 2 / height,
            ),
            startColor: d.vec4f(...path.startColor),
            endColor: d.vec4f(...path.endColor),
            gradient: d.vec4f(...path.gradient),
            count: path.curves.length,
            motionWeight: path.motionWeight ?? 0,
          });
        }
        pipeline.with(frameBinding).with(resource.binding).with(pass).draw(6);
      }
      pass.end();
      root.device.queue.submit([encoder.finish()]);
    },
    destroy() {
      for (const resource of cache.values()) {
        resource.curves.destroy();
        resource.paint.destroy();
      }
      cache.clear();
      frame.destroy();
      selection.destroy();
    },
  };
}
