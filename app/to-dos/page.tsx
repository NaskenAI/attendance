import type { Metadata } from "next";
import { ToDosView } from "./to-dos-view";

export const metadata: Metadata = { title: "My to-dos" };

export default function ToDosPage() {
  return <ToDosView view="mine" />;
}
