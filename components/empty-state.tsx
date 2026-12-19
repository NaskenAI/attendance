import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type Props = {
  icon: LucideIcon;
  text: string;
  /** The way to fill it, shown as a text button after the sentence. */
  action?: ReactNode;
  /** The large version, only for a page whose whole purpose is empty, such as Knowledge with no sections. */
  whole?: boolean;
};

/** Buttons passed as the action read as text, so the line stays quiet. */
const asText =
  "[&_[data-slot=button]]:inline [&_[data-slot=button]]:min-h-0 [&_[data-slot=button]]:border-0 [&_[data-slot=button]]:bg-transparent [&_[data-slot=button]]:p-0 [&_[data-slot=button]]:font-normal [&_[data-slot=button]]:text-primary [&_[data-slot=button]]:underline [&_[data-slot=button]]:underline-offset-2 [&_[data-slot=button]]:hover:bg-transparent pointer-coarse:[&_[data-slot=button]]:min-h-11 pointer-coarse:[&_[data-slot=button]]:inline-flex";

/** What stands in for a list with nothing in it: one muted line where the content would go, and the way to fill it. */
export function EmptyState({ icon: Icon, text, action, whole }: Props) {
  if (whole) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-4 py-8 text-center">
        <Icon aria-hidden="true" className="size-5 text-muted-foreground" />
        <p>{text}</p>
        {action}
      </div>
    );
  }
  return (
    <div className={`text-muted-foreground ${asText}`}>
      {text}
      {action && (
        <>
          <span aria-hidden="true" className="px-1.5">
            ·
          </span>
          {action}
        </>
      )}
    </div>
  );
}
