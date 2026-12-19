"use client";

import { BarChart3, BookOpen, CalendarDays, ChevronsUpDown, CircleHelp, Clock, FolderKanban, House, Inbox, LayoutGrid, ListChecks, ListTodo, LogOut, Menu, MessageSquarePlus, Settings, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { signOut } from "@/app/auth/actions";
import { Brand } from "@/components/brand";
import { PersonAvatar } from "@/components/person";
import { IconTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { Role } from "@/lib/auth";
import { unreadFor, type Attention } from "@/lib/attention-state";
import { ownGuide } from "@/lib/guide";
import { menuFor } from "@/lib/menu";
import type { Theme } from "@/lib/theme";

const icons: Record<string, LucideIcon> = {
  "/": House,
  "/work": ListChecks,
  "/to-dos": ListTodo,
  "/calendar": CalendarDays,
  "/time": Clock,
  "/my/project": FolderKanban,
  "/knowledge": BookOpen,
  "/projects": LayoutGrid,
  "/employees": Users,
  "/reports": BarChart3,
};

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
  /** An employee's own project's name. */
  project?: string;
  /** The other projects a tech lead may view. */
  views?: { id: string; name: string }[];
  theme: Theme;
  /** Requests with news for their sender, and for the owner, new requests. */
  feedback: { unseen: number; new: number };
};

export function Sidebar(props: Props) {
  return (
    <div className="sticky top-0 hidden h-dvh w-56 shrink-0 border-r md:block">
      <SidebarContent {...props} />
    </div>
  );
}

/** On phones the brand and the menu button sit in the top bar, and the same menu slides in from the side. */
export function MobileMenu(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-1 md:hidden">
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
      <Link href="/" className="min-w-0 rounded-md py-1">
        <Brand />
      </Link>
    </div>
  );
}

const linkClass =
  "group flex min-h-9 items-center gap-3 rounded-md border border-transparent px-2 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-[current=page]:border-border aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-foreground pointer-coarse:min-h-11";

function SidebarContent({ onNavigate, ...props }: Props & { onNavigate?: () => void }) {
  const pathname = usePathname();
  const isWithin = (path: string) => pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
  const owner = props.role === "super_admin";
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      <Link href="/" onClick={onNavigate} className="rounded-md px-2 py-1">
        <Brand />
      </Link>
      <nav aria-label="Main" className="flex-1 space-y-5">
        {menuFor(props).map((items, index) => (
          <ul key={index} className="space-y-0.5">
            {items.map(({ href, label, also = [], waiting, sub = [] }) => {
              const unread = unreadFor(href, props.unread, props.role);
              const Icon = icons[href] ?? FolderKanban;
              return (
                <li key={href}>
                  <Link href={href} onClick={onNavigate} aria-current={[href, ...also].some(isWithin) ? "page" : undefined} className={linkClass}>
                    <Icon aria-hidden="true" className="size-4 shrink-0 group-aria-[current=page]:text-primary" />
                    {label}
                    {waiting ? (
                      <span className="ml-auto font-medium text-warn">
                        {waiting}
                        <span className="sr-only"> waiting for approval</span>
                      </span>
                    ) : unread > 0 ? (
                      <span className="ml-auto text-xs font-medium text-foreground">
                        {unread}
                        <span className="sr-only"> unread</span>
                      </span>
                    ) : null}
                  </Link>
                  {sub.length > 0 && (
                    <ul aria-label="Other projects you can view" className="mt-0.5 ml-6 space-y-0.5">
                      {sub.map((entry) => (
                        <li key={entry.href}>
                          <Link
                            href={entry.href}
                            onClick={onNavigate}
                            aria-current={isWithin(entry.href) ? "page" : undefined}
                            className="flex min-h-8 items-center gap-2 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground pointer-coarse:min-h-11"
                          >
                            <span className="min-w-0 truncate">{entry.label}</span>
                            <span className="ml-auto shrink-0">{entry.note}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
      </nav>
      <ul className="space-y-0.5">
        <li>
          {owner ? (
            <Link href="/feedback/inbox" onClick={onNavigate} aria-current={isWithin("/feedback") ? "page" : undefined} className={linkClass}>
              <Inbox aria-hidden="true" className="size-4 shrink-0 group-aria-[current=page]:text-primary" />
              Feedback
              {props.feedback.new > 0 && (
                <span className="ml-auto font-medium text-warn">
                  {props.feedback.new}
                  <span className="sr-only"> new</span>
                </span>
              )}
            </Link>
          ) : (
            <SendFeedback unseen={props.feedback.unseen} onNavigate={onNavigate} current={isWithin("/feedback")} />
          )}
        </li>
        <li>
          <Link
            href={`/knowledge/guide/${ownGuide({ role: props.role, lead: Boolean(props.leads) })}`}
            onClick={onNavigate}
            aria-current={isWithin("/knowledge/guide") ? "page" : undefined}
            className={linkClass}
          >
            <CircleHelp aria-hidden="true" className="size-4 shrink-0 group-aria-[current=page]:text-primary" />
            Help
          </Link>
        </li>
      </ul>
      <AccountMenu {...props} onNavigate={onNavigate} />
    </div>
  );
}

/** For everyone but the Owner, at the bottom. It brings the page they were on, as a path only. */
function SendFeedback({ unseen, onNavigate, current }: { unseen: number; onNavigate?: () => void; current: boolean }) {
  const pathname = usePathname();
  const from = pathname.startsWith("/feedback") ? "" : `?from=${encodeURIComponent(pathname)}`;
  return (
    <Link href={unseen ? "/feedback" : `/feedback/new${from}`} onClick={onNavigate} aria-current={current ? "page" : undefined} className={linkClass}>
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

function AccountMenu({ role, leads, name, email, onNavigate }: Props & { onNavigate?: () => void }) {
  const [, startTransition] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1 text-left hover:bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:bg-card">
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
        <DropdownMenuItem asChild>
          <Link href="/settings" onClick={onNavigate}>
            <Settings aria-hidden="true" />
            Settings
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
