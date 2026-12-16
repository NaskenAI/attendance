"use client";

import Link from "next/link";
import { useState } from "react";
import { controlClass } from "@/components/field";
import { matchKey } from "@/lib/employee-import";
import { byName, byEmployeeId } from "@/lib/employee-sort";

type Employee = { id: string; full_name: string; employee_id: string | null };

/** Searches in the browser, so names never appear in addresses or server logs. */
export function EmployeeList({ employees }: { employees: Employee[] }) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"name" | "id">("name");
  const key = matchKey(search);
  const shown = employees
    .filter((employee) => matchKey(employee.full_name).includes(key) || matchKey(employee.employee_id ?? "").includes(key))
    .sort(sort === "name" ? byName : byEmployeeId);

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
            placeholder="Name or employee ID"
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
            <option value="id">Employee ID</option>
          </select>
        </div>
      </div>
      <p aria-live="polite" className="text-sm text-muted">
        {key ? `${shown.length} of ${employees.length} shown` : `${employees.length} ${employees.length === 1 ? "employee" : "employees"}`}
      </p>
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface empty:hidden">
        {shown.map((employee) => (
          <li key={employee.id}>
            <Link
              href={`/employees/${employee.id}`}
              prefetch={false}
              className="flex min-h-12 items-center justify-between gap-4 px-4 py-2"
            >
              <span className="min-w-0 break-words text-accent underline">{employee.full_name}</span>
              <span className="max-w-[45%] shrink-0 text-right text-sm break-words text-muted">
                {employee.employee_id ?? <span className="sr-only">No employee ID</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
