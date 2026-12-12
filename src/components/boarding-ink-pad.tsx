"use client";

import { useEffect, useMemo, useRef } from "react";
import type { InkInputMode, InkPoint, InkStroke, InkTool, StrokeTool } from "@/types/boarding";

interface BoardingInkPadProps {
  cellKey: string;
  strokes: InkStroke[];
  activeTool: InkTool;
  inputMode: InkInputMode;
  onAddStroke: (cellKey: string, stroke: InkStroke) => void;
  onEraseStroke: (cellKey: string, strokeId: string) => void;
  onDrawingChange: (isDrawing: boolean) => void;
}

const SVG_SCALE = 1000;
const MIN_POINT_DIST = 0.004;
const ERASER_HIT_THRESHOLD = 0.045;

const TOOL_STYLES: Record<
  StrokeTool,
  { stroke: string; strokeWidth: number; opacity: number }
> = {
  pen_blue: { stroke: "#1d4ed8", strokeWidth: 7.5, opacity: 0.95 },
  pen_black: { stroke: "#0f172a", strokeWidth: 7.5, opacity: 0.95 },
  pen_red: { stroke: "#dc2626", strokeWidth: 8, opacity: 0.95 },
  highlighter_green: { stroke: "#22c55e", strokeWidth: 34, opacity: 0.34 },
};

