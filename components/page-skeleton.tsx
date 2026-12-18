import { Skeleton } from "@/components/ui/skeleton";

/** A table that has not arrived yet. */
export function TableSkeleton() {
  return (
    <div role="status" className="space-y-4 rounded-lg border bg-card p-4">
      <span className="sr-only">Loading…</span>
      {["w-1/3", "w-1/2", "w-2/5", "w-1/2", "w-1/3"].map((width, index) => (
        <Skeleton key={index} className={`h-4 ${width}`} />
      ))}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-6">
      <div aria-hidden="true" className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <TableSkeleton />
    </div>
  );
}

/** One part of a page that has not arrived yet: its heading and two lines. */
export function SectionSkeleton({ title }: { title: string }) {
  return (
    <div role="status" className="space-y-2">
      <span className="sr-only">Loading {title}…</span>
      <p aria-hidden="true" className="text-base font-medium">
        {title}
      </p>
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-1/3" />
    </div>
  );
}
