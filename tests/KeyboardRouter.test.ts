import { test } from "node:test";
import assert from "node:assert/strict";
import { KeyboardRouter, isActivatable, isEditable } from "../src/a11y/KeyboardRouter";
import { popModal, pushModal, resetModality } from "../src/a11y/modality";

/** Minimal stand-in for window: captures the keydown listener so tests can
 *  feed synthetic KeyboardEvent-shaped objects straight into the router. */
function attachRouter(router: KeyboardRouter) {
  let listener: ((e: unknown) => void) | null = null;
  const fakeWindow = {
    addEventListener: (_t: string, fn: (e: unknown) => void) => { listener = fn; },
    removeEventListener: () => { listener = null; }
  };
  router.attach(fakeWindow as unknown as Window);
  return (e: Partial<KeyboardEvent>) =>
    listener!({
      ctrlKey: false, altKey: false, shiftKey: false, metaKey: false,
      key: "", code: "", target: null,
      preventDefault: () => {},
      ...e
    });
}

test("`?` fires even though it arrives as Shift+/ (the Help dialog bug)", () => {
  const router = new KeyboardRouter();
  let fired = 0;
  router.register({ id: "help", description: "Help", keys: "?", group: "General", handler: () => fired++ });
  const dispatch = attachRouter(router);
  // A real US-layout question mark: key "?", code "Slash", shiftKey true.
  dispatch({ key: "?", code: "Slash", shiftKey: true });
  assert.equal(fired, 1);
});

test("shift+digit specs still work via code normalization", () => {
  const router = new KeyboardRouter();
  let plain = 0;
  let shifted = 0;
  router.register({ id: "vol-up", description: "", keys: "1", group: "Audio", handler: () => plain++ });
  router.register({ id: "vol-down", description: "", keys: "shift+1", group: "Audio", handler: () => shifted++ });
  const dispatch = attachRouter(router);
  dispatch({ key: "1", code: "Digit1" });
  dispatch({ key: "!", code: "Digit1", shiftKey: true });
  assert.equal(plain, 1);
  assert.equal(shifted, 1);
});

test("the number row works unshifted on a French keyboard, where it types symbols", () => {
  const router = new KeyboardRouter();
  let fired = 0;
  router.register({ id: "next", description: "", keys: "9", group: "Audio", handler: () => fired++ });
  const dispatch = attachRouter(router);
  dispatch({ key: "ç", code: "Digit9" });
  assert.equal(fired, 1);
});

test("shift+letter remains distinct from the bare letter", () => {
  const router = new KeyboardRouter();
  let bare = 0;
  let shifted = 0;
  router.register({ id: "m", description: "", keys: "m", group: "G", handler: () => bare++ });
  router.register({ id: "M", description: "", keys: "shift+m", group: "G", handler: () => shifted++ });
  const dispatch = attachRouter(router);
  dispatch({ key: "m", code: "KeyM" });
  dispatch({ key: "M", code: "KeyM", shiftKey: true });
  assert.equal(bare, 1);
  assert.equal(shifted, 1);
});

test("ctrl chords match regardless of registration order", () => {
  const router = new KeyboardRouter();
  let fired = 0;
  router.register({ id: "mute", description: "", keys: "ctrl+m", group: "Audio", handler: () => fired++ });
  const dispatch = attachRouter(router);
  dispatch({ key: "m", code: "KeyM", ctrlKey: true });
  assert.equal(fired, 1);
});

test("duplicate registration throws a conflict error", () => {
  const router = new KeyboardRouter();
  router.register({ id: "a", description: "", keys: "x", group: "G", handler: () => {} });
  assert.throws(() => {
    router.register({ id: "b", description: "", keys: "x", group: "G", handler: () => {} });
  }, /conflict/i);
});

test("keystrokes inside editable fields are ignored (except Escape)", () => {
  const router = new KeyboardRouter();
  let fired = 0;
  let escaped = 0;
  router.register({ id: "x", description: "", keys: "x", group: "G", handler: () => fired++ });
  router.register({ id: "esc", description: "", keys: "escape", group: "G", handler: () => escaped++ });
  const dispatch = attachRouter(router);
  const input = { tagName: "INPUT" };
  dispatch({ key: "x", code: "KeyX", target: input as unknown as EventTarget });
  dispatch({ key: "Escape", code: "Escape", target: input as unknown as EventTarget });
  assert.equal(fired, 0, "typing x in an input must not trigger the shortcut");
  assert.equal(escaped, 1, "Escape must still work from inside an input");
});

