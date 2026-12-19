import type { Role } from "@/lib/auth";

/** Who a guide page is for. Each person sees the pages for their role and below. */
export type GuideLevel = "everyone" | "employee" | "lead" | "manager" | "owner";
const rank: Record<GuideLevel, number> = { everyone: 0, employee: 1, lead: 2, manager: 3, owner: 4 };

export const guidePages = [
  { slug: "getting-started", title: "Getting started", level: "everyone", file: "getting-started.md" },
  { slug: "employees", title: "For employees", level: "employee", file: "employees.md" },
  { slug: "tech-leads", title: "For tech leads", level: "lead", file: "tech-leads.md" },
  { slug: "managers", title: "For managers", level: "manager", file: "managers.md" },
  { slug: "owner", title: "For the Owner", level: "owner", file: "owner.md" },
] as const satisfies readonly { slug: string; title: string; level: GuideLevel; file: string }[];
export type GuideSlug = (typeof guidePages)[number]["slug"];

export type GuideViewer = { role: Role; lead: boolean };

export function guideLevel({ role, lead }: GuideViewer): GuideLevel {
  if (role === "super_admin") return "owner";
  if (role === "admin") return "manager";
  return lead ? "lead" : "employee";
}

export const canReadGuide = (slug: string, viewer: GuideViewer) => {
  const page = guidePages.find((one) => one.slug === slug);
  return Boolean(page && rank[page.level] <= rank[guideLevel(viewer)]);
};

export const guideFor = (viewer: GuideViewer) => guidePages.filter(({ level }) => rank[level] <= rank[guideLevel(viewer)]);

/** The page "How to use this app" opens: the one for the viewer's own role. */
export function ownGuide(viewer: GuideViewer): GuideSlug {
  return ({ everyone: "getting-started", employee: "employees", lead: "tech-leads", manager: "managers", owner: "owner" } as const)[guideLevel(viewer)];
}

/** The guide section each page's "?" button opens, by page. Tested to point at real headings. */
export const howTo = {
  home: "/knowledge/guide/getting-started#home",
  work: "/knowledge/guide/employees#create-a-work-item-and-assign-it",
  calendar: "/knowledge/guide/employees#to-dos-team-day-and-calendar-sharing",
  toDos: "/knowledge/guide/employees#to-dos-team-day-and-calendar-sharing",
  myTime: "/knowledge/guide/employees#your-time-is-private",
  settings: "/knowledge/guide/getting-started#set-your-time-zone",
  myAttendance: "/knowledge/guide/employees#see-your-attendance",
  myReports: "/knowledge/guide/employees#write-and-submit-a-weekly-report",
  myReviews: "/knowledge/guide/employees#review-requests",
  myProject: "/knowledge/guide/employees#your-project",
  knowledge: "/knowledge/guide/employees#read-knowledge-and-confirm-required-pages",
  sendFeedback: "/knowledge/guide/employees#send-feedback",
  feedbackInbox: "/knowledge/guide/owner#the-feedback-inbox",
  projects: "/knowledge/guide/managers#where-things-are",
  leadProject: "/knowledge/guide/tech-leads#what-you-can-see",
  projectSettings: "/knowledge/guide/managers#project-settings",
  projectWork: "/knowledge/guide/managers#the-work-tab",
  projectReviews: "/knowledge/guide/managers#reviews",
  people: "/knowledge/guide/managers#add-people",
  managers: "/knowledge/guide/owner#managers",
  reports: "/knowledge/guide/managers#reports-and-exports",
} as const;
export type HelpPart = keyof typeof howTo;
