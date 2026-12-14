"use client";
import { useEffect, useRef, useState } from "react";
import tgpu from "typegpu";
import { createSlugVectorRenderer, type SlugVectorPath } from "./slug-vector-renderer";
import type { DemandScheduler, ScheduledSurface } from "../behaviors/demand-scheduler";
/** Shared demand/visibility/device lifecycle for analytic vector surfaces. */
export function useSlugSurface(
  paint: (pixelHeight: number, pixelWidth: number, time?: number) => readonly SlugVectorPath[],
  scheduler: DemandScheduler | null,
  options: Readonly<{
    isAnimating?: () => boolean;
    onReady?: () => void;
    motion?: (time: number) => readonly [number, number, number, number];
    selection?: () => readonly [number, number, number, number];
  }> = {},
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const latest = useRef(paint);
  latest.current = paint;
  const latestOptions = useRef(options);
  latestOptions.current = options;
  const schedulerSurface = useRef<ScheduledSurface | null>(null);
  const revision = useRef(0);
  const invalidate = () => schedulerSurface.current?.invalidate(++revision.current);
  const [webGpuReady, setWebGpuReady] = useState(false);
  const [webGpuUnavailable, setWebGpuUnavailable] = useState(false);
  useEffect(() => {
    schedulerSurface.current?.invalidate(++revision.current);
  }, [paint]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setWebGpuReady(false);
    setWebGpuUnavailable(false);
    delete canvas.dataset.rendererError;
    if (!scheduler) {
      // The coordinator is created by an outer effect. Keep the SVG fallback
      // visible until that context is available; this is initialization, not a
      // GPU capability failure.
      return;
    }
    if (!("gpu" in navigator)) {
      setWebGpuUnavailable(true);
      return;
    }

    let active = true;
    let root: any = null;
    let renderer: ReturnType<typeof createSlugVectorRenderer> | null = null;
    let readyNotified = false;
    let height = 1;
    let isIntersecting = true;
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(bounds.width * ratio));
      height = Math.max(1, Math.round(bounds.height * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      schedulerSurface.current?.invalidate(++revision.current);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const intersection =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => {
            isIntersecting = entry?.isIntersecting ?? false;
            schedulerSurface.current?.setVisible(isIntersecting);
          });
    intersection?.observe(canvas);

    void (async () => {
      try {
        root = await tgpu.init();
        if (!active) {
          root.destroy();
          return;
        }
        const context = root.configureContext({
          canvas,
          alphaMode: "premultiplied",
        });
        renderer = createSlugVectorRenderer(root);

        schedulerSurface.current = scheduler.register({
          draw: () => {
            if (!active || !root) return;
            try {
              const startedAt = performance.now();
              const paths = latest.current(height, canvas.width, performance.now());
              const motion = latestOptions.current.motion?.(performance.now());
              renderer!.draw(
                context.getCurrentTexture().createView(),
                paths,
                canvas.width,
                canvas.height,
                motion,
                latestOptions.current.selection?.(),
              );
              if (motion) {
                canvas.dataset.revealPosition = motion[0].toFixed(3);
                canvas.dataset.lightStrength = motion[2].toFixed(3);
              }
              canvas.dataset.drawCpuMs = (performance.now() - startedAt).toFixed(2);
              canvas.dataset.pathCount = String(paths.length);
              canvas.dataset.renderer = "typegpu-slug";
              canvas.dataset.drawCount = String(Number(canvas.dataset.drawCount ?? "0") + 1);
              if (!readyNotified) {
                readyNotified = true;
                setWebGpuReady(true);
                setWebGpuUnavailable(false);
                latestOptions.current.onReady?.();
              }
              if (latestOptions.current.isAnimating?.())
                schedulerSurface.current?.invalidate(++revision.current);
            } catch {
              // Keep the diagnostic bounded to a stable category; renderer and
              // financial payloads never enter DOM diagnostics or logs.
              canvas.dataset.rendererError = "draw-failed";
              schedulerSurface.current?.dispose();
              setWebGpuReady(false);
              setWebGpuUnavailable(true);
            }
          },
        });
        schedulerSurface.current.setVisible(isIntersecting);
        resize();
        // Device loss returns to the SVG data view. No hidden GPU retries occur.
        void root.device.lost.then(() => {
          if (!active) return;
          canvas.dataset.rendererError = "device-lost";
          schedulerSurface.current?.dispose();
          setWebGpuReady(false);
          setWebGpuUnavailable(true);
        });
      } catch {
        if (active) {
          canvas.dataset.rendererError = "init-failed";
          setWebGpuUnavailable(true);
        }
      }
    })();

    return () => {
      active = false;
      observer.disconnect();
      intersection?.disconnect();
      schedulerSurface.current?.dispose();
      schedulerSurface.current = null;
      renderer?.destroy();
      root?.destroy();
    };
  }, [scheduler]);

  return { canvasRef, webGpuReady, webGpuUnavailable, invalidate };
}