// ─── The gates in front of every handler ───
//
// Mutation testing scored the router at 55%: the modal gate, the WCAG 2.1.4
// off-switch, shouldHandle (the fix for the Tab keyboard trap) and
// preventDefault could each be deleted without a test failing.

/** A router with one shortcut per spec, counting fires and default-preventions. */
function wired(specs: string[], opts: { shouldHandle?: () => boolean } = {}) {
  const router = new KeyboardRouter();
  const fired: string[] = [];
  const offs = specs.map((keys) =>
    router.register({ id: keys, description: "", keys, group: "G", handler: () => fired.push(keys), ...opts })
  );
  const dispatch = attachRouter(router);
  let prevented = 0;
  const press = (e: Partial<KeyboardEvent>) => dispatch({ preventDefault: () => { prevented++; }, ...e });
  return { router, fired, offs, press, prevented: () => prevented };
}

test("a handled key has its default prevented; an unbound key is left alone", () => {
  const { fired, press, prevented } = wired(["m"]);
  press({ key: "m", code: "KeyM" });
  assert.deepEqual([fired, prevented()], [["m"], 1]);
  press({ key: "q", code: "KeyQ" });
  assert.equal(prevented(), 1, "a key nobody bound must reach the browser");
});

test("shouldHandle false leaves the key to the browser: no handler, no preventDefault", () => {
  // Tab was once registered for scene switching. Outside the stage it had to
  // move focus as normal, or focus was trapped on whatever button held it.
  let inScenes = false;
  const { fired, press, prevented } = wired(["tab"], { shouldHandle: () => inScenes });
  press({ key: "Tab", code: "Tab" });
  assert.deepEqual([fired, prevented()], [[], 0], "Tab swallowed outside scene mode: a keyboard trap");
  inScenes = true;
  press({ key: "Tab", code: "Tab" });
  assert.deepEqual([fired, prevented()], [["tab"], 1]);
});

test("nothing fires while a dialog is open", () => {
  resetModality();
  const { fired, press, prevented } = wired(["m", "escape"]);
  pushModal();
  press({ key: "m", code: "KeyM" });
  press({ key: "Escape", code: "Escape" });
  assert.deepEqual([fired, prevented()], [[], 0]);
  popModal();
  press({ key: "m", code: "KeyM" });
  assert.deepEqual(fired, ["m"]);
  resetModality();
});

test("turning shortcuts off silences single characters only", () => {
  // WCAG 2.1.4 asks for a way to turn off single-character shortcuts. Tab,
  // Escape and modifier chords are outside it, and Escape is the only
  // "stop talking" key, so they must keep working.
  const { router, fired, press } = wired(["m", " ", "shift+1", "shift+m", "?", "tab", "escape", "ctrl+m", "alt+m", "meta+m"]);
  router.setEnabled(false);
  press({ key: "m", code: "KeyM" });
  press({ key: " ", code: "Space" });
  press({ key: "!", code: "Digit1", shiftKey: true });
  press({ key: "M", code: "KeyM", shiftKey: true });
  press({ key: "?", code: "Slash", shiftKey: true });
  assert.deepEqual(fired, [], "single-character shortcuts still fired while off");
  press({ key: "Tab", code: "Tab" });
  press({ key: "Escape", code: "Escape" });
  press({ key: "m", code: "KeyM", ctrlKey: true });
  press({ key: "m", code: "KeyM", altKey: true });
  press({ key: "m", code: "KeyM", metaKey: true });
  assert.deepEqual(fired, ["tab", "escape", "ctrl+m", "alt+m", "meta+m"]);
  router.setEnabled(true);
  press({ key: "m", code: "KeyM" });
  assert.equal(fired.at(-1), "m");
});

test("every modifier is matched, in any order it was written", () => {
  const { fired, press } = wired(["shift+alt+ctrl+meta+k", "Alt+X", "shift+tab"]);
  press({ key: "K", code: "KeyK", ctrlKey: true, altKey: true, shiftKey: true, metaKey: true });
  press({ key: "x", code: "KeyX", altKey: true });
  press({ key: "Tab", code: "Tab", shiftKey: true });
  assert.deepEqual(fired, ["shift+alt+ctrl+meta+k", "Alt+X", "shift+tab"]);
});

