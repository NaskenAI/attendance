import type { Sharing } from "@/lib/sharing";

export type ToDo = {
  id: string;
  title: string;
  notes: string | null;
  due_on: string | null;
  project_id: string | null;
  project: string | null;
  done: boolean;
  sharing: Sharing | null;
  shared_with: string[];
};
export type SharedToDo = Omit<ToDo, "project_id" | "sharing" | "shared_with"> & { person: string };

/** To-dos under their headings, without the empty ones. `today` is the viewer's own day. */
export function groupToDos<T extends Pick<ToDo, "done" | "due_on">>(list: T[], today: string) {
  const open = list.filter(({ done }) => !done);
  return [
    { name: "Overdue", items: open.filter(({ due_on }) => due_on !== null && due_on < today) },
    { name: "Today", items: open.filter(({ due_on }) => due_on === today) },
    { name: "Upcoming", items: open.filter(({ due_on }) => due_on !== null && due_on > today) },
    { name: "No date", items: open.filter(({ due_on }) => due_on === null) },
    { name: "Done", items: list.filter(({ done }) => done) },
  ].filter(({ items }) => items.length > 0);
}
