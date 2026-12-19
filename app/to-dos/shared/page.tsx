import type { Metadata } from "next";
import { ToDosView } from "../to-dos-view";

export const metadata: Metadata = { title: "To-dos shared with me" };

export default function SharedToDosPage() {
  return <ToDosView view="shared" />;
}
