import { LayoutGrid } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import type { Role } from "@/lib/auth";

/** In place of any list across projects, when the viewer has none. */
export function NoProjects({ role }: { role: Role }) {
  return role === "super_admin" ? (
    <EmptyState icon={LayoutGrid} text="No projects yet" action={<ButtonLink href="/projects/new">New project</ButtonLink>} />
  ) : (
    <EmptyState icon={LayoutGrid} text="You don't have access to any projects yet. Ask the super admin." />
  );
}
