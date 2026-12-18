"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { knowledgeRequiredEmail } from "@/lib/email-content";
import { readFields, type FormState } from "@/lib/forms";
import { appUrl, isReportEmailReady } from "@/lib/report-emails";
import { requestOrigin } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";

const tryAgain = "Not saved. Reload the page and try again.";
const uuid = z.uuid();
const title = z.string().trim().min(1, "Give it a title").max(150, "Use 150 characters or fewer");
const body = z.string().max(100000, "Use 100,000 characters or fewer");
const note = z.string().trim().max(500, "Use 500 characters or fewer");
const change = z.enum(["small_fix", "rules_changed"], "Choose small fix or changed the rules");

function refresh() {
  revalidatePath("/knowledge", "layout");
}

/** After a required page is published or its rules change: one email to each person who must read it. */
async function tellReaders(pageId: string) {
  if (!isReportEmailReady()) return;
  const supabase = await createClient();
  const { data } = await supabase.rpc("claim_knowledge_emails", { p_page_id: pageId });
  const people = (data ?? []) as { id: string; email: string }[];
  if (people.length === 0) return;
  const { data: page } = await supabase.from("knowledge_pages").select("title, rules_version").eq("id", pageId).single();
  const content = knowledgeRequiredEmail(page?.title ?? "A page", { appUrl: appUrl(await requestOrigin()), id: pageId });
  for (const person of people) {
    await sendEmail({ to: person.email, ...content, key: `knowledge-${pageId}-${page?.rules_version}-${person.id}` });
  }
}

export type SectionState = FormState<"title">;
export async function saveSection(id: string | null, _previous: SectionState, formData: FormData): Promise<SectionState> {
  await requireMember();
  const values = readFields(formData, ["title"]);
  const parsed = z.string().trim().min(1, "Give it a name").max(80, "Use 80 characters or fewer").safeParse(values.title);
  if (!parsed.success) return { values, errors: { title: z.flattenError(parsed.error).formErrors } };
  const { error } = await (await createClient()).rpc("save_knowledge_section", { p_section_id: id ? uuid.parse(id) : (null as never), p_title: parsed.data });
  if (error) return { values, message: tryAgain };
  refresh();
  return {};
}

export async function changeSection(id: string, action: "up" | "down" | "archive" | "restore") {
  await requireMember();
  const supabase = await createClient();
  const section = uuid.parse(id);
  const { error } =
    action === "up" || action === "down"
      ? await supabase.rpc("move_knowledge_section", { p_section_id: section, p_step: action === "up" ? -1 : 1 })
      : await supabase.rpc("set_knowledge_section_archived", { p_section_id: section, p_archived: action === "archive" });
  refresh();
  return { message: error ? tryAgain : undefined };
}

export type PageState = FormState<"title" | "body" | "section_id" | "project_id" | "change" | "note">;

/** A new page. People who publish there publish it; anyone else saves a draft to send for review. */
export async function writePage(publish: boolean, _previous: PageState, formData: FormData): Promise<PageState> {
  await requireMember();
  const values = readFields(formData, ["title", "body", "section_id", "project_id", "note"]);
  const parsed = z
    .object({ title, body, section_id: uuid.or(z.literal("")).refine(Boolean, "Choose a section"), project_id: uuid.or(z.literal("")), note })
    .safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { section_id, project_id } = parsed.data;
  const supabase = await createClient();
  if (publish) {
    const { data, error } = await supabase.rpc("create_knowledge_page", {
      p_section_id: section_id, p_project_id: (project_id || null) as never, p_title: parsed.data.title, p_body: parsed.data.body,
    });
    if (error?.code === "42501") return { values, message: "You can't publish there. Save it as a draft instead." };
    if (error) return { values, message: tryAgain };
    refresh();
    redirect(`/knowledge/${data}?saved=1`);
  }
  const { data, error } = await supabase.rpc("save_knowledge_draft", {
    p_draft_id: null as never, p_page_id: null as never, p_section_id: section_id, p_project_id: (project_id || null) as never,
    p_title: parsed.data.title, p_body: parsed.data.body, p_note: parsed.data.note,
  });
  if (error) return { values, message: tryAgain };
  refresh();
  redirect(`/knowledge/drafts/${data}?saved=1`);
}

