"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type Props = { publishes: boolean; managesSections: boolean; toReview: number };

/** Knowledge's other pages, in a small menu beside "New page". "To review" has a count only when something waits. */
export function KnowledgeMenu({ publishes, managesSections, toReview }: Props) {
  const waiting = publishes && toReview > 0;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          More
          {waiting && (
            <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
              {toReview}
              <span className="sr-only"> to review</span>
            </span>
          )}
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href="/knowledge/drafts">My drafts</Link>
        </DropdownMenuItem>
        {managesSections && (
          <DropdownMenuItem asChild>
            <Link href="/knowledge/sections">Sections</Link>
          </DropdownMenuItem>
        )}
        {publishes && (
          <DropdownMenuItem asChild>
            <Link href="/knowledge/review">{waiting ? `To review (${toReview})` : "To review"}</Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
