"use client";

import { useState } from "react";
import { DataTable, RowLink } from "@/components/data-table";
import { controlClass } from "@/components/field";
import { Rate, RegisterKey, RegisterStrip } from "@/components/register-mark";
import { matchKey } from "@/lib/employee-import";
import { byName, byEmployeeId } from "@/lib/employee-sort";
import type { Register } from "@/lib/register";

type Employee = { id: string; full_name: string; employee_id: string | null; project: { name: string } };
type Props = {
  employees: Employee[];
  caption: string;
  showProject?: boolean;
  /** Adds everyone's marks at the project's latest meetings. */
  register?: Register;
};

/** Searches in the browser, so names never appear in addresses or server logs. */
export function EmployeeList({ employees, caption, showProject, register }: Props) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"name" | "id">("name");
  const showRegister = register !== undefined && register.meetings.length > 0;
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
      {showRegister && shown.length > 0 && <RegisterKey />}
      {shown.length > 0 && (
        <DataTable
          caption={caption}
          columns={[
            { label: "Name" },
            { label: "Employee ID" },
            ...(showProject ? [{ label: "Project" }] : []),
            ...(showRegister ? [{ label: "Rate", numeric: true }, { label: `Last ${register.meetings.length} meetings`, wide: true }] : []),
          ]}
          rows={shown.map((employee) => ({
            key: employee.id,
            opens: true,
            cells: [
              <RowLink key="name" href={`/employees/${employee.id}`}>
                {employee.full_name}
              </RowLink>,
              employee.employee_id ?? <span className="text-muted">None</span>,
              ...(showProject ? [employee.project.name] : []),
              ...(showRegister ? registerCells(register, employee.id) : []),
            ],
          }))}
        />
      )}
    </div>
  );
}

function registerCells({ meetings, people }: Register, employeeId: string) {
  const person = people.find(({ id }) => id === employeeId);
  return [
    <Rate key="rate" percent={person?.percent ?? null} low={person?.low ?? false} />,
    person ? (
      <div key="marks" className="relative z-1 w-fit">
        <RegisterStrip meetings={meetings} marks={person.marks} />
      </div>
    ) : (
      <span key="marks" className="text-muted">
        Not expected at any
      </span>
    ),
  ];
}
