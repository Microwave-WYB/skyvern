import { expect, test } from "vitest";
import { FILLER, edit, shortcutKey } from "./remoteKeys";

test("typing adds text; backspace past the filler's end deletes", () => {
  expect(edit(FILLER, `${FILLER}hi`)).toEqual({ backspaces: 0, text: "hi" });
  expect(edit(FILLER, FILLER.slice(0, -1))).toEqual({
    backspaces: 1,
    text: "",
  });
});

test("an autocorrect or IME commit replaces what it changed", () => {
  expect(edit(`${FILLER}teh`, `${FILLER}the `)).toEqual({
    backspaces: 2,
    text: "he ",
  });
  expect(edit(FILLER, `${FILLER}你好`)).toEqual({
    backspaces: 0,
    text: "你好",
  });
});

test("letters and digits typed with Ctrl or Alt held become keys", () => {
  expect(shortcutKey("A")).toEqual({ key: "a", code: "KeyA", vk: 65 });
  expect(shortcutKey("7")).toEqual({ key: "7", code: "Digit7", vk: 55 });
  expect(shortcutKey("你")).toBeNull();
});
