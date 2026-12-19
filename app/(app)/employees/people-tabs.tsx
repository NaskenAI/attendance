import { Tabs } from "@/components/tabs";
import { managesAnything } from "@/lib/access";
import type { Role } from "@/lib/auth";
import { countWaiting } from "@/lib/waiting";

/**
 * People's lists. Managers (the Owner only) and Requests (only while someone waits, for whoever can approve them)
 * still open their own pages; they move in here in the next pull request.
 */
export async function PeopleTabs({ role, current }: { role: Role; current: "employees" | "former" }) {
  const owner = role === "super_admin";
  const [waiting, manages] = await Promise.all([countWaiting(role), managesAnything()]);
  const tabs = [
    { href: "/employees", label: "Employees", current: current === "employees" },
    ...(owner ? [{ href: "/managers", label: "Managers", current: false }] : []),
    ...(waiting > 0 && (owner || manages) ? [{ href: owner ? "/managers?tab=pending" : "/managers/requests", label: `Requests (${waiting})`, current: false }] : []),
    { href: "/employees?show=archived", label: "Former", current: current === "former" },
  ];
  return <Tabs label="People lists" tabs={tabs} />;
}
