import { cn } from "cn";
import type { ReactNode } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { initials } from "@/lib/initials";

/** Decoration only: the full name is always beside it. */
export function PersonAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <Avatar aria-hidden="true" className={className}>
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

/** Someone in a list. `children` is their name as shown, such as a link. */
export function Person({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <PersonAvatar name={name} />
      <span className="min-w-0 break-words">{children ?? name}</span>
    </span>
  );
}

export function ProjectMark({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-[26px] shrink-0 items-center justify-center rounded-md border bg-muted text-2xs font-medium text-muted-foreground select-none",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
