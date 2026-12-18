"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

const popupClass =
  "absolute top-full left-0 z-50 mt-1 w-max max-w-[min(18rem,calc(100vw-2rem))] rounded-md border bg-popover px-2 py-1 text-xs font-normal text-popover-foreground shadow-md";

/** Open on hover and keyboard focus; close on Escape, on leaving, or on a tap elsewhere. */
function useTip() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return { open, setOpen, box };
}

/**
 * A small superscript ⓘ that shows a one-line hint. It opens on hover, on keyboard focus and on a tap, and closes with
 * Escape, a second tap, or a tap elsewhere. The hint stays in the page while closed, so a field can point at it with
 * aria-describedby and screen readers read it when the field is focused.
 */
export function HelpTip({ id, label, text }: { id?: string; label: string; text: string }) {
  const own = useId();
  const hintId = id ?? `${own}-tip`;
  const { open, setOpen, box } = useTip();
  return (
    <span ref={box} className="relative inline-block align-super leading-none" onPointerLeave={(event) => event.pointerType === "mouse" && setOpen(false)}>
      <button
        type="button"
        aria-expanded={open}
        aria-describedby={hintId}
        className="inline-flex size-6 items-center justify-center rounded-full text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-9"
        onPointerEnter={(event) => event.pointerType === "mouse" && setOpen(true)}
        // Only keyboard focus opens it: a tap also focuses the button, and its click does the opening.
        onFocus={(event) => event.currentTarget.matches(":focus-visible") && setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(event) => {
          // A mouse already opened it on hover; a tap or the keyboard toggles it.
          if (event.detail === 0 || (event.nativeEvent as PointerEvent).pointerType !== "mouse") setOpen((was) => !was);
        }}
      >
        <span aria-hidden="true">ⓘ</span>
        {/* Its name comes from text rather than aria-label, so looking a field up by its label finds only the field. */}
        <span className="sr-only">Help for {label}</span>
      </button>
      <span id={hintId} role="tooltip" hidden={!open} className={popupClass}>
        {text}
      </span>
    </span>
  );
}

/**
 * The same hint for a button that has only an icon: it shows on hover, on keyboard focus and on a long press, and
 * closes with Escape. The button keeps its own name for screen readers.
 */
export function IconTip({ text, children }: { text: string; children: ReactNode }) {
  const id = useId();
  const { open, setOpen, box } = useTip();
  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  return (
    <span
      ref={box}
      className="relative inline-flex"
      onPointerEnter={(event) => event.pointerType === "mouse" && setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse") press.current = setTimeout(() => setOpen(true), 400);
      }}
      onPointerUp={() => clearTimeout(press.current)}
      onFocus={(event) => (event.target as HTMLElement).matches(":focus-visible") && setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      <span id={id} role="tooltip" hidden={!open} className={popupClass.replace("left-0", "right-0")}>
        {text}
      </span>
    </span>
  );
}
