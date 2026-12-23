import "server-only";
import type { Activity, Summary } from "@/lib/activity";
import type { Database, Json } from "@/lib/database.types";
import type { DigestPerson, WaitingEmail } from "@/lib/email-content";
import type { AnswerProblem, DeliveryStatus } from "@/lib/email-record";
import type { SyncedPull } from "@/lib/github";
import type { FeedItem } from "@/lib/ical";
import type { ReviewRequestEmail } from "@/lib/reviews";
import { connect } from "@/lib/database/api";

/**
 * The only file that may act as the server, which may call the functions no
 * person can. It exports a few narrow functions and never the client itself. A test
 * checks which files import it.
 */
const secretClient = () => connect({ role: "service_role" });

export const hasSecretKey = () => Boolean(process.env.DATA_API_SIGNING_KEY);

export type ActivityRun = {
  run: string;
  github_user_id: number;
  from: string;
  until: string;
  repositories: string[];
};

/** Starts an attempt. Check first that the caller may ask for this report. */
export async function beginActivity(reportId: string, retry: boolean): Promise<ActivityRun | "limit" | null> {
  const { data, error, status } = await secretClient().rpc("begin_activity", { p_report_id: reportId, p_retry: retry });
  if (status === 429) return "limit";
  if (error) throw new Error("Could not start collecting", { cause: error });
  return data as ActivityRun | null;
}

async function updateRun(run: string, values: Database["public"]["Tables"]["report_activity"]["Update"]) {
  const { error } = await secretClient().from("report_activity").update(values).eq("run", run);
  if (error) throw new Error("Could not save activity", { cause: error });
}

export const saveActivity = (run: string, activity: Activity) =>
  updateRun(run, {
    status: "collected",
    activity: activity as unknown as Json,
    summary: null,
    collected_at: new Date().toISOString(),
  });

export const saveSummary = (run: string, summary: Summary) => updateRun(run, { summary: summary as unknown as Json });

/** Keeps what an earlier attempt collected. */
export const failActivity = (run: string) => updateRun(run, { status: "failed" });

export async function saveLogin(githubUserId: number, login: string) {
  const { error } = await secretClient()
    .from("github_accounts")
    .update({ login })
    .eq("github_user_id", githubUserId)
    .neq("login", login);
  if (error) throw new Error("Could not save the username", { cause: error });
}

/** Call only with an account GitHub has just confirmed for this signed-in person. */
export async function connectGitHub(profileId: string, account: { id: number; login: string }) {
  const { error, status } = await secretClient().rpc("connect_github", {
    p_profile_id: profileId,
    p_github_user_id: account.id,
    p_login: account.login,
  });
  if (status === 409) return "taken";
  if (error) throw new Error("Could not connect the account", { cause: error });
  return "connected";
}

/** Adds the digests and reminders that are due to the email log. Safe to repeat. */
export async function queueReportEmails() {
  const { error } = await secretClient().rpc("queue_report_emails");
  if (error) throw new Error("Could not work out which emails are due", { cause: error });
}

/** Call only for a report that was just submitted. Returns how many admins asked for an email. */
export async function queueSubmissionEmails(reportId: string) {
  const { data, error } = await secretClient().rpc("queue_submission_emails", { p_report_id: reportId });
  if (error) throw new Error("Could not queue emails", { cause: error });
  return data;
}

/** The next email to send, marked as being sent, or null when there is none or today's limit is reached. */
export async function claimEmail(reportId?: string) {
  const { data, error } = await secretClient().rpc("claim_email", { p_report_id: reportId });
  if (error) throw new Error("Could not read the next email", { cause: error });
  return data as WaitingEmail | null;
}

export async function getDigestContent(projectId: string, weekStart: string) {
  const { data, error } = await secretClient().rpc("digest_content", { p_project_id: projectId, p_week_start: weekStart });
  if (error) throw new Error("Could not load the reports", { cause: error });
  return data as unknown as DigestPerson[];
}

type EmailOutcome = Pick<Database["public"]["Tables"]["email_log"]["Update"], "status" | "sent_at" | "resend_id" | "error">;

export async function recordEmail(id: string, outcome: EmailOutcome) {
  const { error } = await secretClient().from("email_log").update(outcome).eq("id", id);
  if (error) throw new Error("Could not record an email", { cause: error });
}

export type TeamEmail = {
  conversation_id: string;
  email_id: string;
  sender: string;
  project_name: string;
  recipients: { id: string; address: string; token: string }[];
};