test("a modifier must actually be held", () => {
  const { fired, press } = wired(["ctrl+m", "alt+m", "meta+m", "shift+tab"]);
  press({ key: "m", code: "KeyM" });
  press({ key: "Tab", code: "Tab" });
  assert.deepEqual(fired, []);
});

test("conflicts are caught however the spec is written", () => {
  const router = new KeyboardRouter();
  router.register({ id: "first", description: "", keys: "ctrl+shift+m", group: "G", handler: () => {} });
  assert.throws(
    () => router.register({ id: "second", description: "", keys: "Shift + Ctrl + M", group: "G", handler: () => {} }),
    /'Shift \+ Ctrl \+ M' already bound to first/
  );
});

test("unregistering frees the key and drops it from the help list", () => {
  const { router, fired, offs, press } = wired(["m", "n"]);
  assert.deepEqual(router.list().map((s) => s.id), ["m", "n"]);
  offs[0]();
  press({ key: "m", code: "KeyM" });
  assert.deepEqual(fired, []);
  assert.deepEqual(router.list().map((s) => s.id), ["n"]);
  router.register({ id: "m again", description: "", keys: "m", group: "G", handler: () => {} });
});

test("detaching removes the listener it added", () => {
  const router = new KeyboardRouter();
  const calls: string[] = [];
  let added: unknown = null;
  const fakeWindow = {
    addEventListener: (type: string, fn: unknown) => { calls.push(`add ${type}`); added = fn; },
    removeEventListener: (type: string, fn: unknown) => { calls.push(`remove ${type} ${fn === added ? "same" : "other"}`); }
  };
  router.attach(fakeWindow as unknown as Window)();
  assert.deepEqual(calls, ["add keydown", "remove keydown same"]);
});

test("numpad digits count as digits under shift", () => {
  const { fired, press } = wired(["shift+3"]);
  press({ key: "PageDown", code: "Numpad3", shiftKey: true });
  assert.deepEqual(fired, ["shift+3"]);
});

test("a key named like a digit code is still taken from e.key", () => {
  // Only a full Digit0-9 / Numpad0-9 code is rewritten.
  const { fired, press } = wired(["shift+f1", "shift+end"]);
  press({ key: "F1", code: "F1", shiftKey: true });
  press({ key: "End", code: "Numpad1End", shiftKey: true });
  assert.deepEqual(fired, ["shift+f1", "shift+end"]);
});

test("isEditable: text fields, selects and contenteditable, nothing else", () => {
  const el = (tagName: string, extra: object = {}) => ({ tagName, ...extra }) as unknown as EventTarget;
  for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) assert.equal(isEditable(el(tag)), true, tag);
  assert.equal(isEditable(el("DIV", { isContentEditable: true })), true);
  assert.equal(isEditable(el("DIV", { isContentEditable: false })), false);
  assert.equal(isEditable(el("BUTTON")), false);
  assert.equal(isEditable(null), false);
  assert.equal(isEditable({} as EventTarget), false, "window and document have no tagName");
});

test("isActivatable: buttons, links and role=button", () => {
  const el = (tagName: string, role: string | null = null) =>
    ({ tagName, getAttribute: (n: string) => (n === "role" ? role : null) }) as unknown as EventTarget;
  assert.equal(isActivatable(el("BUTTON")), true);
  assert.equal(isActivatable(el("A")), true);
  assert.equal(isActivatable(el("DIV", "button")), true);
  assert.equal(isActivatable(el("DIV", "link")), false);
  assert.equal(isActivatable(el("INPUT")), false);
  assert.equal(isActivatable(null), false);
  assert.equal(isActivatable({} as EventTarget), false);
});

test("Space matches its binding, and the off-switch leaves it to the browser", () => {
  // " " used to normalise to "" (trimmed away), which still matched but
  // slipped past the single-character check, so turning shortcuts off left
  // Space-to-pause on.
  const { router, fired, press, prevented } = wired([" "]);
  press({ key: " ", code: "Space" });
  assert.deepEqual([fired, prevented()], [[" "], 1]);
  router.setEnabled(false);
  press({ key: " ", code: "Space" });
  assert.deepEqual([fired, prevented()], [[" "], 1], "Space still handled with shortcuts off");
});

