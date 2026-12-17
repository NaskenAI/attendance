"use client";

import { cn } from "cn";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PersonAvatar } from "@/components/person";
import { Rate, RegisterKey, RegisterMark } from "@/components/register-mark";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableHead, TableHeader, tablePanelClass, TableRow } from "@/components/ui/table";
import { byName } from "@/lib/employee-sort";
import { shownName } from "@/lib/person-name";
import { monthLabels, type Register as RegisterData } from "@/lib/register";

type Props = {
  register: RegisterData;
  caption: string;
  /** Names open each person's history. */
  link?: boolean;
};

/** People by meetings, like a paper register. Names and rates stay in view while the meetings scroll. */
export function Register({ register, caption, link }: Props) {
  const { meetings, people } = register;
  const [lowestFirst, setLowestFirst] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Where the meetings do not all fit, start at the newest.
  useEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, []);
  const months = monthLabels(meetings);
  // People with no rate have nothing to compare, so they go last.
  const byRate = (a: (typeof people)[number], b: (typeof people)[number]) =>
    (a.percent ?? 101) - (b.percent ?? 101) || byName(a, b);
  const rows = people.toSorted(lowestFirst ? byRate : byName);
  const edge = "sticky z-1 px-3 md:px-4";

  return (
    <div className="w-fit max-w-full space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <RegisterKey />
        {people.length > 1 && (
          <Button variant="outline" aria-pressed={lowestFirst} onClick={() => setLowestFirst(!lowestFirst)}>
            Lowest rate first
          </Button>
        )}
      </div>
      <div
        ref={box}
        role="region"
        aria-label={caption}
        tabIndex={0}
        // "relative" keeps the hidden text of the marks inside, so it cannot widen the page.
        className={cn(tablePanelClass, "relative max-w-full overflow-x-auto")}
      >
        <Table className="border-separate border-spacing-0 [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-row-line">
          <caption className="sr-only">{caption}</caption>
          <TableHeader>
            <TableRow>
              <TableHead className={cn(edge, "left-0 bg-muted align-bottom")}>Name</TableHead>
              {meetings.map(({ day, start_time }, index) => (
                <TableHead
                  key={`${day} ${start_time}`}
                  className="relative h-12 px-1 pb-2 text-center align-bottom text-2xs"
                >
                  {months[index] && <span className="absolute top-2 left-1/2 -translate-x-1/2">{months[index]}</span>}
                  {Number(day.slice(8))}
                </TableHead>
              ))}
              {/* Takes the spare width, so the marks stay together. */}
              <td aria-hidden="true" className="w-full border-b" />
              <TableHead className={cn(edge, "right-0 bg-muted text-right align-bottom")}>Rate</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((person) => (
              <TableRow key={person.id}>
                <th
                  scope="row"
                  className={cn(edge, "left-0 h-11 max-w-32 min-w-28 bg-card py-1 font-normal break-words sm:max-w-64 sm:min-w-48")}
                >
                  <span className="flex items-center gap-2">
                    <PersonAvatar name={person.full_name} className="max-sm:hidden" />
                    <span className="min-w-0">
                      {link ? (
                        <Link
                          href={`/reports/employees/${person.id}`}
                          prefetch={false}
                          className="inline-flex items-center hover:underline pointer-coarse:min-h-11"
                        >
                          {person.full_name}
                        </Link>
                      ) : (
                        person.full_name
                      )}
                      {shownName({ ...person, full_name: "" })}
                    </span>
                  </span>
                </th>
                {person.marks.map((mark, index) => (
                  <td key={index} className="px-1">
                    <RegisterMark meeting={meetings[index]} mark={mark} />
                  </td>
                ))}
                <td aria-hidden="true" />
                <td className={cn(edge, "right-0 bg-card text-right")}>
                  <Rate percent={person.percent} low={person.low} />
                </td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
