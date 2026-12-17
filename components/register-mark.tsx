import { describeMark, type Mark, type RegisterMeeting } from "@/lib/register";

const shapes: Record<Mark, string> = {
  attended: "size-3 rounded-[2px] bg-accent",
  missed: "size-2.5 rounded-[2px] border-[1.5px] border-danger",
  not_expected: "size-1 rounded-full bg-muted",
};

/** One mark in a register. Its meaning is also there as text, so it never depends on sight. */
export function RegisterMark({ meeting, mark }: { meeting: RegisterMeeting; mark: Mark }) {
  const text = describeMark(meeting, mark);
  return (
    <span title={text} className="relative flex size-5 items-center justify-center">
      <span aria-hidden="true" className={shapes[mark]} />
      <span className="sr-only">{text}</span>
    </span>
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
  return <p className="text-sm text-muted">Filled: attended. Red outline: missed. Dot: not expected.</p>;
}

export function Rate({ percent, low }: { percent: number | null; low: boolean }) {
  if (percent === null) return <span className="text-muted">None</span>;
  return <span className={`tabular-nums ${low ? "text-danger" : ""}`}>{percent}%</span>;
}
