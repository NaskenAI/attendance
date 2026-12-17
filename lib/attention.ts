import { formatWeek } from "@/lib/dates";
import type { Register } from "@/lib/register";
import type { GridProject } from "@/lib/weekly-reports";

export type AttentionItem = { key: string; name: string; reason: string; href: string; tone: "danger" | "warn" };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Who needs a word, worst first: low attendance, then missing, late and
 * reopened reports. `weeks` are the ones to look at, newest first. People who
 * have left are not listed.
 */
export function needsAttention(register: Register, reports: GridProject | undefined, weeks: string[]): AttentionItem[] {
  const low = register.people
    .filter((person) => person.low && !person.archived)
    .sort((a, b) => a.percent! - b.percent! || b.expected - a.expected)
    .map(({ id, full_name, percent, attended, expected }) => ({
      key: `${id} low`,
      name: full_name,
      reason: `${percent}% attendance: ${attended} of the last ${plural(expected, "meeting")}`,
      href: `/reports/employees/${id}`,
      tone: "danger" as const,
    }));

  const people = (reports?.employees ?? []).filter((person) => !person.archived);
  const byReport = (["missing", "late", "reopened"] as const).flatMap((status) =>
    people
      .map((person) => ({ person, found: weeks.filter((week) => person.weeks[week]?.status === status) }))
      .filter(({ found }) => found.length > 0)
      .sort((a, b) => b.found.length - a.found.length)
      .map(({ person, found }) => {
        const opens = person.weeks[found[0]].report_id;
        const latest = formatWeek(found[0]);
        return {
          key: `${person.id} ${status}`,
          name: person.full_name,
          reason:
            found.length === 1
              ? `Report ${status} for ${latest}`
              : `${plural(found.length, "report")} ${status}, the latest for ${latest}`,
          href: opens ? `/reports/weekly/${opens}` : `/employees/${person.id}`,
          tone: status === "reopened" ? ("warn" as const) : ("danger" as const),
        };
      }),
  );
  return [...low, ...byReport];
}
