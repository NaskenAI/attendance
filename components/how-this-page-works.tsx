import { CircleHelp } from "lucide-react";
import Link from "next/link";
import { howTo } from "@/lib/guide";

/** A small link from a main page to the part of the guide that explains it. */
export function HowThisPageWorks({ part }: { part: keyof typeof howTo }) {
  return (
    <Link href={howTo[part]} className="link inline-flex min-h-9 items-center gap-1 text-sm pointer-coarse:min-h-11">
      <CircleHelp aria-hidden="true" className="size-4" />
      How this page works
    </Link>
  );
}
