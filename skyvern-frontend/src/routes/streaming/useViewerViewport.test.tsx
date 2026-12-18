// @vitest-environment jsdom

import { act, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useViewerViewport } from "./useViewerViewport";

const PANE = { width: 1600, height: 900 };

/** The pane's measured size; the test moves it to stand in for a dragged window. */
let paneSize = PANE;

/** A ResizeObserver the test fires by hand, the way a dragged window fires it. */
class Watched {
  static observers: Watched[] = [];
  callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    Watched.observers.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  fire() {
    this.callback([], this as unknown as ResizeObserver);
  }
}

function Pane({
  send,
  active,
}: {
  send: (payload: Record<string, unknown>) => boolean;
  active: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useViewerViewport(ref, send, active);
  return <div data-testid="pane" ref={ref} />;
}

describe("useViewerViewport", () => {
  beforeEach(() => {
    paneSize = PANE;
    Watched.observers = [];
    vi.stubGlobal(
      "ResizeObserver",
      Watched as unknown as typeof ResizeObserver,
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () =>
        ({
          ...paneSize,
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect,
    );
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sends the pane's size once the viewer takes control", () => {
    const send = vi.fn(() => true);
    const { rerender } = render(<Pane send={send} active={false} />);
    act(() => {
      Watched.observers.at(-1)?.fire();
      vi.advanceTimersByTime(1000);
    });
    expect(send).not.toHaveBeenCalled();

    rerender(<Pane send={send} active />);
    act(() => {
      Watched.observers.at(-1)?.fire();
      vi.advanceTimersByTime(1);
    });
    expect(send.mock.calls).toEqual([
      [{ type: "viewport", width: 1600, height: 900 }],
    ]);
  });

  it("waits for the drag to settle and skips sizes that are the same fit", () => {
    const send = vi.fn(() => true);
    render(<Pane send={send} active />);
    act(() => {
      Watched.observers.at(-1)?.fire();
      vi.advanceTimersByTime(1);
    });
    expect(send).toHaveBeenCalledTimes(1);

    // A drag sends nothing until it stops.
    paneSize = { width: 1000, height: 800 };
    act(() => {
      Watched.observers.at(-1)?.fire();
      vi.advanceTimersByTime(100);
    });
    expect(send).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(send.mock.calls.at(-1)).toEqual([
      { type: "viewport", width: 1000, height: 800 },
    ]);

    // A few pixels of jitter is the same pane.
    paneSize = { width: 1005, height: 803 };
    act(() => {
      Watched.observers.at(-1)?.fire();
      vi.advanceTimersByTime(1000);
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("stops sending when control is handed back", () => {
    const send = vi.fn(() => true);
    const { rerender } = render(<Pane send={send} active />);
    act(() => {
      Watched.observers.at(-1)?.fire();
      vi.advanceTimersByTime(1);
    });
    expect(send).toHaveBeenCalledTimes(1);

    rerender(<Pane send={send} active={false} />);
    act(() => {
      Watched.observers.at(-1)?.fire();
      vi.advanceTimersByTime(1000);
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
