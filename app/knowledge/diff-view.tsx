import { lineDiff } from "@/lib/text-diff";

/** Two texts line by line: added lines marked "Added", removed ones "Removed", in words as well as colour. */
export function DiffView({ before, after, label }: { before: string; after: string; label: string }) {
  const lines = lineDiff(before, after);
  const changed = lines.filter(({ kind }) => kind !== "same").length;
  return (
    <section aria-label={label} className="space-y-2">
      <p className="text-muted-foreground">{changed === 0 ? "No differences in the text." : `${changed} line${changed === 1 ? "" : "s"} changed.`}</p>
      <ol className="overflow-x-auto rounded-md border font-mono text-xs">
        {lines.map((line, index) => (
          <li
            key={index}
            className={`flex gap-2 px-2 py-0.5 whitespace-pre-wrap ${line.kind === "added" ? "bg-primary/10" : line.kind === "removed" ? "bg-destructive/10 line-through decoration-destructive/50" : ""}`}
          >
            <span className="w-16 shrink-0 text-muted-foreground">{line.kind === "added" ? "Added" : line.kind === "removed" ? "Removed" : ""}</span>
            <span className="min-w-0 break-words">{line.text || " "}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
