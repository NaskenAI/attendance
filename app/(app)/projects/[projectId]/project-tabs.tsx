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

/** An employee's own project: their pages, in the order they use them. */
export const ownTabs: [string, string][] = [
  ["/my/project", "Overview"],
  ["/my/project/work", "Work"],
  ["/my/project/reviews", "Reviews"],
  ["/my/project/reports", "Weekly reports"],
  ["/my/project/files", "Files"],
  ["/my/project/calendar", "Calendar"],
];
/** What a tech lead's level adds to their own project's tabs. */
const leadTabs = ["/meetings", "/people", "/reports", "/email", "/settings"] as const;

type Props = {
  projectId: string;
  canManage: boolean;
  /** The Email tab shows only once some email is set up. */
  email: boolean;
  /** Work is for the project's own people: not for a tech lead viewing another project. */
  work?: boolean;
  /** The viewer works on this project: their own tabs, then a tech lead's, if they are one. */
  own?: { lead: boolean };
};

/** A layout is not rendered again when its page changes, so the current tab is worked out here. */
export function ProjectTabs({ projectId, canManage, email, work = true, own }: Props) {
  const pathname = usePathname();
  const home = `/projects/${projectId}`;
  const shown = (path: string) => (canManage || !forManagers.includes(path)) && (email || path !== "/email");
  const list: [string, string][] = own
    ? [...ownTabs, ...(own.lead ? leadTabs.filter(shown).map((path): [string, string] => [home + path, path === "/reports" ? "Project reports" : tabs[path]]) : [])]
    : Object.entries(tabs)
        .filter(([path]) => shown(path) && (work || path !== "/work"))
        .map(([path, label]): [string, string] => [home + path, label]);
  // The overview of either kind is current only on itself; the others also on the pages under them.
  const overviews = [home, "/my/project"];
  return (
    <Tabs
      label="Project pages"
      tabs={list.map(([href, label]) => ({
        href,
        label,
        // On their own project, the managers' overview counts as their Overview.
        current: pathname === href || (!overviews.includes(href) && pathname.startsWith(`${href}/`)) || (Boolean(own) && href === "/my/project" && pathname === home),
      }))}
    />
  );
}