function pointsToSvgPath(points: InkPoint[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const x = points[0][0] * SVG_SCALE;
    const y = points[0][1] * SVG_SCALE;
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.5).toFixed(1)} ${(y + 0.5).toFixed(1)}`;
  }

  let d = `M ${(points[0][0] * SVG_SCALE).toFixed(1)} ${(points[0][1] * SVG_SCALE).toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const x0 = points[i][0] * SVG_SCALE;
    const y0 = points[i][1] * SVG_SCALE;
    const x1 = points[i + 1][0] * SVG_SCALE;
    const y1 = points[i + 1][1] * SVG_SCALE;
    const mx = ((x0 + x1) / 2).toFixed(1);
    const my = ((y0 + y1) / 2).toFixed(1);
    d += ` Q ${x0.toFixed(1)} ${y0.toFixed(1)} ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  d += ` L ${(last[0] * SVG_SCALE).toFixed(1)} ${(last[1] * SVG_SCALE).toFixed(1)}`;
  return d;
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function hitTestStroke(stroke: InkStroke, nx: number, ny: number): boolean {
  const pts = stroke.points;
  if (pts.length === 0) return false;
  if (pts.length === 1) {
    return Math.hypot(nx - pts[0][0], ny - pts[0][1]) <= ERASER_HIT_THRESHOLD;
  }
  for (let i = 0; i < pts.length - 1; i += 1) {
    const d = pointToSegmentDist(
      nx,
      ny,
      pts[i][0],
      pts[i][1],
      pts[i + 1][0],
      pts[i + 1][1]
    );
    if (d <= ERASER_HIT_THRESHOLD) return true;
  }
  return false;
}

export function BoardingInkPad({
  cellKey,
  strokes,
  activeTool,
  inputMode,
  onAddStroke,
  onEraseStroke,
  onDrawingChange,
}: BoardingInkPadProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const previewPathRef = useRef<SVGPathElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const draftPointsRef = useRef<InkPoint[]>([]);
  const draftToolRef = useRef<StrokeTool>("pen_blue");
  const isErasingRef = useRef(false);
  const erasedIdsRef = useRef<Set<string>>(new Set());

  const renderedPaths = useMemo(
    () =>
      strokes.map((stroke) => ({
        id: stroke.id,
        d: pointsToSvgPath(stroke.points),
        style: TOOL_STYLES[stroke.tool] ?? TOOL_STYLES.pen_blue,
      })),
    [strokes]
  );

  // Palm rejection: prevent iOS Safari / Android browsers from scrolling ONLY when touchType === "stylus"
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || activeTool === "scroll" || inputMode !== "stylus_only") return;

    const handleTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0] as (Touch & { touchType?: string }) | undefined;
      if (touch?.touchType === "stylus") {
        event.preventDefault();
      }
    };

    svg.addEventListener("touchstart", handleTouchStart, { passive: false });
    return () => {
      svg.removeEventListener("touchstart", handleTouchStart);
    };
  }, [activeTool, inputMode]);

  const clearPreviewPath = () => {
    const pathEl = previewPathRef.current;
    if (pathEl) {
      pathEl.setAttribute("d", "");
    }
  };

  const updatePreviewPath = (tool: StrokeTool, points: InkPoint[]) => {
    const pathEl = previewPathRef.current;
    if (!pathEl) return;
    const style = TOOL_STYLES[tool];
    pathEl.setAttribute("stroke", style.stroke);
    pathEl.setAttribute("stroke-width", String(style.strokeWidth));
    pathEl.setAttribute("stroke-opacity", String(style.opacity));
    pathEl.setAttribute("d", pointsToSvgPath(points));
  };

  const toNormalizedPoint = (clientX: number, clientY: number, pressure: number): InkPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    const p = Number.isFinite(pressure) && pressure > 0 ? Math.min(1, pressure) : 0.5;
    return [
      Math.round(nx * 10000) / 10000,
      Math.round(ny * 10000) / 10000,
      Math.round(p * 1000) / 1000,
    ];
  };

  const eraseAt = (clientX: number, clientY: number) => {
    const pt = toNormalizedPoint(clientX, clientY, 0.5);
    if (!pt) return;
    for (const stroke of strokes) {
      if (erasedIdsRef.current.has(stroke.id)) continue;
      if (hitTestStroke(stroke, pt[0], pt[1])) {
        erasedIdsRef.current.add(stroke.id);
        onEraseStroke(cellKey, stroke.id);
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activeTool === "scroll") return;
    if (inputMode === "stylus_only" && e.pointerType === "touch") return;
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const pt = toNormalizedPoint(e.clientX, e.clientY, e.pressure);
    if (!pt) return;

    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unavailable
    }

    activePointerIdRef.current = e.pointerId;
    onDrawingChange(true);

    if (activeTool === "eraser") {
      isErasingRef.current = true;
      erasedIdsRef.current = new Set();
      eraseAt(e.clientX, e.clientY);
      return;
    }

    isErasingRef.current = false;
    draftToolRef.current = activeTool;
    draftPointsRef.current = [pt];
    updatePreviewPath(activeTool, draftPointsRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;

    if (isErasingRef.current) {
      e.preventDefault();
      eraseAt(e.clientX, e.clientY);
      return;
    }

    e.preventDefault();
    const nativeEvt = e.nativeEvent as PointerEvent & {
      getCoalescedEvents?: () => PointerEvent[];
    };
    const samples =
      typeof nativeEvt.getCoalescedEvents === "function"
        ? nativeEvt.getCoalescedEvents()
        : [nativeEvt];
    const eventsToRead = samples.length > 0 ? samples : [nativeEvt];

    let changed = false;
    for (const sample of eventsToRead) {
      const pt = toNormalizedPoint(sample.clientX, sample.clientY, sample.pressure);
      if (!pt) continue;
      const pts = draftPointsRef.current;
      const prev = pts[pts.length - 1];
      if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= MIN_POINT_DIST) {
        pts.push(pt);
        changed = true;
      }
    }

    if (changed) {
      updatePreviewPath(draftToolRef.current, draftPointsRef.current);
    }
  };

  const finishStroke = (e: React.PointerEvent<SVGSVGElement>, cancel = false) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    onDrawingChange(false);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (isErasingRef.current) {
      isErasingRef.current = false;
      erasedIdsRef.current.clear();
      return;
    }

    const points = draftPointsRef.current;
    const tool = draftToolRef.current;
    draftPointsRef.current = [];
    clearPreviewPath();

    if (cancel || points.length === 0) return;

    const strokeId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    onAddStroke(cellKey, {
      id: strokeId,
      tool,
      points,
      createdAt: Date.now(),
    });
  };

  const isScrollTool = activeTool === "scroll";
  const touchAction = isScrollTool
    ? "auto"
    : inputMode === "stylus_only"
      ? "pan-y pinch-zoom"
      : "none";

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${SVG_SCALE} ${SVG_SCALE}`}
      preserveAspectRatio="none"
      style={{ touchAction }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishStroke(e, false)}
      onPointerCancel={(e) => finishStroke(e, true)}
      aria-label={`Ink layer for ${cellKey}`}
      className={
        isScrollTool
          ? "pointer-events-none absolute inset-0 z-10 h-full w-full select-none"
          : activeTool === "eraser"
            ? "absolute inset-0 z-10 h-full w-full cursor-cell select-none"
            : "absolute inset-0 z-10 h-full w-full cursor-crosshair select-none"
      }
    >
      {renderedPaths.map((p) => (
        <path
          key={p.id}
          d={p.d}
          fill="none"
          stroke={p.style.stroke}
          strokeWidth={p.style.strokeWidth}
          strokeOpacity={p.style.opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <path
        ref={previewPathRef}
        d=""
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
