import { useEffect, useRef, useState } from "react";
import type { Outcome } from "../lib/layerEdits";

interface NameFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  value: string;
  /** Called while typing. The field keeps showing what was typed, whether or not it could be used. */
  onType: (text: string) => Outcome | void;
  /** The person is done with the field. */
  onDone?: () => void;
  /** Focus and select everything when this turns true. */
  grab?: boolean;
  onGrabbed?: () => void;
}

/**
 * A name that changes everywhere as it is typed. When what was typed can't be
 * used, or on Escape, the name it had before comes back.
 */
export default function NameField({ value, onType, onDone, grab, onGrabbed, onKeyDown, ...rest }: NameFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const before = useRef(value);
  const refused = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!grab || !ref.current) return;
    ref.current.focus({ preventScroll: true });
    ref.current.select();
    ref.current.scrollIntoView({ block: "nearest" });
    onGrabbed?.();
  }, [grab, onGrabbed]);
  const finish = (undo: boolean) => {
    if (draft === null) return;
    if (undo || refused.current) onType(before.current);
    refused.current = false;
    setDraft(null);
  };
  return (
    <input
      spellCheck={false}
      autoComplete="off"
      {...rest}
      ref={ref}
      // Every letter is already in the document, so Undo is the app's (see App.tsx).
      data-live
      value={draft ?? value}
      onChange={(e) => {
        if (draft === null) before.current = value;
        setDraft(e.target.value);
        refused.current = !e.target.value.trim() || !!onType(e.target.value)?.refused;
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) setDraft(null);
        else if (e.key === "Escape") finish(true);
        else if (["Enter", "Tab", "ArrowUp", "ArrowDown"].includes(e.key)) finish(false);
        onKeyDown?.(e);
      }}
      onBlur={() => {
        finish(false);
        onDone?.();
      }}
    />
  );
}
