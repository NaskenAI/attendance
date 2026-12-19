"use client";

import { usePathname } from "next/navigation";
import { Tabs } from "@/components/tabs";

const tabs = {
  "": "Overview",
  "/meetings": "Meetings",
  "/people": "People",
  "/work": "Work",
  "/reports": "Reports",
  "/files": "Files",
  "/email": "Email",
  "/settings": "Settings",
};
/** Pages that only people who can change the project may open. */
const forManagers = ["/email", "/settings"];

type Props = {
  projectId: string;
  canManage: boolean;
  /** The Email tab shows only once some email is set up. */
  email: boolean;
  /** Work is for the project's own people: not for a tech lead viewing another project. */
  work?: boolean;
};

/** A layout is not rendered again when its page changes, so the current tab is worked out here. */
export function ProjectTabs({ projectId, canManage, email, work = true }: Props) {
  const pathname = usePathname();
  const home = `/projects/${projectId}`;
  return (
    <Tabs
      label="Project pages"
      tabs={Object.entries(tabs)
        .filter(([path]) => (canManage || !forManagers.includes(path)) && (email || path !== "/email") && (work || path !== "/work"))
        .map(([path, label]) => ({
          href: home + path,
          label,
          current: pathname === home + path || (path !== "" && pathname.startsWith(`${home}${path}/`)),
        }))}
    />
  );
}
