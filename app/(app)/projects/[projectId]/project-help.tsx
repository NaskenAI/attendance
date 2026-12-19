"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** The project's "?" follows the tab: a layout is not rendered again when its page changes, so the tab is read here. */
export function ProjectHelp({ projectId, panels }: { projectId: string; panels: Record<string, ReactNode> }) {
  const tab = usePathname().slice(`/projects/${projectId}`.length).split("/")[1] ?? "";
  return panels[tab] ?? panels[""];
}
