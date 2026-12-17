import type { ReactNode } from "react";

const dots = {
  good: "bg-primary",
  danger: "bg-destructive",
  warn: "bg-warn",
  neutral: "bg-status-neutral",
};
const words: Partial<Record<StatusTone, string>> = { danger: "text-destructive", warn: "text-warn" };

export type StatusTone = keyof typeof dots;

/** A dot and plain words. The words carry the meaning, so the dot is hidden from screen readers. */
export function Status({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-baseline gap-2 ${words[tone] ?? ""}`}>
      <span aria-hidden="true" className={`size-[7px] shrink-0 -translate-y-px rounded-full ${dots[tone]}`} />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}
