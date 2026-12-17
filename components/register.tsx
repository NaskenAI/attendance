"use client";

import Link from "next/link";
import { useState } from "react";
import { buttonClass } from "@/components/button-styles";
import { Rate, RegisterKey, RegisterMark } from "@/components/register-mark";
import { byName } from "@/lib/employee-sort";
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
  const months = monthLabels(meetings);
  // People with no rate have nothing to compare, so they go last.
  const byRate = (a: (typeof people)[number], b: (typeof people)[number]) =>
    (a.percent ?? 101) - (b.percent ?? 101) || byName(a, b);
  const rows = people.toSorted(lowestFirst ? byRate : byName);
  const edge = "sticky z-1 bg-surface px-3";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <RegisterKey />
        {people.length > 1 && (
          <button
            type="button"
            aria-pressed={lowestFirst}
            onClick={() => setLowestFirst(!lowestFirst)}
            className={buttonClass("secondary", "small")}
          >
            Lowest rate first
          </button>
        )}
      </div>
      <div
        role="region"
        aria-label={caption}
        tabIndex={0}
        // "relative" keeps the hidden text of the marks inside, so it cannot widen the page.
        className="relative max-w-full overflow-x-auto rounded-lg border border-line bg-surface"
      >
        <table className="w-full border-separate border-spacing-0 text-sm [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr>*]:border-line">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={`left-0 border-b border-line py-2 text-left align-bottom font-normal text-muted ${edge}`}>
                Name
              </th>
              {meetings.map(({ day, start_time }, index) => (
                <th
                  key={`${day} ${start_time}`}
                  scope="col"
                  className="relative h-11 border-b border-line px-1 pb-2 text-center align-bottom text-[11px] font-normal text-muted tabular-nums"
                >
                  {months[index] && <span className="absolute top-1.5 left-1/2 -translate-x-1/2">{months[index]}</span>}
                  {Number(day.slice(8))}
                </th>
              ))}
              {/* Takes the spare width, so the marks stay together. */}
              <td aria-hidden="true" className="w-full border-b border-line" />
              <th scope="col" className={`right-0 border-b border-line py-2 text-right align-bottom font-normal text-muted ${edge}`}>
                Rate
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((person) => (
              <tr key={person.id}>
                <th scope="row" className={`left-0 max-w-36 min-w-28 py-2.5 text-left font-normal break-words sm:max-w-64 sm:min-w-44 ${edge}`}>
                  {link ? (
                    <Link href={`/reports/employees/${person.id}`} prefetch={false} className="text-accent underline">
                      {person.full_name}
                    </Link>
                  ) : (
                    person.full_name
                  )}
                  {person.archived && " (archived)"}
                </th>
                {person.marks.map((mark, index) => (
                  <td key={index} className="px-1">
                    <RegisterMark meeting={meetings[index]} mark={mark} />
                  </td>
                ))}
                <td aria-hidden="true" />
                <td className={`right-0 text-right ${edge}`}>
                  <Rate percent={person.percent} low={person.low} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
