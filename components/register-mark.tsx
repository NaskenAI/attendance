"use client";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { describeMark, type Mark, type RegisterMeeting } from "@/lib/register";

const shapes: Record<Mark, string> = {
  attended: "size-3 rounded-mark bg-primary",
  missed: "size-2.5 rounded-mark border-[1.5px] border-destructive",
  not_expected: "size-1 rounded-full bg-status-neutral",
};

/** One mark in a register. Its meaning is also there as text, so it never depends on sight. */
export function MarkShape({ mark, text }: { mark: Mark; text: string }) {
  return (
    <>
      <span aria-hidden="true" data-mark={mark} className={`block ${shapes[mark]}`} />
      <span className="sr-only">{text}</span>
    </>
  );
}

export function RegisterMark({ meeting, mark }: { meeting: RegisterMeeting; mark: Mark }) {
  const text = describeMark(meeting, mark);
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="relative flex size-6 items-center justify-center">
            <MarkShape mark={mark} text={text} />
          </span>
        </TooltipTrigger>
        <TooltipContent>{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** One person's marks in a row of another table. */
export function RegisterStrip({ meetings, marks }: { meetings: RegisterMeeting[]; marks: Mark[] }) {
  return (
    <ol className="flex">
      {marks.map((mark, index) => (
        <li key={index}>
          <RegisterMark meeting={meetings[index]} mark={mark} />
        </li>
      ))}
    </ol>
  );
}

export function RegisterKey() {
  return <p className="text-xs text-muted-foreground">Filled: attended. Red outline: missed. Dot: not expected.</p>;
}

export function Rate({ percent, low }: { percent: number | null; low: boolean }) {
  if (percent === null) return <span className="text-muted-foreground">None</span>;
  return <span className={low ? "text-destructive" : ""}>{percent}%</span>;
}
