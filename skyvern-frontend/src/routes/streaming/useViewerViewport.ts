import { type RefObject, useEffect, useRef } from "react";

type Size = { width: number; height: number };

/** A resize this close to the last fitted size is the same space, so it is not sent again. */
const REFIT = 8;
/** A beat so a whole window drag lands as one size. */
const SETTLE_MS = 300;

export type ViewportSender = (payload: Record<string, unknown>) => boolean;

/**
 * While this viewer holds control, tell the page the shape of the space it is watched in, so a desktop
 * live view fills the pane instead of letterboxing a fixed landscape page. The size goes over the same
 * CDP input socket as keystrokes (`{type: "viewport"}`, see skyvern/webeye/viewer_viewport.py): the
 * server applies it only while no run occupies the session, and gives the configured size back when
 * control is handed back or the viewer leaves.
 */
export function useViewerViewport(
  target: RefObject<HTMLElement | null>,
  send: ViewportSender,
  active: boolean,
): void {
  const sendRef = useRef(send);
  sendRef.current = send;
  const targetRef = useRef(target);
  targetRef.current = target;

  useEffect(() => {
    if (!active) {
      return;
    }
    const el = targetRef.current?.current;
    // Feature-detected so jsdom-based tests of the stream page need no ResizeObserver.
    if (!el || typeof ResizeObserver === "undefined") {
      return;
    }
    let fitted: Size | null = null;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width < 1 || height < 1) {
        return;
      }
      if (
        fitted &&
        Math.abs(width - fitted.width) < REFIT &&
        Math.abs(height - fitted.height) < REFIT
      ) {
        return;
      }
      fitted = { width, height };
      sendRef.current({
        type: "viewport",
        width: Math.round(width),
        height: Math.round(height),
      });
    };
    const watch = new ResizeObserver(() => {
      clearTimeout(settle);
      settle = setTimeout(measure, fitted ? SETTLE_MS : 0);
    });
    watch.observe(el);
    return () => {
      clearTimeout(settle);
      watch.disconnect();
    };
  }, [active]);
}
