"use client";

import { BarChart3, BookOpen, CalendarCheck, CalendarDays, CalendarRange, ChevronsUpDown, Clock, Coffee, FileText, FolderKanban, GitPullRequest, Inbox, LayoutGrid, LifeBuoy, ListChecks, ListTodo, Lock, LogOut, Mail, Menu, MessageSquarePlus, ShieldCheck, UserCheck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { signOut } from "@/app/auth/actions";
import { saveTheme } from "@/app/theme/actions";
import { Brand } from "@/components/brand";
import { ClockControl } from "@/components/clock";
import { PersonAvatar } from "@/components/person";
import { IconTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { Role } from "@/lib/auth";
import { unreadFor, type Attention } from "@/lib/attention-state";
import { ownGuide } from "@/lib/guide";
import { themes, type Theme } from "@/lib/theme";

type Item = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Other addresses that belong to this section. */
  also?: string[];
  /** People waiting for an answer there. */
  waiting?: number;
  /** What the count means, for screen readers. */
  counts?: string;
};

/** For everyone, whatever their role. */
const personal: Item[] = [
  { href: "/time", label: "My time", icon: Clock },
  { href: "/to-dos", label: "To-dos", icon: ListTodo },
  { href: "/timeline", label: "Timeline", icon: CalendarRange },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/work", label: "My work", icon: ListChecks },
  { href: "/catch-up", label: "Catch-up", icon: Coffee },
];

type Section = { label?: string; items: Item[] };

function menuFor({ role, waiting, manages, leads, feedback }: Pick<Props, "role" | "waiting" | "manages" | "leads" | "feedback">): Section[] {
  if (role === "employee") {
    const own: Section = {
      items: [
        { href: "/", label: "My project", icon: LayoutGrid, also: ["/my/project"] },
        { href: "/knowledge", label: "Knowledge", icon: BookOpen },
        { href: "/my/attendance", label: "My attendance", icon: CalendarCheck },
        { href: "/my/reports", label: "My reports", icon: FileText },
        ...personal,
        { href: "/my/reviews", label: "Reviews", icon: GitPullRequest },
      ],
    };
    if (!leads) return [own];
    return [
      own,
      {
        label: "Tech lead",
        items: [
          { href: `/projects/${leads}`, label: "Project", icon: FolderKanban, also: ["/meetings"] },
          { href: "/reports", label: "Reports", icon: BarChart3 },
          { href: "/employees", label: "People", icon: Users },
        ],
      },
    ];
  }
  return [
    {
      items: [
        { href: "/", label: "Projects", icon: LayoutGrid, also: ["/projects", "/meetings"] },
        { href: "/knowledge", label: "Knowledge", icon: BookOpen },
        { href: "/reports", label: "Reports", icon: BarChart3 },
        { href: "/employees", label: "People", icon: Users },
        ...(role === "super_admin"
          ? [
              { href: "/managers", label: "Managers", icon: ShieldCheck, waiting },
              { href: "/feedback/inbox", label: "Feedback", icon: Inbox, waiting: feedback.new, counts: "new" },
            ]
          : manages
            ? [{ href: "/managers/requests", label: "Requests", icon: UserCheck, waiting }]
            : []),
        ...personal,
      ],
    },
  ];
}

const roleNames: Partial<Record<Role, string>> = { super_admin: "Owner", admin: "Manager", employee: "Employee" };

type Props = {
  role: Role;
  name: string;
  email: string;
  waiting: number;
  /** Unread items for the viewer, by part of the app. */
  unread: Attention["counts"];
  /** Can change at least one project, so can approve people into it. */
  manages: boolean;
  /** The project this employee is the tech lead of. */
  leads?: string;
  theme: Theme;
  /** Requests with news for their sender, and for the owner, new requests. */
  feedback: { unseen: number; new: number };
};

export function Sidebar(props: Props) {
  return (
    <div className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r md:block">
      <SidebarContent {...props} clock />
    </div>
  );
}

/** On phones the same menu slides in from the side. */
export function MobileBar(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <header className="flex items-center justify-between border-b py-1 pr-2 pl-4 md:hidden">
      <Link href="/" className="rounded-md py-1">
        <Brand />
      </Link>
      <Sheet open={open} onOpenChange={setOpen}>
        <IconTip text="Open the menu to move around the app.">
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu">
              <Menu />
            </Button>
          </SheetTrigger>
        </IconTip>
        <SheetContent>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SidebarContent {...props} onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </header>
  );
}

