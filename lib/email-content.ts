import type { Summary } from "@/lib/activity";
import { githubInstructions } from "@/lib/github-return";
import { employeeSignInInstructions, signInInstructions } from "@/lib/sign-in-instructions";
import { formatDay, formatWeek } from "@/lib/dates";
import { pullSize, type ReviewRequestEmail } from "@/lib/reviews";
import { reportBoxes, type ReportText, type WeekStatus } from "@/lib/weekly-reports";

/** What claim_email returns. */
export type WaitingEmail = {
  id: string;
  kind: "digest" | "reminder" | "submission";
  recipient: string;
  to_admin: boolean;
  project_id: string;
  project_name: string;
  week_start: string;
  due_on: string;
  report_id: string | null;
  author: string | null;
  late: boolean | null;
};

/** What digest_content returns. The report's own fields are null unless it is submitted. */
export type DigestPerson = { [Key in keyof ReportText]: string | null } & {
  full_name: string;
  status: WeekStatus;
  late: boolean | null;
  report_id: string | null;
  summary: Summary | null;
};

export type EmailContent = { subject: string; text: string; html: string };

/** The light colours in app/globals.css. Email programs cannot read those, and a test compares them. */
export const emailColours = {
  page: "#F7F8FA",
  surface: "#FFFFFF",
  text: "#14181F",
  muted: "#5B6472",
  line: "#E3E6EB",
  accent: "#0F5E6E",
} as const;

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => entities[character]);

/** One line, so that a name cannot look like another part of the email. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

type Block =
  | { heading: string }
  | { text: string }
  /** Something a person wrote. Set in from the edge so it cannot pass for the app's own words. */
  | { label: string; quote: string }
  | { label: string; list: string[] }
  | { link: string; url: string };

function asText(block: Block) {
  if ("heading" in block) return `== ${block.heading} ==`;
  if ("text" in block) return block.text;
  if ("quote" in block) return `${block.label}:\n${block.quote.replace(/^/gm, "  ")}`;
  if ("list" in block) return `${block.label}:\n${block.list.map((item) => `  - ${oneLine(item)}`).join("\n")}`;
  return `${block.link}: ${block.url}`;
}

/** The only place that writes HTML. Every value goes through escapeHtml here. */
function asHtml(block: Block) {
  const label = (text: string) => `<p style="margin:12px 0 0;font-weight:bold">${escapeHtml(text)}</p>`;
  const inset = `margin:4px 0 0;padding-left:12px;border-left:3px solid ${emailColours.line}`;
  if ("heading" in block) return `<h2 style="margin:28px 0 0;font-size:18px">${escapeHtml(block.heading)}</h2>`;
  if ("text" in block) return `<p style="margin:12px 0 0">${escapeHtml(block.text)}</p>`;
  if ("quote" in block) return `${label(block.label)}<p style="${inset};white-space:pre-line">${escapeHtml(block.quote)}</p>`;
  if ("list" in block) {
    const items = block.list.map((item) => `<li>${escapeHtml(oneLine(item))}</li>`).join("");
    return `${label(block.label)}<ul style="margin:4px 0 0;padding-left:20px">${items}</ul>`;
  }
  return `<p style="margin:12px 0 0"><a href="${escapeHtml(block.url)}" style="color:${emailColours.accent}">${escapeHtml(block.link)}</a></p>`;
}

const settingsLink = (appUrl: string): Block => ({ link: "Change your email settings", url: `${appUrl}/settings#notifications` });

function compose(subject: string, blocks: Block[], footer: Block): EmailContent {
  const { page, surface, text, line } = emailColours;
  return {
    subject,
    text: `${[...blocks.map(asText), "--", asText(footer)].join("\n\n")}\n`,
    html: `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:16px;background:${page};color:${text};font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;overflow-wrap:anywhere">
<div style="max-width:600px;margin:0 auto;padding:4px 20px 20px;background:${surface};border:1px solid ${line};border-radius:8px">
${blocks.map(asHtml).join("\n")}
<div style="margin-top:28px;border-top:1px solid ${line};font-size:14px">${asHtml(footer)}</div>
</div>
</body>
</html>
`,
  };
}

