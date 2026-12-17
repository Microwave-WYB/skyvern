/**
 * Fingers on the live page, read as phone gestures (touchGestures.ts) and sent
 * as CDP mouse and wheel events in page coordinates. Ported from amuse
 * (web/src/components/TouchSurface.tsx), which played the same gestures to
 * noVNC.
 *
 * A finger held still arms a drag: a four-way arrow shows above it (and a
 * short buzz where phones allow), and moving drags with the button down. In
 * trackpad mode a dot marks the cursor.
 */
import { MoveIcon } from "@radix-ui/react-icons";
import { type RefObject, useEffect, useRef, useState } from "react";
import { mapCoordinates } from "../cdpInputUtils";
import {
  type Bounds,
  HOLD,
  type Hint,
  type Input,
  type Mode,
  type Output,
  type Point,
  initial,
  step,
} from "./touchGestures";

type Props = {
  frame: RefObject<HTMLImageElement>;
  mode: Mode;
  viewportWidth: number;
  viewportHeight: number;
  send: (payload: Record<string, unknown>) => boolean;
};

/** Where the page is drawn inside the frame element (object-contain letterboxes it). */
function pageBounds(img: HTMLImageElement, vpW: number, vpH: number): Bounds {
  const r = img.getBoundingClientRect();
  const scale = Math.min(r.width / vpW, r.height / vpH);
  const w = vpW * scale;
  const h = vpH * scale;
  const left = r.left + (r.width - w) / 2;
  const top = r.top + (r.height - h) / 2;
  return { left, top, right: left + w, bottom: top + h };
}

export function TouchSurface({
  frame,
  mode,
  viewportWidth,
  viewportHeight,
  send,
}: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const state = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [hint, setHint] = useState<Hint>({ kind: "none" });
  const [cursor, setCursor] = useState<Point | null>(null);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    state.current = initial; // a mode change starts over
    setCursor(null);
  }, [mode]);

  const perform = (output: Output, img: HTMLImageElement) => {
    const at = (p: Point) =>
      mapCoordinates(
        p.x,
        p.y,
        img.getBoundingClientRect(),
        viewportWidth,
        viewportHeight,
      );
    const mouse = (
      eventType: "mouseMoved" | "mousePressed" | "mouseReleased",
      p: Point,
      down: boolean,
    ) => {
      const page = at(p);
      if (!page) return;
      send({
        type: "mouseEvent",
        eventType,
        x: page.x,
        y: page.y,
        button: down || eventType !== "mouseMoved" ? "left" : "none",
        buttons: down ? 1 : 0,
        clickCount: eventType === "mouseMoved" ? 0 : 1,
        modifiers: 0,
      });
    };
    switch (output.kind) {
      case "point":
        if (mode === "trackpad") setCursor(output.at);
        return mouse("mouseMoved", output.at, output.down);
      case "press":
        return mouse("mousePressed", output.at, true);
      case "release":
        return mouse("mouseReleased", output.at, false);
      case "scroll": {
        // the page moves with the fingers: their travel in page pixels, as wheel travel the other way
        const page = at(output.at);
        if (!page) return;
        const bounds = pageBounds(img, viewportWidth, viewportHeight);
        const scale = viewportWidth / (bounds.right - bounds.left);
        send({
          type: "wheelEvent",
          x: page.x,
          y: page.y,
          deltaX: Math.round(-output.by.x * scale),
          deltaY: Math.round(-output.by.y * scale),
          modifiers: 0,
        });
        return;
      }
      case "hint":
        return setHint(output.hint);
    }
  };

  const feed = (input: Input) => {
    const img = frame.current;
    if (!img) return;
    const bounds = pageBounds(img, viewportWidth, viewportHeight);
    const wasPending = state.current.phase.kind === "pending";
    const [next, outputs] = step(state.current, input, mode, bounds);
    state.current = next;
    if (next.phase.kind !== "pending") clearTimeout(timer.current);
    else if (!wasPending)
      timer.current = setTimeout(() => feed({ kind: "held" }), HOLD);
    if (wasPending && next.phase.kind === "armed") navigator.vibrate?.(12); // the drag is armed
    for (const output of outputs) perform(output, img);
  };

  const point = (e: React.PointerEvent) => ({ x: e.clientX, y: e.clientY });
  const origin = layer.current?.getBoundingClientRect();
  const place = (p: Point) => ({
    left: p.x - (origin?.left ?? 0),
    top: p.y - (origin?.top ?? 0),
  });

  return (
    <div
      ref={layer}
      className="absolute inset-0"
      style={{ touchAction: "none" }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        feed({ kind: "down", id: e.pointerId, at: point(e) });
      }}
      onPointerMove={(e) =>
        feed({ kind: "move", id: e.pointerId, at: point(e) })
      }
      onPointerUp={(e) => feed({ kind: "up", id: e.pointerId })}
      onPointerCancel={(e) => feed({ kind: "up", id: e.pointerId })}
    >
      {mode === "trackpad" && cursor && <CursorDot at={place(cursor)} />}
      {hint.kind === "armed" && <DragHint at={place(hint.at)} />}
    </div>
  );
}

/** The remote cursor in trackpad mode: a solid dot with a light ring, visible on any page. */
function CursorDot({ at }: { at: { left: number; top: number } }) {
  return (
    <span
      className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-sky-500"
      style={{ left: at.left, top: at.top }}
    />
  );
}

/** Above the armed finger, where it can be seen: a four-way arrow, saying moves now drag. */
function DragHint({ at }: { at: { left: number; top: number } }) {
  return (
    <span
      className="pointer-events-none absolute flex size-11 -translate-x-1/2 items-center justify-center rounded-full bg-sky-500 text-white shadow-md"
      style={{ left: at.left, top: at.top - 74 }}
    >
      <MoveIcon className="size-5" />
    </span>
  );
}