test("shouldHandle sees the event, and a refusal leaves the key's default alone", () => {
  // Space-to-pause decided in its handler, after the router had cancelled
  // the default, so Space could not press a focused button anywhere.
  const router = new KeyboardRouter();
  let paused = 0;
  router.register({
    id: "toggle-pause", description: "", keys: " ", group: "Scenes",
    shouldHandle: (e) => !isActivatable(e.target),
    handler: () => paused++
  });
  const dispatch = attachRouter(router);
  const press = (target: unknown) => {
    let prevented = false;
    dispatch({ key: " ", code: "Space", target: target as EventTarget, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  const button = { tagName: "BUTTON", getAttribute: () => null };
  const link = { tagName: "A", getAttribute: () => null };
  const stage = { tagName: "DIV", getAttribute: () => null };
  assert.equal(press(button), false, "a button keeps its Space");
  assert.equal(press(link), false);
  assert.equal(paused, 0);
  assert.equal(press(stage), true, "the stage still pauses");
  assert.equal(paused, 1);
});

test("Settings and Help stay reachable with single-key shortcuts off", () => {
  // Comma and ? are single keys, so the off switch takes them. Ctrl+comma
  // and Ctrl+slash are the way back in to turn it on again.
  const { router, fired, press } = wired([",", "?", "ctrl+,", "ctrl+/"]);
  router.setEnabled(false);
  press({ key: ",", code: "Comma" });
  press({ key: "?", code: "Slash", shiftKey: true });
  press({ key: ",", code: "Comma", ctrlKey: true });
  press({ key: "/", code: "Slash", ctrlKey: true });
  assert.deepEqual(fired, ["ctrl+,", "ctrl+/"]);
});

test("Ctrl+Space pauses with single-key shortcuts off", () => {
  // Space is the pause key and a single character, so the off switch takes
  // it; Ctrl+Space keeps the loop pausable (WCAG 2.2.2).
  const { router, fired, press } = wired([" ", "ctrl+ "]);
  router.setEnabled(false);
  press({ key: " ", code: "Space" });
  press({ key: " ", code: "Space", ctrlKey: true });
  assert.deepEqual(fired, ["ctrl+ "]);
});

test("Shift+F1 and F1 reach the app from a text field, and with single keys off", () => {
  const router = new KeyboardRouter();
  const fired: string[] = [];
  router.register({ id: "keys-here", description: "", keys: "shift+F1", group: "Help", handler: () => fired.push("keys") });
  router.register({ id: "help", description: "", keys: "F1", group: "Help", handler: () => fired.push("help") });
  router.register({ id: "x", description: "", keys: "x", group: "Help", handler: () => fired.push("x") });
  router.setEnabled(false);
  const dispatch = attachRouter(router);
  const input = { tagName: "INPUT" } as unknown as EventTarget;
  dispatch({ key: "F1", code: "F1", shiftKey: true, target: input });
  dispatch({ key: "F1", code: "F1" });
  dispatch({ key: "x", code: "KeyX" });
  assert.deepEqual(fired, ["keys", "help"]);
});

test("Ctrl+number matches by the key, so it works where the number row types symbols", () => {
  const router = new KeyboardRouter();
  let fired = 0;
  router.register({ id: "favorites", description: "", keys: "ctrl+2", group: "Favorites", handler: () => fired++ });
  const dispatch = attachRouter(router);
  dispatch({ key: "2", code: "Digit2", ctrlKey: true });
  // A French keyboard: the 2 key types "é" without Shift.
  dispatch({ key: "é", code: "Digit2", ctrlKey: true });
  assert.equal(fired, 2);
  // The keypad's 2 with Num Lock off is Down Arrow: Ctrl+Down, not Ctrl+2.
  dispatch({ key: "ArrowDown", code: "Numpad2", ctrlKey: true });
  assert.equal(fired, 2);
});

test("Ctrl+number works from a text field: it types nothing", () => {
  const router = new KeyboardRouter();
  let fired = 0;
  router.register({ id: "mapnav", description: "", keys: "ctrl+1", group: "Map", handler: () => fired++ });
  router.register({ id: "letter", description: "", keys: "n", group: "Map", handler: () => fired += 10 });
  const dispatch = attachRouter(router);
  const input = { tagName: "INPUT" } as unknown as EventTarget;
  dispatch({ key: "1", code: "Digit1", ctrlKey: true, target: input });
  dispatch({ key: "n", code: "KeyN", target: input });
  assert.equal(fired, 1);
});