/** An edit by someone who publishes there, or a suggestion by anyone else. */
export async function editPage(pageId: string, base: number, publish: boolean, answerId: string | null, _previous: PageState, formData: FormData): Promise<PageState> {
  await requireMember();
  const values = readFields(formData, ["title", "body", "change", "note"]);
  const parsed = z.object({ title, body, change: publish ? change : z.string(), note }).safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const supabase = await createClient();
  const page = uuid.parse(pageId);
  if (publish) {
    const { error } = await supabase.rpc("edit_knowledge_page", {
      p_page_id: page, p_title: parsed.data.title, p_body: parsed.data.body, p_change: parsed.data.change, p_note: parsed.data.note,
      p_base: base, p_answer: (answerId ? uuid.parse(answerId) : null) as never,
    });
    if (error?.code === "PT409") return { values, message: "Someone changed this page since you opened it. Copy your text, reload, and edit again." };
    if (error) return { values, message: tryAgain };
    if (parsed.data.change === "rules_changed") await tellReaders(page);
    refresh();
    redirect(`/knowledge/${page}?saved=1`);
  }
  const { data, error } = await supabase.rpc("save_knowledge_draft", {
    p_draft_id: null as never, p_page_id: page, p_section_id: null as never, p_project_id: null as never,
    p_title: parsed.data.title, p_body: parsed.data.body, p_note: parsed.data.note,
  });
  if (error) return { values, message: tryAgain };
  refresh();
  redirect(`/knowledge/drafts/${data}?saved=1`);
}

export type DraftState = FormState<"title" | "body" | "note" | "section_id">;
export async function updateDraft(draftId: string, _previous: DraftState, formData: FormData): Promise<DraftState> {
  await requireMember();
  const values = readFields(formData, ["title", "body", "note", "section_id"]);
  const parsed = z.object({ title, body, note, section_id: uuid.or(z.literal("")) }).safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { error } = await (await createClient()).rpc("save_knowledge_draft", {
    p_draft_id: uuid.parse(draftId), p_page_id: null as never, p_section_id: (parsed.data.section_id || null) as never, p_project_id: null as never,
    p_title: parsed.data.title, p_body: parsed.data.body, p_note: parsed.data.note,
  });
  if (error) return { values, message: tryAgain };
  refresh();
  redirect(`/knowledge/drafts/${draftId}?saved=1`);
}

export async function submitDraft(draftId: string) {
  await requireMember();
  const { error } = await (await createClient()).rpc("submit_knowledge_draft", { p_draft_id: uuid.parse(draftId) });
  refresh();
  return { message: error ? tryAgain : undefined };
}

export type ReviewState = FormState<"note" | "change" | "anyway">;
const changedSince = "The page changed since this suggestion was written. Compare the versions, then tick Publish anyway to publish it.";
export async function reviewDraft(draftId: string, decision: "publish" | "changes" | "decline", _previous: ReviewState, formData: FormData): Promise<ReviewState> {
  await requireMember();
  const values = readFields(formData, ["note", "change", "anyway"]);
  const parsed = z
    .object({ note: z.string().trim().max(1000, "Use 1,000 characters or fewer"), change: change.or(z.literal("")) })
    .refine(({ note: text }) => decision === "publish" || text, { path: ["note"], message: decision === "decline" ? "Say why it's declined" : "Say what to change" })
    .safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const { data, error } = await (await createClient()).rpc("review_knowledge_draft", {
    p_draft_id: uuid.parse(draftId), p_decision: decision, p_note: parsed.data.note, p_change: parsed.data.change || "small_fix",
    p_anyway: values.anyway === "on",
  });
  if (error?.code === "PT409") return { values, message: changedSince };
  if (error) return { values, message: tryAgain };
  if (decision === "publish" && data && parsed.data.change === "rules_changed") await tellReaders(data);
  refresh();
  if (decision === "publish" && data) redirect(`/knowledge/${data}?saved=1`);
  return {};
}

