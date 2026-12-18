import { Tabs } from "@/components/tabs";

const tabs = [
  { key: "pending", href: "/managers?tab=pending", label: "Pending requests" },
  { key: "requests", href: "/managers/requests", label: "Employee requests" },
  { key: "current", href: "/managers?tab=current", label: "Current managers" },
  { key: "left", href: "/managers?tab=left", label: "Left" },
  { key: "access", href: "/managers/access", label: "Project access" },
  { key: "removed", href: "/managers?tab=removed", label: "Rejected and revoked" },
  { key: "audit", href: "/managers/audit", label: "Audit log" },
] as const;

export function AdminTabs({ current }: { current: (typeof tabs)[number]["key"] }) {
  return (
    <Tabs label="Manager lists" tabs={tabs.map(({ key, href, label }) => ({ href, label, current: key === current }))} />
  );
}