function SidebarContent({ onNavigate, clock, ...props }: Props & { onNavigate?: () => void; clock?: boolean }) {
  const pathname = usePathname();
  const isWithin = (path: string) => pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-3">
      <Link href="/" onClick={onNavigate} className="rounded-md px-2 py-1">
        <Brand />
      </Link>
      <nav aria-label="Main" className="flex-1 space-y-6">
        {menuFor(props).map(({ label: section, items }) => (
          <div key={section ?? "main"}>
            {section && <p className="px-2 pb-1 text-xs text-muted-foreground">{section}</p>}
            <ul className="space-y-1">
              {items.map(({ href, label, icon: Icon, also = [], waiting, counts = "waiting for approval" }) => (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={[href, ...also].some(isWithin) ? "page" : undefined}
                    className="group flex min-h-9 items-center gap-3 rounded-md border border-transparent px-2 text-muted-foreground hover:text-foreground aria-[current=page]:border-border aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-foreground pointer-coarse:min-h-11"
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0 group-aria-[current=page]:text-primary" />
                    {label}
                    {waiting ? (
                      <span className="ml-auto font-medium text-warn">
                        {waiting}
                        <span className="sr-only"> {counts}</span>
                      </span>
                    ) : unreadFor(href, props.unread, props.role) > 0 ? (
                      <span className="ml-auto text-xs font-medium text-foreground">
                        {unreadFor(href, props.unread, props.role)}
                        <span className="sr-only"> unread</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <SendFeedback unseen={props.feedback.unseen} onNavigate={onNavigate} current={isWithin("/feedback") && pathname !== "/feedback/inbox" && !pathname.startsWith("/feedback/inbox/")} />
      <Link
        href={`/knowledge/guide/${ownGuide({ role: props.role, lead: Boolean(props.leads) })}`}
        onClick={onNavigate}
        className="flex min-h-9 items-center gap-3 rounded-md px-2 text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
      >
        <LifeBuoy aria-hidden="true" className="size-4 shrink-0" />
        How to use this app
      </Link>
      {clock && <ClockControl place="side" />}
      <AccountMenu {...props} onNavigate={onNavigate} />
    </div>
  );
}

/** For everyone, at the bottom. It brings the page they were on, as a path only. */
function SendFeedback({ unseen, onNavigate, current }: { unseen: number; onNavigate?: () => void; current: boolean }) {
  const pathname = usePathname();
  const from = pathname.startsWith("/feedback") ? "" : `?from=${encodeURIComponent(pathname)}`;
  return (
    <Link
      href={unseen ? "/feedback" : `/feedback/new${from}`}
      onClick={onNavigate}
      aria-current={current ? "page" : undefined}
      className="group flex min-h-9 items-center gap-3 rounded-md border border-transparent px-2 text-muted-foreground hover:text-foreground aria-[current=page]:border-border aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-foreground pointer-coarse:min-h-11"
    >
      <MessageSquarePlus aria-hidden="true" className="size-4 shrink-0 group-aria-[current=page]:text-primary" />
      Send feedback
      {unseen > 0 && (
        <span className="ml-auto size-[7px] rounded-full bg-primary">
          <span className="sr-only"> New replies</span>
        </span>
      )}
    </Link>
  );
}

function AccountMenu({ role, leads, name, email, theme, onNavigate }: Props & { onNavigate?: () => void }) {
  const [, startTransition] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1 text-left hover:bg-card data-[state=open]:bg-card">
        <PersonAvatar name={name} className="size-8" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{name}</span>
          <span className="block text-xs text-muted-foreground">{leads ? "Tech lead" : roleNames[role]}</span>
        </span>
        <span className="sr-only">Account menu</span>
        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel className="truncate">{email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel id="theme-label">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          aria-labelledby="theme-label"
          value={theme}
          onValueChange={(next) => {
            const choice = new FormData();
            choice.set("theme", next);
            startTransition(() => saveTheme(choice));
          }}
        >
          {Object.entries(themes).map(([value, label]) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/email-settings" onClick={onNavigate}>
            <Mail aria-hidden="true" />
            Email settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/privacy">
            <Lock aria-hidden="true" />
            Privacy
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => startTransition(() => signOut())}>
          <LogOut aria-hidden="true" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
