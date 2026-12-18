/**
 * One row under the live page while a phone holds control, never over it.
 * Ported from amuse (TouchControls in web/src/components/LiveView.tsx).
 *
 * Keyboard down: keyboard, paste, trackpad mode and the arrows. Keyboard up:
 * the keys a phone keyboard lacks take the mode's place: Esc, Tab, Ctrl and
 * Alt (held for the next key), the arrows. Too narrow a screen scrolls the
 * row sideways rather than wrap it. Buttons leave focus where it is, so the
 * keyboard stays up while they are used. The page shrinks to what the
 * on-screen keyboard leaves (MobileBrowserSession), so the row rides on top of
 * the keyboard.
 */
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ClipboardIcon,
  CursorArrowIcon,
  KeyboardIcon,
} from "@radix-ui/react-icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Pill } from "@/components/mobile/Pill";
import {
  ALT,
  CTRL,
  FILLER,
  type Key,
  edit,
  keyPress,
  keys,
  shortcutKey,
} from "./remoteKeys";

type Props = {
  send: (payload: Record<string, unknown>) => boolean;
  insertText: (text: string) => boolean;
  trackpad: boolean;
  onTrackpad: () => void;
  /** the phone keyboard came up or went down */
  onTyping: (typing: boolean) => void;
};

export function MobileKeyBar({
  send,
  insertText,
  trackpad,
  onTrackpad,
  onTyping,
}: Props) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [typing, setTyping] = useState(false);
  const [held, setHeld] = useState(0); // CTRL | ALT, for the next key
  /** text the keyboard is still composing (pinyin, a word in progress): shown here, sent when committed */
  const [composing, setComposing] = useState<string | null>(null);

  const reset = () => {
    const f = field.current;
    if (!f) return;
    f.value = FILLER;
    f.setSelectionRange(FILLER.length, FILLER.length);
  };
  useEffect(reset, []);

  const press = (key: Key, modifiers = held) => {
    for (const event of keyPress(key, modifiers)) send(event);
  };
  const key = (k: Key) => {
    press(k);
    setHeld(0);
  };

  /** With Ctrl or Alt held, typed letters are shortcuts; otherwise text. */
  const type = (text: string) => {
    if (!held) return void insertText(text);
    for (const char of text) {
      const k = shortcutKey(char);
      if (k) press(k);
      else insertText(char);
    }
  };

  /** What the field now holds, sent as backspaces and text; then back to filler. */
  const commit = () => {
    const f = field.current;
    if (!f) return;
    const { backspaces, text } = edit(FILLER, f.value.slice(0, f.selectionEnd));
    for (let i = 0; i < backspaces; i++) press(keys.Backspace);
    if (text) type(text);
    if (held && (backspaces > 0 || text)) setHeld(0);
    reset();
  };

  const pasteClipboard = async () => {
    const text = await navigator.clipboard?.readText?.().catch(() => null);
    if (text) return void insertText(text);
    field.current?.focus(); // no clipboard access here: the keyboard's own paste works into the field
  };
  const toggle = (bit: number) => setHeld((h) => h ^ bit);

  return (
    <div
      className="flex h-[52px] shrink-0 items-center gap-1 overflow-x-auto border-t border-border bg-slate-elevation1 px-1.5 [scrollbar-width:none]"
      onPointerDown={(e) => {
        if (e.target instanceof Element && e.target.closest("button"))
          e.preventDefault(); // keep the keyboard up
      }}
    >
      <textarea
        ref={field}
        aria-label="Type into the page"
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="pointer-events-none absolute size-px opacity-0"
        style={{ fontSize: 16 }} // under 16px, iOS zooms the page on focus
        onFocus={() => {
          setTyping(true);
          onTyping(true);
        }}
        onBlur={() => {
          setTyping(false);
          onTyping(false);
        }}
        onCompositionStart={() => setComposing("")}
        onCompositionUpdate={(e) => setComposing(e.data)}
        onCompositionEnd={() => {
          setComposing(null);
          commit();
        }}
        onInput={(e) => {
          if (
            !(e.nativeEvent instanceof InputEvent && e.nativeEvent.isComposing)
          )
            commit();
        }}
        onKeyDown={(e) => {
          // keys that leave the field unchanged still mean something on the page
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            key(keys.Enter);
          } else if (
            e.key === "Backspace" &&
            e.currentTarget.selectionEnd === 0
          ) {
            e.preventDefault();
            key(keys.Backspace);
          }
        }}
        onPaste={(e) => {
          e.preventDefault();
          insertText(e.clipboardData.getData("text/plain"));
        }}
      />
      <Tool
        label={typing ? "Hide keyboard" : "Show keyboard"}
        active={typing}
        onClick={() =>
          typing ? field.current?.blur() : field.current?.focus()
        }
      >
        <KeyboardIcon className="size-[18px]" />
      </Tool>
      <Tool label="Paste" onClick={() => void pasteClipboard()}>
        <ClipboardIcon className="size-[17px]" />
      </Tool>
      {!typing && (
        <Tool label="Trackpad mode" active={trackpad} onClick={onTrackpad}>
          <CursorArrowIcon className="size-[17px]" />
        </Tool>
      )}
      <span className="mx-0.5 h-6 w-px shrink-0 bg-border" />
      {composing ? (
        <span className="truncate px-2 text-[15px] text-slate-300">
          {composing}
        </span>
      ) : (
        <>
          {typing && (
            <>
              <Tool label="Escape" text onClick={() => key(keys.Escape)}>
                Esc
              </Tool>
              <Tool label="Tab" text onClick={() => key(keys.Tab)}>
                Tab
              </Tool>
              <Tool
                label="Control, held for the next key"
                text
                active={(held & CTRL) !== 0}
                onClick={() => toggle(CTRL)}
              >
                Ctrl
              </Tool>
              <Tool
                label="Alt, held for the next key"
                text
                active={(held & ALT) !== 0}
                onClick={() => toggle(ALT)}
              >
                Alt
              </Tool>
            </>
          )}
          <Tool label="Left" onClick={() => key(keys.Left)}>
            <ArrowLeftIcon className="size-4" />
          </Tool>
          <Tool label="Up" onClick={() => key(keys.Up)}>
            <ArrowUpIcon className="size-4" />
          </Tool>
          <Tool label="Down" onClick={() => key(keys.Down)}>
            <ArrowDownIcon className="size-4" />
          </Tool>
          <Tool label="Right" onClick={() => key(keys.Right)}>
            <ArrowRightIcon className="size-4" />
          </Tool>
        </>
      )}
    </div>
  );
}

function Tool({
  label,
  active = false,
  text = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  text?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Pill
      size="key"
      round={!text}
      tone={active ? "primary" : "neutral"}
      className={text ? "px-2.5" : undefined}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </Pill>
  );
}
