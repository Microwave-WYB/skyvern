/**
 * The frame of a phone page: the whole visible area, one thin bar on top, and
 * solid full-screen panels for anything secondary. No sidebar, no app header.
 */
import { ArrowLeftIcon } from "@radix-ui/react-icons";
import { type ReactNode, useEffect, useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Pill } from "./Pill";

/**
 * The on-screen keyboard should shrink the page, not push it up out of view
 * (from amuse's main.tsx): follow the visible area and keep the document from
 * scrolling under it.
 */
function useVisibleHeight(): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const visible = window.visualViewport;
    if (!visible) return;
    const fit = () => {
      if (visible.scale > 1) return; // pinch zoom, not the keyboard
      setHeight(visible.height);
      window.scrollTo(0, 0);
    };
    visible.addEventListener("resize", fit);
    fit();
    return () => visible.removeEventListener("resize", fit);
  }, []);
  return height;
}

export function MobilePage({ children }: { children: ReactNode }) {
  const height = useVisibleHeight();
  return (
    <div
      className="fixed inset-x-0 top-0 z-30 flex flex-col overflow-hidden bg-background text-foreground"
      style={{ height: height ?? "100dvh" }}
    >
      {children}
      <Toaster />
    </div>
  );
}

export function TopBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-slate-elevation1 px-2">
      {children}
    </div>
  );
}

export function TopBarTitle({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
      {children}
    </div>
  );
}

export function BackPill({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <Pill round aria-label={label} onClick={onClick}>
      <ArrowLeftIcon className="size-4" />
    </Pill>
  );
}

/** A solid full-screen panel over the page, with its own bar and a way back. */
export function PanelSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background text-foreground">
      <TopBar>
        <BackPill label="Back" onClick={onClose} />
        <TopBarTitle>{title}</TopBarTitle>
      </TopBar>
      <div className="relative min-h-0 flex-1 overflow-auto">{children}</div>
    </div>
  );
}

/** A one-field form: a text input and its submit pill, with a note under it. */
export function OneFieldForm({
  label,
  initial = "",
  placeholder,
  inputMode,
  submit,
  note,
  onSubmit,
}: {
  label: string;
  initial?: string;
  placeholder?: string;
  inputMode?: "text" | "url";
  submit: string;
  note?: ReactNode;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      className="flex flex-col gap-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSubmit(value.trim());
      }}
    >
      <input
        autoFocus
        type="text"
        aria-label={label}
        inputMode={inputMode}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        className="h-11 rounded-lg border border-input bg-slate-elevation1 px-3 text-base text-foreground outline-none focus:border-sky-500"
      />
      <Pill
        type="submit"
        tone="primary"
        className="h-11 w-full text-sm"
        disabled={!value.trim()}
      >
        {submit}
      </Pill>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </form>
  );
}
