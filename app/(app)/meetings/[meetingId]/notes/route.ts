import type { NextRequest } from "next/server";
import { z } from "zod";
import { openMeetingRoute, reply } from "@/lib/meeting-route";
import { MAX_NOTES } from "@/lib/notes";
import { createClient } from "@/lib/database/server";

const notesSchema = z.object({ notes: z.string().max(MAX_NOTES), version: z.number().int().nonnegative() });

export async function POST(request: NextRequest, { params }: RouteContext<"/meetings/[meetingId]/notes">) {
  const { id, refusal } = await openMeetingRoute(request, params);
  if (refusal) return refusal;
  const change = notesSchema.safeParse(await request.json().catch(() => null));
  if (!change.success) return reply({ error: "invalid" }, 400);

  const supabase = await createClient();
  const { data, error, status } = await supabase.rpc("save_meeting_notes", {
    p_meeting_id: id,
    p_notes: change.data.notes,
    p_version: change.data.version,
  });
  if (!error) return reply({ version: data });
  if (status !== 409) return reply({ error: "failed" }, 500);

  // Someone else saved first. Send back theirs, so nothing is lost.
  const current = await supabase.from("meetings").select("notes, notes_version").eq("id", id).maybeSingle();
  if (!current.data) return reply({ error: "missing" }, 404);
  return reply({ notes: current.data.notes ?? "", version: current.data.notes_version }, 409);
}
