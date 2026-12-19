import { PeopleTabs, type OwnerList } from "@/app/(app)/employees/people-tabs";
import type { Role } from "@/lib/auth";

const under: Record<OwnerList, "managers" | "requests"> = {
  current: "managers",
  left: "managers",
  access: "managers",
  pending: "requests",
  requests: "requests",
  removed: "requests",
};

/** The Managers and Requests pages are lists of People. */
export function AdminTabs({ role, current }: { role: Role; current: OwnerList }) {
  return <PeopleTabs role={role} current={under[current]} list={current} />;
}