/** Records an email to a team before it is sent. Call with the id from the sender's own session. */
export async function beginTeamEmail(senderId: string, projectId: string, subject: string, employeeIds: string[]) {
  const { data, error } = await secretClient().rpc("begin_team_email", {
    p_sender_id: senderId,
    p_project_id: projectId,
    p_subject: subject,
    p_employee_ids: employeeIds,
  });
  if (error?.code === "22023" || error?.code === "42501") return "refused";
  if (error) throw new Error("Could not prepare the email", { cause: error });
  return data as unknown as TeamEmail | { left: number };
}

type Delivery = { status: DeliveryStatus; resendId?: string; messageId?: string };

export async function recordDelivery(recipientId: string, { status, resendId, messageId }: Delivery) {
  const { error } = await secretClient().rpc("record_delivery", {
    p_recipient_id: recipientId,
    p_status: status,
    p_resend_id: resendId,
    p_message_id: messageId,
  });
  if (error) throw new Error("Could not record a delivery", { cause: error });
}

/** The details of an email that reached us. What it says is never passed here. */
export type ReceivedDetails = { id: string; from: string; subject: string; attachmentNames: string[]; messageId?: string };

/** One email to send on, to the admin or to the team member. */
export type Forward = {
  recipient_id: string;
  address: string;
  /** False when it was sent before, is held, or may not be sent on. */
  waiting: boolean;
  to_admin: boolean;
  received_id: string;
  from: string;
  subject: string;
  attachment_names: string[];
  person: string;
  admin: string;
  project_name: string;
  reply_token: string;
  /** Ids of the earlier emails in the receiver's mailbox. The last is the one being answered. */
  thread: string[];
};

/** Whether a reply address is a team member's, an admin's, or not one of ours. */
export async function replyAddressOwner(token: string) {
  const { data, error } = await secretClient().rpc("reply_address_owner", { p_token: token });
  if (error) throw new Error("Could not look up a reply address", { cause: error });
  return data as "person" | "admin" | null;
}

/** Records a team member's reply. Null when the token is not one of ours. */
export async function receiveReply(token: string, email: ReceivedDetails) {
  const { data, error } = await secretClient().rpc("receive_reply", {
    p_token: token,
    p_received_id: email.id,
    p_from: email.from,
    p_subject: email.subject,
    p_attachment_names: email.attachmentNames,
    p_message_id: email.messageId ?? "",
  });
  if (error) throw new Error("Could not record a reply", { cause: error });
  return data as unknown as Forward | null;
}

type Answer = { answers: string[]; problem: AnswerProblem | null };

/** Records an admin's answer. The problem is what was wrong with the email itself; the database checks the rest. */
export async function receiveAnswer(token: string, email: ReceivedDetails, { answers, problem }: Answer) {
  const { data, error } = await secretClient().rpc("receive_answer", {
    p_token: token,
    p_received_id: email.id,
    p_from: email.from,
    p_subject: email.subject,
    p_attachment_names: email.attachmentNames,
    p_message_id: email.messageId ?? "",
    p_answers: answers,
    p_problem: problem ?? undefined,
  });
  if (error) throw new Error("Could not record an answer", { cause: error });
  return data as unknown as Forward | null;
}

/** The next held email, marked as being sent. Null when there is none, or today's limit is reached. */
export async function releaseHeldEmail() {
  const { data, error } = await secretClient().rpc("release_held_email");
  if (error) throw new Error("Could not read the next held email", { cause: error });
  return data as unknown as Forward | null;
}

/** Puts back one that certainly did not leave. */
export async function holdEmail(recipientId: string) {
  const { error } = await secretClient().rpc("hold_email", { p_recipient_id: recipientId });
  if (error) throw new Error("Could not hold an email", { cause: error });
}

/** Records an email an admin copied to the log address. Check first that it really came from them. */
export async function logSentEmail(email: ReceivedDetails, to: string[], answers: string[]) {
  const { data, error } = await secretClient().rpc("log_sent_email", {
    p_from: email.from,
    p_to: to,
    p_subject: email.subject,
    p_attachment_names: email.attachmentNames,
    p_message_id: email.messageId ?? "",
    p_answers: answers,
    p_received_id: email.id,
  });
  if (error) throw new Error("Could not log an email", { cause: error });
  return data;
}

