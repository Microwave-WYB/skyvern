/**
 * The live page on a phone. The view tells the server how much space it has;
 * while no run occupies the session the page takes that shape, watching or in
 * control, and while a run does it keeps the agent's size (the server decides,
 * so an agent's step never sees the page change under it). Watching, the page
 * can be pinched, panned and double-tapped to zoom, which sends nothing to the
 * browser. In control, fingers are read as phone gestures (TouchSurface), and
 * the key bar sits underneath.
 */
import { useEffect, useRef, useState } from "react";
import { SelectPopupList } from "../SelectPopupList";
import type { SelectPopup } from "../useCdpInput";
import { MobileKeyBar } from "./MobileKeyBar";
import { TouchSurface } from "./TouchSurface";

type Size = { width: number; height: number };

type Props = {
  streamImgSrc: string;
  streamFormat: string;
  viewportWidth: number;
  viewportHeight: number;
  userIsControlling: boolean;
  inputReady: boolean;
  send: (payload: Record<string, unknown>) => boolean;
  insertText: (text: string) => boolean;
  selectPopup: SelectPopup | null;
  frameToken?: number;
  onFrameLoad?: (token: number) => void;
};

/** Change (px) that reshapes the page again: a turned phone, the key bar coming or going. */
const REFIT = 24;

/** The largest box of the page's shape that fits in `space`. */
function fitted(space: Size, page: Size): Size {
  const scale = Math.min(space.width / page.width, space.height / page.height);
  return { width: page.width * scale, height: page.height * scale };
}

export function MobileStreamView({
  streamImgSrc,
  streamFormat,
  viewportWidth,
  viewportHeight,
  userIsControlling,
  inputReady,
  send,
  insertText,
  selectPopup,
  frameToken,
  onFrameLoad,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [space, setSpace] = useState<Size | null>(null);
  const [trackpad, setTrackpad] = useState(false);
  /** the phone keyboard is up: the space it takes is lent, the page keeps its shape */
  const typing = useRef(false);

  useEffect(() => {
    const target = box.current;
    if (!target) return;
    const watch = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setSpace({ width, height });
    });
    watch.observe(target);
    return () => watch.disconnect();
  }, []);

  // The space this view has, for the page to take. Sent after a beat, so a take-control goes first.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    const target = box.current;
    if (!target || !inputReady) return;
    let fitted: Size | null = null;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      const { width, height } = target.getBoundingClientRect();
      if (typing.current) return;
      if (
        fitted &&
        Math.abs(width - fitted.width) < REFIT &&
        Math.abs(height - fitted.height) < REFIT
      )
        return;
      fitted = { width, height };
      sendRef.current({
        type: "viewport",
        width: Math.round(width),
        height: Math.round(height),
      });
    };
    const watch = new ResizeObserver(() => {
      clearTimeout(settle);
      settle = setTimeout(measure, fitted ? 300 : 0);
    });
    watch.observe(target);
    return () => {
      clearTimeout(settle);
      watch.disconnect();
    };
  }, [inputReady]);

  const page = { width: viewportWidth, height: viewportHeight };
  const drawn = space ? fitted(space, page) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <div
        ref={box}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
        style={{ touchAction: "none" }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {drawn && (
          <ZoomPan enabled={!userIsControlling}>
            <div
              ref={frame}
              className="relative"
              style={{ width: drawn.width, height: drawn.height }}
            >
              <img
                ref={img}
                src={`data:image/${streamFormat};base64,${streamImgSrc}`}
                alt="Live browser"
                draggable={false}
                className="absolute inset-0 h-full w-full select-none"
                onLoad={() =>
                  frameToken !== undefined && onFrameLoad?.(frameToken)
                }
              />
            </div>
          </ZoomPan>
        )}
        {userIsControlling && inputReady && (
          <TouchSurface
            frame={img}
            mode={trackpad ? "trackpad" : "touch"}
            viewportWidth={viewportWidth}
            viewportHeight={viewportHeight}
            send={send}
          />
        )}
        {selectPopup && userIsControlling && (
          <SelectPopupList
            popup={selectPopup}
            frameRef={frame}
            aspectRatio={viewportWidth / viewportHeight}
            containerRef={box}
          />
        )}
      </div>
      {userIsControlling && (
        <MobileKeyBar
          send={send}
          insertText={insertText}
          trackpad={trackpad}
          onTrackpad={() => setTrackpad((v) => !v)}
          onTyping={(on) => {
            typing.current = on;
          }}
        />
      )}
    </div>
  );
}