type Options = { appUrl: string };

export function digestEmail(email: WaitingEmail, people: DigestPerson[], { appUrl }: Options) {
  const project = oneLine(email.project_name);
  const name = (person: DigestPerson) => oneLine(person.full_name);
  const submitted = people.filter((person) => person.report_id);
  const missing = people.filter((person) => !person.report_id);
  // Colleagues are not told that an admin reopened someone's report.
  const reopened = (person: DigestPerson) => (email.to_admin && person.status === "reopened" ? " (reopened)" : "");
  const list = (label: string, names: string[]): Block => ({
    label: `${label} (${names.length})`,
    list: names.length ? names : ["Nobody"],
  });
  return compose(
    `Weekly reports: ${project}, week of ${formatDay(email.week_start)}`,
    [
      { text: `Weekly reports for ${project}, ${formatWeek(email.week_start)}.` },
      list("Submitted on time", submitted.filter(({ late }) => !late).map(name)),
      list("Late", submitted.filter(({ late }) => late).map(name)),
      list("Missing", missing.map((person) => name(person) + reopened(person))),
      ...submitted.flatMap((person): Block[] => [
        { heading: name(person) },
        ...Object.entries(reportBoxes).map(([key, { label }]) => ({
          label,
          quote: person[key as keyof ReportText]?.trim() || "Nothing written",
        })),
        ...(email.to_admin && person.summary?.bullets.length
          ? [{ label: "GitHub summary, written by AI", list: person.summary.bullets.map(({ text }) => text) }]
          : []),
        {
          link: `Open ${name(person)}'s report`,
          url: `${appUrl}${email.to_admin ? "/reports/weekly" : "/my/project/reports/team"}/${person.report_id}`,
        },
      ]),
    ],
    settingsLink(appUrl),
  );
}

export function reminderEmail(email: WaitingEmail, { appUrl }: Options) {
  const project = oneLine(email.project_name);
  return compose(
    `Reminder: your weekly report for ${project} is due ${formatDay(email.due_on)}`,
    [
      { text: `Your report for ${formatWeek(email.week_start)} has not been submitted yet.` },
      { text: `It is due by the end of ${formatDay(email.due_on)}.` },
      { link: "Write the report", url: `${appUrl}/my/project/reports/${email.week_start}` },
      { text: `A manager turned on reminders for everyone in ${project}. Only a manager can turn them off.` },
    ],
    settingsLink(appUrl),
  );
}

/** Asks someone to connect GitHub. Sent only when a manager presses Send reminder, at most once a day. */
export function githubReminderEmail(projectName: string, { appUrl }: Options) {
  const project = oneLine(projectName);
  return compose(
    "Connect your GitHub account to the attendance app",
    [
      { text: `Your pull requests and reviews in ${project} don't count under your name yet, because your GitHub account isn't connected.` },
      { text: githubInstructions(appUrl) },
      { link: "Open Reviews", url: `${appUrl}/my/project/reviews#github` },
    ],
    { text: `A manager of ${project} sent this reminder.` },
  );
}

/** The morning summary a person asked for: what they still have to do. Only sent when there is something. */
export function morningEmail(todo: { title: string; detail: string; overdue: boolean }[], { appUrl }: Options) {
  const count = todo.length;
  return compose(
    count === 1 ? "1 thing needs you today" : `${count} things need you today`,
    [
      { text: "Here is what you still have to do in the attendance app." },
      { label: "To do", list: todo.slice(0, 20).map((entry) => `${oneLine(entry.title)}: ${oneLine(entry.detail)}`) },
      ...(count > 20 ? [{ text: `And ${count - 20} more.` }] : []),
      { link: "Open the app", url: appUrl },
    ],
    { text: "You get this because you chose Email me a morning summary in Email settings." },
  );
}