/** What a calendar link shows. Null when the link was replaced or turned off, or its owner has no access now. */
export async function readCalendarFeed(token: string) {
  const { data, error } = await secretClient().rpc("calendar_feed", { p_token: token });
  if (error) throw new Error("Could not read a calendar", { cause: error });
  return data as unknown as FeedItem[] | null;
}

/** Finishes leaving for everyone whose last working day is over, and removes personal details after the owner's number of years. */
export async function finishLeavers() {
  const { data, error } = await secretClient().rpc("finish_leavers");
  if (error) throw new Error("Could not finish leavers", { cause: error });
  return data as { finished: number; erased: number };
}

export type EscalationDigest = {
  profile_id: string;
  email: string;
  name: string;
  items: { id: string; project: string; title: string; assignee: string; creator: string; due_on: string; days_overdue: number }[];
};

/**
 * Records "escalated" once for each newly overdue work item, and says who to tell about which. With email, each
 * digest returned is already counted against today's limit, so a failed send still uses it.
 */
export async function escalateWorkItems(email: boolean) {
  const { data, error } = await secretClient().rpc("escalate_work_items", { p_email: email });
  if (error) throw new Error("Could not escalate work items", { cause: error });
  return data as unknown as EscalationDigest[];
}

/**
 * People whose local morning it is, who asked for a summary and have something to do. Each is claimed in the
 * database before it is returned, within the daily email limit.
 */
export async function morningSummaries(github: boolean) {
  const { data, error } = await secretClient().rpc("morning_summaries", { p_github: github });
  if (error) throw new Error("Could not list the morning summaries", { cause: error });
  return (data ?? []) as unknown as { profile_id: string; email: string; name: string; todo: { title: string; detail: string; overdue: boolean }[] }[];
}

/** Every repository of an active project. */
export async function repositoriesToSync() {
  const { data, error } = await secretClient().rpc("repositories_to_sync");
  if (error) throw new Error("Could not list the repositories", { cause: error });
  return data;
}

/** Starts a sync. Null when one is running, or was tried in the last 15 minutes and `force` is not set. */
export async function beginPullSync(repo: string, force: boolean) {
  const { data, error } = await secretClient().rpc("begin_pull_sync", { p_repo: repo, p_force: force });
  if (error) throw new Error("Could not start a sync", { cause: error });
  return data as { run: string; since: string } | null;
}

/** Starts a sync someone is waiting for. Null when one is running, or it is too soon to ask again. */
export async function beginPullRefresh(repo: string, byButton: boolean) {
  const { data, error } = await secretClient().rpc("begin_pull_refresh", { p_repo: repo, p_by_button: byButton });
  if (error) throw new Error("Could not start a sync", { cause: error });
  return data as { run: string; since: string } | null;
}

export async function savePullRequests(run: string, pulls: SyncedPull[]) {
  const { error } = await secretClient().rpc("save_pull_requests", { p_run: run, p_pulls: pulls });
  if (error) throw new Error("Could not save pull requests", { cause: error });
}

export async function stopPullSync(run: string, status: "failed" | "unreadable") {
  const { error } = await secretClient().rpc("stop_pull_sync", { p_run: run, p_status: status });
  if (error) throw new Error("Could not record a sync", { cause: error });
}

/**
 * Claims the emails for review requests the person just made in the app, within the site's daily limit, and says what
 * to put in them. Null when none of the reviewers has an email address. Call with the id from the requester's own session.
 */
export async function emailReviewRequests(profileId: string, requestIds: string[]) {
  const { data, error } = await secretClient().rpc("email_review_requests", { p_profile_id: profileId, p_request_ids: requestIds });
  if (error) throw new Error("Could not prepare the review emails", { cause: error });
  return data as unknown as ReviewRequestEmail | { problem: "emails"; left: number } | null;
}

/** The emails certainly didn't go out: the requests stay, as ones nobody was emailed about. */
export async function unclaimReviewEmails(requestIds: string[]) {
  const { error } = await secretClient().rpc("unclaim_review_emails", { p_request_ids: requestIds });
  if (error) throw new Error("Could not record the review emails", { cause: error });
}

/** Records the size and type of a file, as the bucket itself reports them. */
export async function confirmUpload(bucket: string, name: string, size: number, type: string) {
  const { error } = await secretClient().rpc("confirm_upload", { p_bucket: bucket, p_name: name, p_size: size, p_type: type });
  if (error) throw new Error("Could not record a file", { cause: error });
}
