// Where things that ride on the keyboard rest: the rule behind useKeyboardInset
// (keyboard.tsx). Pure (no react-native), so it runs under `bun test`.

/** What the window says now (HatchKeyboardModule.kt). Never the remembered result of an event. */
export type KeyboardFacts = {
  /** The window's insets have a keyboard in them. */
  shown: boolean;
  /** How far it reaches up from the window's bottom edge, in dp. 0 for a floating keyboard. */
  height: number;
  /** The window has focus (false under a dialog, the shade, or another app). */
  focused: boolean;
  /** A text field in the window has focus. */
  editing: boolean;
};

/** A keyboard nobody is typing into, for this long, in the window in front, is not there. */
export const LEFTOVER_MS = 1000;

type On = {
  height(dp: number): void;
  /** The keyboard went away (it was up in this window). */
  hidden(): void;
  /** The window went on reporting a keyboard with no field to type in: settled, and worth a log line. */
  leftover(facts: KeyboardFacts): void;
};

export class KeyboardRest {
  private height = 0;
  private shown = false;
  private ignored: number | null = null;
  private check: ReturnType<typeof setTimeout> | null = null;

  constructor(private on: On) {}

  report(f: KeyboardFacts): void {
    this.stop();
    if (!f.shown || f.editing || f.height !== this.ignored) this.ignored = null;
    const shown = f.shown && this.ignored === null;
    const height = shown ? f.height : 0;
    if (height !== this.height) this.on.height((this.height = height));
    const left = this.shown && !shown;
    this.shown = shown;
    if (left) this.on.hidden();
    if (height > 0 && f.focused && !f.editing) {
      this.check = setTimeout(() => {
        this.on.leftover(f);
        this.ignored = f.height;
        this.report(f);
      }, LEFTOVER_MS);
    }
  }

  stop(): void {
    if (this.check) clearTimeout(this.check);
    this.check = null;
  }
}
