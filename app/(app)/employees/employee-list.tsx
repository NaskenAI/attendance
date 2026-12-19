"use client";

import { useState } from "react";
import { AccessSelect } from "@/app/(app)/managers/access-select";
import { DataTable, RowLink, type Column } from "@/components/data-table";
import { FieldFrame } from "@/components/field";
import { Person } from "@/components/person";
import { Rate, RegisterKey, RegisterStrip } from "@/components/register-mark";
import { Input } from "@/components/ui/input";
import { formatDay } from "@/lib/dates";
import { matchKey } from "@/lib/employee-import";
import type { AccessChoice } from "@/lib/access-levels";
import { byName } from "@/lib/employee-sort";
import { shownName } from "@/lib/person-name";
import type { Register } from "@/lib/register";
import { techLeadHelp } from "@/lib/access-levels";

type Employee = {
  id: string;
  profile_id: string | null;
  full_name: string;
  email: string | null;
  /** Whether any of their records was ever used to sign in. */
  signed_in: boolean | null;
  employee_id: string | null;
  moved_to: string | null;
  left_on: string | null;
  project: { name: string };
};
type Props = {
  employees: Employee[];
  caption: string;
  showProject?: boolean;
  /** Adds everyone's marks at the project's latest meetings. */
  register?: Register;
  /** For the super admin, who sets each person's level as a tech lead of the project: by sign-in account. */
  leads?: { projectId: string; levels: Record<string, AccessChoice> };
  /** On Archived: when each one left. */
  showLeft?: boolean;
  /** A tech lead viewing another project sees names only, with no page for each person. */
  namesOnly?: boolean;
};

/** Searches in the browser, so names never appear in addresses or server logs. */
export function EmployeeList({ employees, caption, showProject, register, leads, showLeft, namesOnly }: Props) {
  const [search, setSearch] = useState("");
  const showRegister = register !== undefined && register.meetings.length > 0;
  const key = matchKey(search);
  // A column nobody has a value in only takes room.
  const ids = employees.some(({ employee_id }) => employee_id);
  const shown = employees
    .filter((employee) => matchKey(employee.full_name).includes(key) || matchKey(employee.employee_id ?? "").includes(key))
    .sort(byName);
  const columns: Column[] = [
    { label: "Name", sort: "asc" },
    ...(ids ? [{ label: "Employee ID", sort: "asc" as const }] : []),
    ...(showProject ? [{ label: "Project", sort: "asc" as const }] : []),
    ...(showLeft ? [{ label: "Last working day", sort: "desc" as const }] : []),
    ...(showRegister
      ? [
          { label: `Last ${register.meetings.length} meetings`, wide: true },
          { label: "Rate", numeric: true, sort: "asc" as const, help: "The share of meetings attended, out of those they were expected at." },
        ]
      : []),
    ...(leads ? [{ label: "Tech lead", help: techLeadHelp, phone: true }] : []),
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="w-full max-w-sm">
          <FieldFrame id="search" label="Search">
            <Input
              id="search"
              type="search"
              autoComplete="off"
              placeholder="Priya or 1024"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </FieldFrame>
        </div>
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {key
            ? `${shown.length} of ${employees.length} shown`
            : `${employees.length} ${employees.length === 1 ? "person" : "people"}`}
        </p>
      </div>
      {showRegister && shown.length > 0 && <RegisterKey />}
      {shown.length > 0 && (
        <DataTable
          caption={caption}
          sorted={0}
          columns={columns}
          rows={shown.map((employee) => {
            const person = register?.people.find(({ id }) => id === employee.id);
            return {
              key: employee.id,
              opens: !namesOnly,
              values: [
                employee.full_name,
                ...(ids ? [employee.employee_id] : []),
                ...(showProject ? [employee.project.name] : []),
                ...(showLeft ? [employee.left_on] : []),
                ...(showRegister ? [null, person?.percent ?? null] : []),
                ...(leads ? [null] : []),
              ],
              cells: [
                <Person key="name" name={employee.full_name}>
                  {namesOnly ? (
                    <span>{shownName({ ...employee, archived: false, moved: employee.moved_to !== null })}</span>
                  ) : (
                    <RowLink href={`/employees/${employee.id}`}>{shownName({ ...employee, archived: false, moved: employee.moved_to !== null })}</RowLink>
                  )}
                  {employee.email && employee.signed_in === false && <span className="block text-xs text-muted-foreground">Not signed in yet</span>}
                </Person>,
                ...(ids ? [employee.employee_id ?? <span key="id" className="text-muted-foreground">None</span>] : []),
                ...(showProject ? [employee.project.name] : []),
                ...(showLeft ? [employee.left_on ? formatDay(employee.left_on) : <span key="left" className="text-muted-foreground">Archived</span>] : []),
                ...(showRegister
                  ? [
                      person ? (
                        // On top of the row's link, so that each mark can say what it is.
                        <div key="marks" className="relative z-1 w-fit">
                          <RegisterStrip meetings={register.meetings} marks={person.marks} />
                        </div>
                      ) : (
                        <span key="marks" className="text-muted-foreground">
                          Not expected at any
                        </span>
                      ),
                      <Rate key="rate" percent={person?.percent ?? null} low={person?.low ?? false} />,
                    ]
                  : []),
                ...(leads
                  ? [
                      employee.profile_id ? (
                        // On top of the row's link, like the marks.
                        <div key="lead" className="relative z-1 w-fit">
                          <AccessSelect
                            profileId={employee.profile_id}
                            projectId={leads.projectId}
                            level={leads.levels[employee.profile_id] ?? "none"}
                            label={`Tech lead: ${employee.full_name}`}
                          />
                        </div>
                      ) : (
                        <span key="lead" className="text-muted-foreground">
                          Not signed in yet
                        </span>
                      ),
                    ]
                  : []),
              ],
            };
          })}
        />
      )}
    </div>
  );
}
