import { Users } from "lucide-react";
import type { Metadata } from "next";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Person } from "@/components/person";
import { Status } from "@/components/status";
import { requireMember } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { getPeopleToShareWith, getSharing } from "@/lib/sharing-data";
import { getMyToday } from "@/lib/time-data";
import { getSharedToDos } from "@/lib/to-do-data";
import { ToDoHeader } from "../to-do-header";

export const metadata: Metadata = { title: "To-dos shared with me" };

export default async function SharedToDosPage() {
  const profile = await requireMember();
  const [list, { today }, usual, people] = await Promise.all([getSharedToDos(), getMyToday(), getSharing("to_do"), getPeopleToShareWith()]);
  return (
    <>
      <ToDoHeader current="shared" sharing={{ people, hasTeam: profile.role === "employee", initial: usual }} />
      {list.length === 0 ? (
        <EmptyState icon={Users} text="Nobody has shared a to-do with you" />
      ) : (
        <DataTable
          caption="To-dos shared with me"
          columns={[{ label: "To-do", sort: "asc" }, { label: "Person", sort: "asc" }, { label: "Due", sort: "asc" }, { label: "Status", sort: "asc" }]}
          rows={list.map(({ id, title, notes, project, person, due_on, done }) => {
            const overdue = !done && due_on !== null && due_on < today;
            return {
              key: id,
              values: [title, person, due_on, done ? "3" : overdue ? "1" : "2"],
              cells: [
                <div key="title">
                  <span className="font-medium">{title}</span>
                  {project && <span className="block text-xs text-muted-foreground">{project}</span>}
                  {notes && <span className="block whitespace-pre-line text-xs text-muted-foreground">{notes}</span>}
                </div>,
                <Person key="person" name={person}>
                  {person}
                </Person>,
                due_on ? formatDay(due_on) : "No date",
                <Status key="status" tone={done ? "good" : overdue ? "danger" : "neutral"}>
                  {done ? "Done" : overdue ? "Overdue" : "Not done"}
                </Status>,
              ],
            };
          })}
        />
      )}
    </>
  );
}
