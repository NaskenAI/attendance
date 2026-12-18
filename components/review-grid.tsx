"use client";

import { cn } from "cn";
import { useState } from "react";
import { PersonAvatar } from "@/components/person";
import { Table, TableBody, TableHead, TableHeader, tablePanelClass, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { outsideLabel, pairKey, type Reviewer, type ReviewGrid as Grid } from "@/lib/reviews";

/** The same steps in every period, so that two periods can be compared. */
const strengths = [
  { from: 6, fill: "bg-primary" },
  { from: 3, fill: "bg-primary/65" },
  { from: 1, fill: "bg-primary/30" },
];

const kinds = {
  reviews: {
    caption: "Who reviewed whom",
    columns: "reviewers",
    unit: "reviews",
    say: (author: Reviewer, reviewer: Reviewer, count: number) =>
      `${reviewer.name} gave ${author.name} ${count} ${count === 1 ? "review" : "reviews"}`,
  },
  merges: {
    caption: "Who merged whose pull requests",
    columns: "the people who merged",
    unit: "pull requests",
    say: (author: Reviewer, merger: Reviewer, count: number) =>
      author.key === merger.key
        ? `${merger.name} merged ${count} of their own`
        : `${merger.name} merged ${count} ${count === 1 ? "pull request" : "pull requests"} by ${author.name}`,
  },
};
type Kind = keyof typeof kinds;

/** Authors by reviewers or mergers, in the register's language. Names stay in view while the rest scrolls. */
export function ReviewGrid({ grid: { authors, reviewers, counts }, kind = "reviews" }: { grid: Grid; kind?: Kind }) {
  const { caption, columns, unit } = kinds[kind];
  return (
    <div className="w-fit max-w-full space-y-2">
      <p className="text-xs text-muted-foreground">
        Rows are authors, columns are {columns}. Faint: 1 or 2 {unit}. Medium: 3 to 5. Solid: 6 or more.
      </p>
      <div role="region" aria-label={caption} tabIndex={0} className={cn(tablePanelClass, "relative max-w-full overflow-x-auto")}>
        <Table className="border-separate border-spacing-0 [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-row-line">
          <caption className="sr-only">{caption}: authors in rows, {columns} in columns</caption>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-1 bg-muted px-3 align-bottom md:px-4">Author</TableHead>
              {reviewers.map((reviewer) => (
                <TableHead key={reviewer.key} className="w-20 max-w-24 min-w-16 px-1 pb-2 text-center align-bottom text-2xs break-words whitespace-normal">
                  {reviewer.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {authors.map((author) => (
              <TableRow key={author.key}>
                <th scope="row" className="sticky left-0 z-1 h-11 max-w-32 min-w-28 bg-card px-3 py-1 font-normal break-words sm:max-w-64 sm:min-w-48 md:px-4">
                  <span className="flex items-center gap-2">
                    <PersonAvatar name={author.name} className="max-sm:hidden" />
                    <span className="min-w-0">
                      {author.name}
                      {author.outside && <span className="block text-xs text-muted-foreground">{outsideLabel(author)}</span>}
                    </span>
                  </span>
                </th>
                {reviewers.map((reviewer) => (
                  <td key={reviewer.key} className="px-1 text-center">
                    <GridMark kind={kind} author={author} reviewer={reviewer} count={counts.get(pairKey(author, reviewer)) ?? 0} />
                  </td>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function GridMark({ kind, author, reviewer, count }: { kind: Kind; author: Reviewer; reviewer: Reviewer; count: number }) {
  const [open, setOpen] = useState(false);
  if (count === 0) return <span className="sr-only">None</span>;
  const text = kinds[kind].say(author, reviewer, count);
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger
          // A tap opens it too. Without these, pressing would only close it.
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            setOpen(true);
          }}
          className="inline-flex size-6 cursor-default items-center justify-center rounded-md pointer-coarse:size-11"
        >
          <span aria-hidden="true" data-count={count} className={cn("block size-3.5 rounded-mark", strengths.find(({ from }) => count >= from)?.fill)} />
          <span className="sr-only">{text}</span>
        </TooltipTrigger>
        <TooltipContent>{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
