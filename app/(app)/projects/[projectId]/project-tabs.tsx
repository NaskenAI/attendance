"use client";

import { usePathname } from "next/navigation";
import { Tabs } from "@/components/tabs";

const tabs = {
  "": "Overview",
  "/meetings": "Meetings",
  "/people": "People",
  "/reports": "Reports",
  "/weekly-reports": "Weekly reports",
  "/files": "Files",
  "/settings": "Settings",
};

/** A layout is not rendered again when its page changes, so the current tab is worked out here. */
export function ProjectTabs({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const pathname = usePathname();
  const home = `/projects/${projectId}`;
  return (
    <Tabs
      label="Project pages"
      tabs={Object.entries(tabs).filter(([path]) => canManage || path !== "/settings").map(([path, label]) => ({
        href: home + path,
        label,
        current: pathname === home + path,
      }))}
    />
  );
}
