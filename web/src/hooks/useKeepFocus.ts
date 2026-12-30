import { useEffect, useRef } from "react";
import type { RefObject } from "react";

/**
 * Keeps the keyboard's place on a screen. When the control that had the focus
 * goes away or is switched off by an edit, the focus moves to the first of
 * `next` that is there, not back to the top of the page. Not on touch screens,
 * where it would open the keyboard.
 */
export function useKeepFocus(root: RefObject<HTMLElement>, next: string[]) {
  const had = useRef(false);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => (had.current = !!root.current?.contains(e.target as Node));
    // A click on something that takes no focus lets go of it on purpose.
    const onDown = () => (had.current = false);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [root]);
  useEffect(() => {
    const now = document.activeElement as HTMLButtonElement | null;
    if (!had.current || !root.current || (now && now !== document.body && !now.disabled)) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    for (const s of next) {
      const el = root.current.querySelector<HTMLElement>(s);
      if (el) return el.focus({ preventScroll: true });
    }
  });
}