type View = { scale: number; x: number; y: number };
const ZOOMED = 2.5;
const MAX_SCALE = 5;
const DOUBLE_TAP_MS = 300;

/**
 * Watching only: pinch to zoom, one finger to pan a zoomed page, double tap to
 * zoom in on a spot or back out. The view never leaves a gap at an edge.
 */
function ZoomPan({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef(0);

  useEffect(() => {
    if (!enabled) setView({ scale: 1, x: 0, y: 0 });
  }, [enabled]);

  /** Keeps the scaled content covering the layer (or centered, when smaller). */
  const clamp = (v: View, el: HTMLElement): View => {
    const scale = Math.min(MAX_SCALE, Math.max(1, v.scale));
    const w = el.clientWidth;
    const h = el.clientHeight;
    const maxX = ((scale - 1) * w) / 2;
    const maxY = ((scale - 1) * h) / 2;
    return {
      scale,
      x: Math.min(maxX, Math.max(-maxX, v.x)),
      y: Math.min(maxY, Math.max(-maxY, v.y)),
    };
  };
  /** Scale by `factor` keeping the point `at` (relative to the layer's center) still. */
  const zoomAt = (v: View, factor: number, at: { x: number; y: number }) => ({
    scale: v.scale * factor,
    x: at.x - (at.x - v.x) * factor,
    y: at.y - (at.y - v.y) * factor,
  });
  const fromCenter = (p: { x: number; y: number }, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { x: p.x - r.left - r.width / 2, y: p.y - r.top - r.height / 2 };
  };

  const handlers = enabled
    ? {
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (fingers.current.size !== 1) return;
          const now = Date.now();
          if (now - lastTap.current < DOUBLE_TAP_MS) {
            lastTap.current = 0;
            const el = e.currentTarget;
            const at = fromCenter({ x: e.clientX, y: e.clientY }, el);
            setView((v) =>
              v.scale > 1
                ? { scale: 1, x: 0, y: 0 }
                : clamp(zoomAt(v, ZOOMED, at), el),
            );
          } else {
            lastTap.current = now;
          }
        },
        onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
          const last = fingers.current.get(e.pointerId);
          if (!last) return;
          const el = e.currentTarget;
          const now = { x: e.clientX, y: e.clientY };
          const others = [...fingers.current.entries()].filter(
            ([id]) => id !== e.pointerId,
          );
          fingers.current.set(e.pointerId, now);
          const other = others[0]?.[1];
          if (other) {
            const before = Math.hypot(last.x - other.x, last.y - other.y);
            const after = Math.hypot(now.x - other.x, now.y - other.y);
            if (before < 1) return;
            const mid = fromCenter(
              { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 },
              el,
            );
            setView((v) => clamp(zoomAt(v, after / before, mid), el));
          } else {
            setView((v) =>
              clamp(
                { ...v, x: v.x + now.x - last.x, y: v.y + now.y - last.y },
                el,
              ),
            );
          }
        },
        onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
          fingers.current.delete(e.pointerId);
        },
        onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => {
          fingers.current.delete(e.pointerId);
        },
      }
    : {};

  return (
    <div
      ref={layer}
      className="absolute inset-0 flex items-center justify-center"
      {...handlers}
    >
      <div
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        }}
      >
        {children}
      </div>
    </div>
  );
}
