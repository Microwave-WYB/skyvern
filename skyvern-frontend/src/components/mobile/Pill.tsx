/**
 * The rounded control of the phone layout: the bar's buttons, the session
 * chip, the key bar's keys.
 *
 * A label sits on the pill's visual center. A line box reserves the font's
 * descent below the baseline, and none of these labels have descenders, so
 * centering the line box left the letters about 2px high. The label's box is
 * trimmed to cap height and baseline instead (text-box), and the letters are
 * centered as they are seen.
 */
import {
  Children,
  type ComponentPropsWithoutRef,
  forwardRef,
  type ReactNode,
} from "react";
import { cn } from "@/util/utils";

type Tone = "neutral" | "primary" | "quiet";

const TONES: Record<Tone, string> = {
  neutral: "bg-slate-800 text-slate-200",
  quiet: "bg-slate-700 text-slate-100",
  primary: "bg-sky-500 text-white",
};

type Props = ComponentPropsWithoutRef<"button"> & {
  tone?: Tone;
  /** a round icon button instead of a labelled pill */
  round?: boolean;
  size?: "bar" | "key";
};

/** Text, trimmed to what is drawn of it. */
export function PillLabel({ children }: { children: ReactNode }) {
  return (
    <span className="[text-box:trim-both_cap_alphabetic]">{children}</span>
  );
}

export const Pill = forwardRef<HTMLButtonElement, Props>(function Pill(
  {
    tone = "neutral",
    round = false,
    size = "bar",
    className,
    children,
    ...rest
  },
  ref,
) {
  const height = size === "bar" ? "h-8" : "h-[34px]";
  const width = round ? (size === "bar" ? "w-8" : "w-[34px]") : "px-3";
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        "flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium",
        size === "bar" ? "text-xs" : "text-[13px]",
        height,
        width,
        TONES[tone],
        className,
      )}
      {...rest}
    >
      {Children.map(children, (child) =>
        typeof child === "string" || typeof child === "number" ? (
          <PillLabel>{child}</PillLabel>
        ) : (
          child
        ),
      )}
    </button>
  );
});
