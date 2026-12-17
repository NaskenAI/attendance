import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** What stands in for a list with nothing in it: one sentence, and the way to fill it if there is one. */
export function EmptyState({ icon: Icon, text, action }: { icon: LucideIcon; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-4 py-8 text-center">
      <Icon aria-hidden="true" className="size-5 text-muted-foreground" />
      <p>{text}</p>
      {action}
    </div>
  );
}
