import { getPeopleToShareWith, getSharing } from "@/lib/sharing-data";
import { getClock, getMyToday } from "@/lib/time-data";
import { ToDoSharingButton } from "./sharing-button";
import { ToDos } from "./to-dos";

/** The to-dos view: a manager's My work tab, or an employee's own My to-dos page. `base` is the address of "Mine". */
export async function ToDoTab({ view, employee, base }: { view: "mine" | "shared"; employee: boolean; base: string }) {
  const [{ today }, { projects }, usual, people] = await Promise.all([getMyToday(), getClock(), getSharing("to_do"), getPeopleToShareWith()]);
  return <ToDos view={view} base={base} today={today} projects={projects} sharing={{ people, hasTeam: employee, usual: usual.sharing }} />;
}

export async function ToDoSharing({ employee }: { employee: boolean }) {
  const [usual, people] = await Promise.all([getSharing("to_do"), getPeopleToShareWith()]);
  return <ToDoSharingButton people={people} hasTeam={employee} initial={usual} />;
}
