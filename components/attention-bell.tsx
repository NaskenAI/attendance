"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { hideUntilTomorrow, panelOpened } from "@/app/attention/actions";
import { IconTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { notify } from "@/components/ui/sonner";
import { titleWithCount, type Attention, type NewsEntry, type TodoEntry } from "@/lib/attention-state";
import { formatDateTime } from "@/lib/dates";
import { attentionLearnMore } from "@/lib/tips";

/**
 * The bell at the top of every page, its count, and the "Needs your attention" panel. The panel opens by itself once
 * after each sign-in when there is something in it; after that, only from the bell. The count also goes in the tab title.
 */
export function AttentionBell({ attention, timeZone }: { attention: Attention; timeZone: string }) {
  const [chosen, setChosen] = useState<boolean>();
  const opened = useRef(false);
  const pathname = usePathname();
  const { total, todo, news } = attention;
  // Once per sign-in it opens by itself, except on Home, which shows the same list as "Needs you".
  const open = chosen ?? (attention.open_panel && pathname !== "/");
  const setOpen = (next: boolean) => setChosen(next);

  useEffect(() => {
    if (!attention.open_panel || opened.current) return;
    opened.current = true;
    void panelOpened();
  }, [attention.open_panel]);

  // Next.js sets the title on each page; put the count back in front whenever it changes.
  useEffect(() => {
    const apply = () => {
      const wanted = titleWithCount(document.title, total);
      if (document.title !== wanted) document.title = wanted;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [total, pathname]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <IconTip text="Open what needs your attention: things to do, and what's new.">
        <Button variant="ghost" size="icon" aria-label={total > 0 ? `Needs your attention: ${total}` : "Needs your attention: nothing"} onClick={() => setOpen(true)} className="relative">
          <Bell aria-hidden="true" />
          {total > 0 && (
            <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-primary px-1 text-center text-xs leading-5 font-medium text-primary-foreground">
              {total > 99 ? "99+" : total}
            </span>
          )}
        </Button>
      </IconTip>
      <SheetContent side="right" className="overflow-y-auto">
        <div className="space-y-6 p-4">
          <div className="space-y-1">
            <SheetTitle className="text-xl font-medium">Needs your attention</SheetTitle>
            <SheetDescription>{total > 0 ? "What's waiting for you, and what's new since you last looked." : "Nothing needs you right now."}</SheetDescription>
          </div>
          <section aria-labelledby="attention-todo" className="space-y-2">
            <h2 id="attention-todo" className="text-base font-medium">
              To do
            </h2>
            {todo.length > 0 ? (
              <TodoList todo={todo} onOpen={() => setOpen(false)} />
            ) : (
              <p className="text-muted-foreground">Nothing to do. Things you still have to do, such as reviews and work items, show here.</p>
            )}
          </section>
          <section aria-labelledby="attention-news" className="space-y-2">
            <h2 id="attention-news" className="text-base font-medium">
              New for you
            </h2>
            {news.length > 0 ? (
              <ul className="divide-y rounded-md border">
                {news.map((entry) => (
                  <NewsRow key={entry.key} entry={entry} timeZone={timeZone} onOpen={() => setOpen(false)} />
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nothing new. When someone asks you for something or replies, it shows here.</p>
            )}
          </section>
          <Link href={attentionLearnMore} onClick={() => setOpen(false)} className="link inline-flex min-h-9 items-center">
            Learn more
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The To do list, in the panel and on Home. */
export function TodoList({ todo, onOpen }: { todo: TodoEntry[]; onOpen?: () => void }) {
  return (
    <ul className="divide-y rounded-md border">
      {todo.map((entry) => (
        <TodoRow key={entry.key} entry={entry} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function TodoRow({ entry, onOpen }: { entry: TodoEntry; onOpen?: () => void }) {
  const [pending, start] = useTransition();
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 p-3">
      <Link href={entry.href} onClick={onOpen} className="min-w-0 flex-1 break-words">
        <span className="link">{entry.title}</span>
        <span className={`block text-sm ${entry.overdue ? "font-medium text-destructive" : "text-muted-foreground"}`}>{entry.detail}</span>
      </Link>
      {entry.hideable && (
        <Button
          variant="ghost"
          disabled={pending}
          onClick={() =>
            start(async () => {
              notify((await hideUntilTomorrow(entry.key)).message ?? "Hidden until tomorrow");
            })
          }
        >
          Hide until tomorrow
        </Button>
      )}
    </li>
  );
}

function NewsRow({ entry, timeZone, onOpen }: { entry: NewsEntry; timeZone: string; onOpen: () => void }) {
  return (
    <li className="p-3">
      <Link href={entry.href} onClick={onOpen} className="block break-words">
        <span className="font-semibold">
          <span aria-hidden="true" className="mr-1.5 inline-block size-[7px] rounded-full bg-primary align-middle" />
          <span className="sr-only">Unread: </span>
          <span className="link">{entry.title}</span>
        </span>
        <span className="block text-sm text-muted-foreground">
          {entry.by ? `${entry.by} ${entry.detail}` : entry.detail.charAt(0).toUpperCase() + entry.detail.slice(1)}, {formatDateTime(entry.at, timeZone)}
        </span>
      </Link>
    </li>
  );
}