export async function restoreVersion(pageId: string, number: number, kind: "small_fix" | "rules_changed") {
  await requireMember();
  const page = uuid.parse(pageId);
  const { error } = await (await createClient()).rpc("restore_knowledge_version", { p_page_id: page, p_number: number, p_change: change.parse(kind) });
  if (error) return { message: tryAgain };
  if (kind === "rules_changed") await tellReaders(page);
  refresh();
  redirect(`/knowledge/${page}?restored=${number}`);
}

export async function changePage(pageId: string, action: "up" | "down" | "archive" | "restore" | "confirm" | "accept", answerId?: string) {
  await requireMember();
  const supabase = await createClient();
  const page = uuid.parse(pageId);
  const { error } =
    action === "confirm"
      ? await supabase.rpc("confirm_knowledge_page", { p_page_id: page })
      : action === "accept"
        ? await supabase.rpc("accept_knowledge_answer", { p_answer_id: uuid.parse(answerId) })
        : action === "up" || action === "down"
          ? await supabase.rpc("move_knowledge_page", { p_page_id: page, p_step: action === "up" ? -1 : 1 })
          : await supabase.rpc("set_knowledge_page_archived", { p_page_id: page, p_archived: action === "archive" });
  refresh();
  return { message: error ? tryAgain : undefined };
}

export type RequiredState = FormState<"required" | "project_id">;
export async function setRequired(pageId: string, _previous: RequiredState, formData: FormData): Promise<RequiredState> {
  await requireMember();
  const values = readFields(formData, ["required", "project_id"]);
  const parsed = z.object({ required: z.enum(["", "everyone", "project"]), project_id: uuid.or(z.literal("")) })
    .refine(({ required, project_id }) => required !== "project" || project_id, { path: ["project_id"], message: "Choose a project" })
    .safeParse(values);
  if (!parsed.success) return { values, errors: z.flattenError(parsed.error).fieldErrors };
  const page = uuid.parse(pageId);
  const { error } = await (await createClient()).rpc("set_knowledge_required", {
    p_page_id: page, p_required: (parsed.data.required || null) as never, p_project_id: (parsed.data.project_id || null) as never,
  });
  if (error) return { values, message: tryAgain };
  await tellReaders(page);
  refresh();
  return {};
}

export type TextState = FormState<"body">;
export async function postQuestion(pageId: string, questionId: string | null, _previous: TextState, formData: FormData): Promise<TextState> {
  await requireMember();
  const values = readFields(formData, ["body"]);
  const parsed = z.string().trim().min(1, questionId ? "Write an answer" : "Write a question").max(questionId ? 4000 : 2000, "Too long").safeParse(values.body);
  if (!parsed.success) return { values, errors: { body: z.flattenError(parsed.error).formErrors } };
  const supabase = await createClient();
  const { error } = questionId
    ? await supabase.rpc("answer_knowledge_question", { p_question_id: uuid.parse(questionId), p_body: parsed.data })
    : await supabase.rpc("ask_knowledge_question", { p_page_id: uuid.parse(pageId), p_body: parsed.data });
  if (error) return { values, message: tryAgain };
  refresh();
  return {};
}

/** A one-time link to upload an image straight to the private bucket, under a scope the writer reads. */
export async function imageUpload(projectId: string | null, type: "image/png" | "image/jpeg"): Promise<{ path: string; url: string } | { message: string }> {
  const profile = await requireMember();
  const scope = projectId ? uuid.parse(projectId) : "company";
  const path = `${scope}/${profile.id}/${crypto.randomUUID()}.${type === "image/png" ? "png" : "jpg"}`;
  const { data, error } = await (await createClient()).storage.from("knowledge").createSignedUploadUrl(path);
  if (error || !data) return { message: "The image couldn't be added. Try again." };
  return { path, url: data.signedUrl };
}
