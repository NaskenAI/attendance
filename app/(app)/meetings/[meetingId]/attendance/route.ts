import type { NextRequest } from "next/server";
import { z } from "zod";
import { openMeetingRoute, reply } from "@/lib/meeting-route";
import { createClient } from "@/lib/supabase/server";

// A route rather than a Server Action: the browser sends actions one at a
// time, and quick taps on different people should save side by side.

type Context = RouteContext<"/meetings/[meetingId]/attendance">;

const changeSchema = z.union([
  z.object({ employee_id: z.uuid(), attended: z.boolean() }),
  z.object({ everyone: z.literal(true) }),
]);

/** What other admins may have changed: who attended, and the notes. */
export async function GET(request: NextRequest, { params }: Context) {
  const { id, refusal } = await openMeetingRoute(request, params);
  if (refusal) return refusal;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meetings")
    .select("notes, notes_version, attendance(employee_id)")
    .eq("id", id)
    .maybeSingle();
  if (error) return reply({ error: "failed" }, 500);
  if (!data) return reply({ error: "missing" }, 404);
  return reply({
    attended: data.attendance.map(({ employee_id }) => employee_id),
    notes: data.notes ?? "",
    version: data.notes_version,
  });
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id, refusal } = await openMeetingRoute(request, params);
  if (refusal) return refusal;
  const change = changeSchema.safeParse(await request.json().catch(() => null));
  if (!change.success) return reply({ error: "invalid" }, 400);

  const supabase = await createClient();
  const { error } =
    "everyone" in change.data
      ? await supabase.rpc("mark_everyone_attended", { p_meeting_id: id })
      : await supabase.rpc("set_attended", {
          p_meeting_id: id,
          p_employee_id: change.data.employee_id,
          p_attended: change.data.attended,
        });
  return error ? reply({ error: "failed" }, 500) : reply({ saved: true });
}
