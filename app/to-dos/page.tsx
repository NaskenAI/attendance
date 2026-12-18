import { ListTodo } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { ListHint } from "@/components/field";
import { requireMember } from "@/lib/auth";
import { getPeopleToShareWith, getSharing } from "@/lib/sharing-data";
import { getClock, getMyToday } from "@/lib/time-data";
import { getMyToDos } from "@/lib/to-do-data";
import { groupToDos } from "@/lib/to-dos";
import { QuickAdd, ToDoRow } from "./to-do-list";
import { ToDoHeader } from "./to-do-header";

export const metadata: Metadata = { title: "To-dos" };

export default async function ToDosPage() {
  const profile = await requireMember();
  const [list, { today }, { projects }, usual, people] = await Promise.all([
    getMyToDos(), getMyToday(), getClock(), getSharing("to_do"), getPeopleToShareWith(),
  ]);
  const hasTeam = profile.role === "employee";
  return (
    <>
      <ToDoHeader current="mine" sharing={{ people, hasTeam, initial: usual }} />
      <QuickAdd />
      <ListHint id="to-do-done" text="Tick a to-do when it's done. Tick it again to bring it back." />
      {list.length === 0 && <EmptyState icon={ListTodo} text="Nothing to do yet. Add the first one above." />}
      {groupToDos(list, today).map(({ name, items }) => (
        <section key={name} className="space-y-3" aria-label={name}>
          <h2 className="text-base font-medium">
            {name} <span className="font-normal text-muted-foreground">{items.length}</span>
          </h2>
          <ul className="divide-y divide-row-line rounded-lg border bg-card">
            {items.map((toDo) => (
              <ToDoRow key={toDo.id} toDo={toDo} overdue={name === "Overdue"} projects={projects} sharing={{ people, hasTeam, follows: usual.sharing }} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
