import type { ReactNode } from "react";

/**
 * Each tone's chip: a light tint of its colour, with text mixed towards the page's text so that it reads at AA
 * contrast in light and dark. The neutral chip uses the muted text colour.
 */
const chips = {
  good: "bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[color-mix(in_srgb,var(--primary)_80%,var(--foreground))]",
  danger: "bg-[color-mix(in_srgb,var(--destructive)_10%,transparent)] text-[color-mix(in_srgb,var(--destructive)_80%,var(--foreground))]",
  warn: "bg-[color-mix(in_srgb,var(--warn)_10%,transparent)] text-[color-mix(in_srgb,var(--warn)_80%,var(--foreground))]",
  neutral: "bg-[color-mix(in_srgb,var(--status-neutral)_14%,transparent)] text-muted-foreground",
};
const dots = { good: "bg-primary", danger: "bg-destructive", warn: "bg-warn", neutral: "bg-status-neutral" };

export type StatusTone = keyof typeof chips;

/** The same statuses always look the same, wherever they show. */
export const statusTones = {
  attended: "good",
  submitted: "good",
  done: "good",
  missed: "danger",
  overdue: "danger",
  blocked: "warn",
  draft: "neutral",
  open: "neutral",
} as const satisfies Record<string, StatusTone>;

/** A status chip: a dot and plain words. The words carry the meaning, so the dot is hidden from screen readers. */
export function Status({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span className={`inline-flex max-w-full items-baseline gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${chips[tone]}`}>
      <span aria-hidden="true" className={`size-1.5 shrink-0 -translate-y-px rounded-full ${dots[tone]}`} />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

/** A named status, such as "overdue", in its usual colour, with its name or other words. */
export function StatusChip({ status, children }: { status: keyof typeof statusTones; children?: ReactNode }) {
  return <Status tone={statusTones[status]}>{children ?? status.charAt(0).toUpperCase() + status.slice(1)}</Status>;
}
