import type { Role } from "@/lib/auth";

/** One item in the left panel. The panel picks its icon by address. */
export type MenuItem = {
  href: string;
  label: string;
  /** Other addresses that belong to this section, so it shows as current there too. */
  also?: string[];
  /** People waiting for an answer there. */
  waiting?: number;
};

export type MenuViewer = {
  role: Role;
  waiting: number;
  manages: boolean;
  leads?: string;
  /** How many other projects a tech lead may view. */
  views?: number;
};

/** The first group, for everyone. */
const daily: MenuItem[] = [
  { href: "/", label: "Home" },
  { href: "/work", label: "My work", also: ["/to-dos", "/catch-up"] },
  { href: "/calendar", label: "Calendar", also: ["/timeline"] },
  { href: "/time", label: "My time" },
];

/** The left panel's groups, each shown with a gap before the next. */
export function menuFor({ role, waiting, manages, leads, views = 0 }: MenuViewer): MenuItem[][] {
  if (role === "employee") {
    return [
      [
        ...daily,
        { href: "/my/reports", label: "Weekly reports" },
        { href: "/my/reviews", label: "Reviews" },
        { href: "/knowledge", label: "Knowledge" },
        // A tech lead also runs their own project, and may view others.
        ...(leads
          ? [
              views > 0
                ? { href: "/projects", label: "Projects", also: ["/meetings", "/employees", "/reports"] }
                : { href: `/projects/${leads}`, label: "Manage project", also: ["/meetings", "/employees", "/reports"] },
            ]
          : []),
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
