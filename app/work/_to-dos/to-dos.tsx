import { ListTodo, Users } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { ListHint } from "@/components/field";
import { Person } from "@/components/person";
import { Status } from "@/components/status";
import { Tabs } from "@/components/tabs";
import { formatDay } from "@/lib/dates";
import { getSharedToDos, getMyToDos } from "@/lib/to-do-data";
import { groupToDos } from "@/lib/to-dos";
import type { Sharing } from "@/lib/sharing";
import { QuickAdd, ToDoRow } from "./to-do-list";

type Props = {
  view: "mine" | "shared";
  /** The address of "Mine": "/to-dos" for an employee, "/work?tab=to-dos" for a manager. Shared is beside it. */
  base: string;
  today: string;
  projects: { id: string; name: string }[];
  sharing: { people: { id: string; name: string }[]; hasTeam: boolean; usual: Sharing };
};

/** The viewer's private to-dos, or the ones others shared with them. */
export async function ToDos({ view, base, today, projects, sharing }: Props) {
  return (
    <div className="space-y-4">
      <Tabs
        label="To-dos"
        look="switch"
        tabs={[
          { href: base, label: "Mine", current: view === "mine" },
          { href: base.includes("?") ? `${base}&view=shared` : `${base}/shared`, label: "Shared with me", current: view === "shared" },
        ]}
      />
      {view === "mine" ? <Mine today={today} projects={projects} sharing={sharing} /> : <Shared today={today} />}
    </div>
  );
}

async function Mine({ today, projects, sharing }: Omit<Props, "view" | "base">) {
  const list = await getMyToDos();
  return (
    <>
      <p className="text-muted-foreground">Your own list. Nobody can add to it, and nobody else sees it unless you share it.</p>
      <QuickAdd />
      <ListHint id="to-do-done" text="Tick a to-do when it's done. Tick it again to bring it back." />
      {list.length === 0 && <EmptyState icon={ListTodo} text="Nothing to do yet. Add the first one above." />}
      {groupToDos(list, today).map(({ name, items }) => (
        <section key={name} className="space-y-3" aria-label={name}>
          <h2 className="text-base font-medium">
            {name} <span className="font-normal text-muted-foreground">{items.length}</span>
          </h2>
          <ul className="divide-y divide-row-line border-y">
            {items.map((toDo) => (
              <ToDoRow key={toDo.id} toDo={toDo} overdue={name === "Overdue"} projects={projects} sharing={{ people: sharing.people, hasTeam: sharing.hasTeam, follows: sharing.usual }} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

async function Shared({ today }: { today: string }) {
  const list = await getSharedToDos();
  if (list.length === 0) return <EmptyState icon={Users} text="Nobody has shared a to-do with you. When someone does, it shows here." />;
  return (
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
  );
}
