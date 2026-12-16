import { z } from "zod";

// The SQL function report_period turns each of these into dates, using today in
// each project's own timezone.
export const periods = {
  "this-week": "This week",
  "last-week": "Last week",
  "this-month": "This month",
  "last-month": "Last month",
  "project-start": "Since project start",
  all: "All time",
  custom: "Custom dates",
} as const;

export type Period = keyof typeof periods;

const optionalDate = z.iso.date().optional().catch(undefined);
const periodSchema = z
  .object({
    period: z.enum(Object.keys(periods) as [Period, ...Period[]]).catch("this-month"),
    from: optionalDate,
    to: optionalDate,
  })
  // Dates mean something only with "custom".
  .transform((choice) => (choice.period === "custom" ? choice : { period: choice.period, from: undefined, to: undefined }));

export type PeriodChoice = z.infer<typeof periodSchema>;

/** Reads the period from the address. Anything invalid is ignored. */
export function parsePeriod(params: Record<string, string | string[] | undefined>): PeriodChoice {
  return periodSchema.parse(params);
}
