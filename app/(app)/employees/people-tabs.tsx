import Link from "next/link";
import { Tabs } from "@/components/tabs";
import { managesAnything } from "@/lib/access";
import type { Role } from "@/lib/auth";
import { countWaitingByKind } from "@/lib/waiting";

export type PeopleList = "employees" | "former" | "managers" | "requests";
/** The lists inside Managers and Requests, which are the Owner's. */
export type OwnerList = "current" | "left" | "access" | "pending" | "requests" | "removed";

/**
 * People's lists: Employees, Managers (the Owner only), Requests (while someone waits, for whoever can approve them)
 * and Former. Under Managers and Requests the Owner chooses again, with a smaller switch.
 */
export async function PeopleTabs({ role, current, list }: { role: Role; current: PeopleList; list?: OwnerList }) {
  const owner = role === "super_admin";
  const [waiting, manages] = await Promise.all([countWaitingByKind(role), managesAnything()]);
  const total = waiting.employees + waiting.managers;
  // The Owner lands on whichever kind of request is waiting.
  const requests = owner && (waiting.managers > 0 || waiting.employees === 0) ? "/managers?tab=pending" : "/managers/requests";
  const tabs = [
    { href: "/employees", label: "Employees", current: current === "employees" },
    ...(owner ? [{ href: "/managers?tab=current", label: "Managers", current: current === "managers" }] : []),
    ...((total > 0 || current === "requests") && (owner || manages)
      ? [{ href: requests, label: total > 0 ? `Requests (${total})` : "Requests", current: current === "requests" }]
      : []),
    { href: "/employees?show=archived", label: "Former", current: current === "former" },
  ];
  const lists =
    owner && current === "managers"
      ? [
          { href: "/managers?tab=current", label: "Current", key: "current" },
          { href: "/managers?tab=left", label: "Left", key: "left" },
          { href: "/managers/access", label: "Project access", key: "access" },
        ]
      : owner && current === "requests"
        ? [
            { href: "/managers?tab=pending", label: `Managers (${waiting.managers})`, key: "pending" },
            { href: "/managers/requests", label: `Employees (${waiting.employees})`, key: "requests" },
            { href: "/managers?tab=removed", label: "Rejected and revoked", key: "removed" },
          ]
        : [];
  return (
    <div className="space-y-3">
      <Tabs label="People lists" tabs={tabs} />
      {lists.length > 0 && (
        <Tabs
          label={current === "managers" ? "Managers to show" : "Requests to show"}
          look="switch"
          tabs={lists.map(({ href, label, key }) => ({ href, label, current: key === list }))}
        />
      )}
      {/* There is a Requests tab only while someone waits, so the Owner always reaches old decisions from here. */}
      {owner && current === "managers" && (
        <p className="text-muted-foreground">
          <Link href="/managers?tab=removed" className="link">
            Rejected and revoked requests
          </Link>
        </p>
      )}
    </div>
  );
}
