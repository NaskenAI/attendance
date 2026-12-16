"use client";

import Link from "next/link";
import { useState } from "react";
import { controlClass } from "@/components/field";
import { matchKey } from "@/lib/student-import";

type Student = { id: string; full_name: string; roll_number: string | null };

// "numeric" puts roll number 2 before 10.
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const byName = (a: Student, b: Student) => collator.compare(a.full_name, b.full_name);
const byRoll = (a: Student, b: Student) =>
  Number(a.roll_number === null) - Number(b.roll_number === null) ||
  collator.compare(a.roll_number ?? "", b.roll_number ?? "") ||
  byName(a, b);

/** Searches in the browser, so names never appear in addresses or server logs. */
export function StudentList({ students }: { students: Student[] }) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"name" | "roll">("name");
  const key = matchKey(search);
  const shown = students
    .filter((student) => matchKey(student.full_name).includes(key) || matchKey(student.roll_number ?? "").includes(key))
    .sort(sort === "name" ? byName : byRoll);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div>
          <label htmlFor="search" className="font-medium">
            Search
          </label>
          <input
            id="search"
            type="search"
            autoComplete="off"
            placeholder="Name or roll number"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`mt-1 ${controlClass}`}
          />
        </div>
        <div>
          <label htmlFor="sort" className="font-medium">
            Sort by
          </label>
          <select
            id="sort"
            value={sort}
            onChange={(event) => setSort(event.target.value as typeof sort)}
            className={`mt-1 ${controlClass}`}
          >
            <option value="name">Name</option>
            <option value="roll">Roll number</option>
          </select>
        </div>
      </div>
      <p aria-live="polite" className="text-sm text-muted">
        {key ? `${shown.length} of ${students.length} shown` : `${students.length} ${students.length === 1 ? "student" : "students"}`}
      </p>
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface empty:hidden">
        {shown.map((student) => (
          <li key={student.id}>
            <Link
              href={`/students/${student.id}`}
              prefetch={false}
              className="flex min-h-12 items-center justify-between gap-4 px-4 py-2"
            >
              <span className="min-w-0 break-words text-accent underline">{student.full_name}</span>
              <span className="max-w-[45%] shrink-0 text-right text-sm break-words text-muted">
                {student.roll_number ?? <span className="sr-only">No roll number</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
