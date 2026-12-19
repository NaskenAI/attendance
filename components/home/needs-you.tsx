import { TodoList } from "@/components/attention-bell";
import { HomeSection } from "@/components/home/home-section";
import { getAttention } from "@/lib/attention-data";

/** The bell's To do list in full. It reads the same answer as the bell, so it adds no database call. */
export async function NeedsYou() {
  const { todo } = await getAttention();
  return (
    <HomeSection id="needs-you" title="Needs you" empty={todo.length === 0 ? "Nothing needs you." : null}>
      <TodoList todo={todo} />
    </HomeSection>
  );
}