/** One a day for each manager or owner, listing the work items newly overdue in their projects. */
export function escalationEmail(items: { id: string; project: string; title: string; assignee: string; due_on: string; days_overdue: number }[], { appUrl }: Options) {
  const count = items.length;
  return compose(
    count === 1 ? "1 work item is overdue" : `${count} work items are overdue`,
    [
      { text: "These were not done or declined by their due date, so they are escalated to you." },
      {
        label: "Overdue",
        list: items.map((item) => `${oneLine(item.project)}: ${oneLine(item.title)}, with ${oneLine(item.assignee)}, due ${formatDay(item.due_on)}`),
      },
      { link: "Open My work", url: `${appUrl}/work` },
    ],
    { text: "You get this because you manage these projects." },
  );
}

export function submissionEmail(email: WaitingEmail, { appUrl }: Options) {
  const author = oneLine(email.author ?? "Someone");
  const project = oneLine(email.project_name);
  return compose(
    `${author} submitted a weekly report for ${project}`,
    [
      { text: `${author} submitted the report for ${formatWeek(email.week_start)}${email.late ? ". It was late." : "."}` },
      { link: "Open the report", url: `${appUrl}/reports/weekly/${email.report_id}` },
    ],
    settingsLink(appUrl),
  );
}

export function reviewRequestEmail(request: ReviewRequestEmail, note: string) {
  const { files_changed, additions, deletions } = request;
  const requester = oneLine(request.requester);
  const title = oneLine(request.title);
  return compose(
    `Review request: ${request.repo}#${request.number} ${title}`,
    [
      { text: `${requester} asks you to review a pull request.` },
      { text: title },
      { text: pullSize({ files_changed, additions, deletions }) },
      ...(note ? [{ label: `Note from ${requester}`, quote: note }] : []),
      { link: "Review on GitHub", url: request.url },
    ],
    { text: `Sent through Attendance. A reply goes to ${requester}.` },
  );
}

/** To the sender, after the owner replies or changes the status. The reply itself stays in the app. */
export function feedbackUpdateEmail(title: string, { appUrl, id }: Options & { id: string }) {
  return compose(
    `Update on your feedback: ${oneLine(title)}`,
    [{ text: `There's an update on "${oneLine(title)}".` }, { link: "Open your request", url: `${appUrl}/feedback/${id}` }],
    { text: "You get this because you sent this request in the attendance app." },
  );
}

/** To each person who must read a required page, when it is published or its rules change. */
export function knowledgeRequiredEmail(title: string, { appUrl, id }: Options & { id: string }) {
  return compose(
    `Required reading: ${oneLine(title)}`,
    [{ text: `Please read "${oneLine(title)}" and confirm at the bottom of the page.` }, { link: "Open the page", url: `${appUrl}/knowledge/${id}` }],
    { text: "You get this because the page is required reading for you." },
  );
}

/** The Owner added someone as a manager. They become one when they sign in with this Google account. */
export function managerInviteEmail(email: string, { appUrl }: Options) {
  return compose(
    "You've been added as a manager in the attendance app",
    [
      { text: "You've been added as a manager in the attendance app." },
      { text: signInInstructions(appUrl, oneLine(email)) },
      { link: "Open the app", url: appUrl },
    ],
    { text: "The invite lasts 30 days. If you weren't expecting it, you can ignore this email." },
  );
}

/** A manager added someone as an employee with this email. */
export function employeeSignInEmail(projectName: string, email: string, { appUrl }: Options) {
  return compose(
    "You've been added to the attendance app",
    [
      { text: `You've been added to ${oneLine(projectName)} in the attendance app.` },
      { text: employeeSignInInstructions(appUrl, oneLine(email)) },
      { link: "Open the app", url: appUrl },
    ],
    { text: `A manager of ${oneLine(projectName)} added you. If you weren't expecting it, you can ignore this email.` },
  );
}
