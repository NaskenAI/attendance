import { Tabs } from "@/components/tabs";

const tabs = [
  { key: "pending", href: "/admins?tab=pending", label: "Pending requests" },
  { key: "requests", href: "/admins/requests", label: "Employee requests" },
  { key: "current", href: "/admins?tab=current", label: "Current admins" },
  { key: "access", href: "/admins/access", label: "Project access" },
  { key: "removed", href: "/admins?tab=removed", label: "Rejected and revoked" },
  { key: "audit", href: "/admins/audit", label: "Audit log" },
] as const;

export function AdminTabs({ current }: { current: (typeof tabs)[number]["key"] }) {
  return (
    <Tabs label="Admin lists" tabs={tabs.map(({ key, href, label }) => ({ href, label, current: key === current }))} />
  );
}
