import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import { emailConfig, sendEmail } from "@/lib/email";
import { digestEmail, reminderEmail, submissionEmail, type DigestPerson, type WaitingEmail } from "@/lib/email-content";
import { claimEmail, getDigestContent, hasSecretKey, queueReportEmails, queueSubmissionEmails, recordEmail } from "@/lib/privileged";

/** Less than the time the job is allowed, so that it always stops between two emails. */
const BUDGET_MS = 200_000;

/** Without CRON_SECRET the daily job cannot run, and nothing else would say so. */
export const isReportEmailReady = () => Boolean(emailConfig() && hasSecretKey() && process.env.CRON_SECRET);

const reason = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

/** The address for links. On Vercel it is the production domain, whatever address the request came to. */
export function appUrl(requestOrigin: string) {
  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return process.env.VERCEL_ENV === "production" && domain ? `https://${domain}` : requestOrigin;
}

/** Sends what is waiting, one at a time. The database decides what may go, and never hands out an email twice. */
async function sendWaiting(url: string, reportId?: string) {
  const started = Date.now();
  const digests = new Map<string, DigestPerson[]>();
  const counts = { sent: 0, failed: 0 };

  async function write(email: WaitingEmail) {
    if (email.kind === "reminder") return reminderEmail(email, { appUrl: url });
    if (email.kind === "submission") return submissionEmail(email, { appUrl: url });
    const key = `${email.project_id} ${email.week_start}`;
    const people = digests.get(key) ?? (await getDigestContent(email.project_id, email.week_start));
    digests.set(key, people);
    return digestEmail(email, people, { appUrl: url });
  }

  while (Date.now() - started < BUDGET_MS) {
    const email = await claimEmail(reportId);
    if (!email) break;
    let content;
    try {
      content = await write(email);
    } catch (error) {
      await recordEmail(email.id, { status: "failed", error: reason(error) });
      counts.failed += 1;
      continue;
    }
    const result = await sendEmail({ to: email.recipient, ...content, key: email.id, tags: [{ name: "recipient", value: email.id }] });
    if (result.sent) {
      await recordEmail(email.id, { status: "sent", sent_at: new Date().toISOString(), resend_id: result.id });
      counts.sent += 1;
      continue;
    }
    // Without a clear "no" it may have gone out, so it stays as "sending" and is not tried again.
    await recordEmail(email.id, { status: result.certain ? "failed" : "sending", error: result.reason });
    counts.failed += 1;
    if (result.limited) break;
  }
  return counts;
}

/** The daily job. Safe to run twice, late, or at the same time as another run. */
export async function sendReportEmails(requestOrigin: string) {
  await queueReportEmails();
  return sendWaiting(appUrl(requestOrigin));
}

/** Emails the admins who asked, after the response has been sent. Never throws: the report is already saved. */
export async function announceSubmission(reportId: string) {
  if (!isReportEmailReady()) return;
  try {
    const url = appUrl((await headers()).get("origin") ?? "");
    if (!(await queueSubmissionEmails(reportId))) return;
    after(() => sendWaiting(url, reportId).catch((error) => console.error("Emails not sent:", reason(error))));
  } catch (error) {
    // No names or addresses in the logs.
    console.error("Emails not queued:", reason(error));
  }
}
