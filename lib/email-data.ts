import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { AppEmail, Conversation, RecordedEmail } from "@/lib/email-record";
import { createClient } from "@/lib/database/server";

export async function listConversations(projectId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_conversations", { p_project_id: projectId });
  if (error) throw new Error("Could not load emails", { cause: error });
  return data as unknown as Conversation[];
}

/** What the app sent by itself for a project. */
export async function listAppEmails(projectId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("app_emails", { p_project_id: projectId });
  if (error) throw new Error("Could not load the app's emails", { cause: error });
  return data as unknown as AppEmail[];
}

export async function getConversation(projectId: string, conversationId: unknown) {
  const id = z.uuid().safeParse(conversationId);
  if (!id.success) notFound();
  const supabase = await createClient();
  const [conversation, emails] = await Promise.all([
    supabase.from("email_conversations").select("id, subject").eq("id", id.data).eq("project_id", projectId).maybeSingle(),
    supabase.rpc("email_list", { p_conversation_id: id.data }),
  ]);
  if (conversation.error || emails.error) {
    throw new Error("Could not load the emails", { cause: conversation.error ?? emails.error });
  }
  if (!conversation.data) notFound();
  return { ...conversation.data, emails: emails.data as unknown as RecordedEmail[] };
}

export async function listPersonEmails(employeeId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("email_list", { p_employee_id: employeeId });
  if (error) throw new Error("Could not load emails", { cause: error });
  return data as unknown as RecordedEmail[];
}

/** Shared by every email the site sends and receives. */
export async function getEmailsLeft() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("emails_left_today");
  if (error) throw new Error("Could not load today's email limit", { cause: error });
  return data ?? 0;
}
