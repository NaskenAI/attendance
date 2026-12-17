const tones = {
  good: "border-good text-good",
  warn: "border-warn text-warn",
  missed: "border-missed text-missed",
  neutral: "border-line text-muted",
};

export type ChipTone = keyof typeof tones;

/** A short status. The icon and the words carry the meaning, never the colour alone. */
export function StatusChip({ tone, icon, children }: { tone: ChipTone; icon: string; children: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border bg-surface px-2.5 py-0.5 text-sm font-medium whitespace-nowrap ${tones[tone]}`}
    >
      <span aria-hidden="true">{icon}</span>
      {children}
    </span>
  );
}
