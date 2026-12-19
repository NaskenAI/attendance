import type { Role } from "@/lib/auth";

/** One item in the left panel. The panel picks its icon by address. */
export type MenuItem = {
  href: string;
  label: string;
  /** Other addresses that belong to this section, so it shows as current there too. */
  also?: string[];
  /** People waiting for an answer there. */
  waiting?: number;
  /** Smaller entries under it, such as the projects a tech lead may view. */
  sub?: { href: string; label: string; note: string }[];
};

export type MenuViewer = {
  role: Role;
  waiting: number;
  manages: boolean;
  leads?: string;
  /** An employee's own project's name: their second item. */
  project?: string;
  /** The other projects a tech lead may view. */
  views?: { id: string; name: string }[];
};

/** The first group, for everyone. */
const daily: MenuItem[] = [
  { href: "/", label: "Home" },
  { href: "/work", label: "My work", also: ["/to-dos", "/catch-up"] },
  { href: "/calendar", label: "Calendar", also: ["/timeline"] },
  { href: "/time", label: "My time" },
];

/** The left panel's groups, each shown with a gap before the next. */
export function menuFor({ role, waiting, manages, leads, project, views = [] }: MenuViewer): MenuItem[][] {
  if (role === "employee") {
    // Their project is the centre: its tabs hold work, reviews, weekly reports, files and the calendar.
    // Its Work tab is their one place for work, so a work item's or blocker's page is under it too.
    // A tech lead's own project pages are tabs there too, and the projects they may view hang under it.
    const own: MenuItem = {
      href: "/my/project",
      label: project ?? "My project",
      also: ["/calendar", "/work", ...(leads ? [`/projects/${leads}`, "/meetings", "/employees", "/reports"] : [])],
      ...(views.length > 0 && { sub: views.map(({ id, name }) => ({ href: `/projects/${id}`, label: name, note: "View only" })) }),
    };
    return [
      [
        { href: "/", label: "Home" },
        own,
        { href: "/to-dos", label: "My to-dos" },
        { href: "/time", label: "My time" },
        { href: "/knowledge", label: "Knowledge" },
      ],
    ];
  }
  return [
    daily,
    [
      { href: "/projects", label: "Projects", also: ["/meetings"] },
      // Approvals wait under People, for whoever can give them.
      { href: "/employees", label: "People", also: ["/managers"], waiting: role === "super_admin" || manages ? waiting : 0 },
      { href: "/reports", label: "Reports" },
      { href: "/knowledge", label: "Knowledge" },
    ],
  ];
}

/** The links at the bottom, above the account menu. The Owner reads feedback; everyone else sends it. */
export const bottomLabels = (role: Role) => [role === "super_admin" ? "Feedback" : "Send feedback", "Help"];

/** What the account menu holds. */
export const accountLabels = ["Settings", "Sign out"];
