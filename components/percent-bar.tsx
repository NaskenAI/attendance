/** A thin bar for a percentage that is also written out beside it. */
export function PercentBar({ percent }: { percent: number }) {
  return (
    <div aria-hidden="true" className="h-1 w-full rounded-full bg-border">
      <div className="h-1 rounded-full bg-primary" style={{ width: `${percent}%` }} />
    </div>
  );
}
