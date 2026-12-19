"use client";

import { CircleHelp } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { IconTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** A "?" button that opens one section of the guide beside the page, with a link to the whole guide. */
export function HelpPanel({ title, address, children }: { title: string; address: string; children: ReactNode }) {
  return (
    <Sheet>
      <IconTip text="How this page works">
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Help for this page">
            <CircleHelp />
          </Button>
        </SheetTrigger>
      </IconTip>
      <SheetContent side="right" className="flex flex-col gap-4 overflow-y-auto p-6 pt-5">
        <SheetTitle className="pr-10 text-base font-medium">{title}</SheetTitle>
        <div className="space-y-3">{children}</div>
        <Link href={address} className="link mt-auto">
          Open the whole guide
        </Link>
      </SheetContent>
    </Sheet>
  );
}
