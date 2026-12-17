/**
 * Turning what a phone keyboard commits into what the remote page gets.
 * Ported from amuse (web/src/remote-keys.ts), with CDP key events in place of
 * X keysyms.
 *
 * The phone types into a hidden field that always holds a run of filler, so a
 * backspace has something to delete; each change is read as "delete n, then
 * add this text" against the filler. Text goes over as one insertText (any
 * script, emoji included); keys the text cannot carry (Backspace, Enter, Esc,
 * Tab, arrows, and anything typed with Ctrl or Alt held) go as key events.
 */

/** What the hidden field holds between edits. */
export const FILLER = "_".repeat(64);

export type Edit = { backspaces: number; text: string };

/** The edit that turns `before` into `after`, both read up to the caret (the end). */
export function edit(before: string, after: string): Edit {
  let same = 0;
  while (
    same < before.length &&
    same < after.length &&
    before[same] === after[same]
  )
    same++;
  return { backspaces: before.length - same, text: after.slice(same) };
}

/** A key as CDP's Input.dispatchKeyEvent wants it. */
export type Key = { key: string; code: string; vk: number };

export const keys = {
  Enter: { key: "Enter", code: "Enter", vk: 13 },
  Backspace: { key: "Backspace", code: "Backspace", vk: 8 },
  Tab: { key: "Tab", code: "Tab", vk: 9 },
  Escape: { key: "Escape", code: "Escape", vk: 27 },
  Left: { key: "ArrowLeft", code: "ArrowLeft", vk: 37 },
  Up: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
  Right: { key: "ArrowRight", code: "ArrowRight", vk: 39 },
  Down: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
} as const satisfies Record<string, Key>;

/** CDP modifier bits. */
export const ALT = 1;
export const CTRL = 2;

/** A letter or digit as a key, for shortcuts typed with Ctrl or Alt held. Null: not one. */
export function shortcutKey(char: string): Key | null {
  if (/^[a-z]$/i.test(char)) {
    const upper = char.toUpperCase();
    return {
      key: char.toLowerCase(),
      code: `Key${upper}`,
      vk: upper.charCodeAt(0),
    };
  }
  if (/^[0-9]$/.test(char)) {
    return { key: char, code: `Digit${char}`, vk: char.charCodeAt(0) };
  }
  return null;
}

/** The key events for one press and release. */
export function keyPress(key: Key, modifiers: number) {
  const base = {
    type: "keyEvent",
    key: key.key,
    code: key.code,
    windowsVirtualKeyCode: key.vk,
    modifiers,
  };
  return [
    { ...base, eventType: "rawKeyDown" },
    { ...base, eventType: "keyUp" },
  ];
}
