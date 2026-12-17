import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getViewer, seesProjects } from "@/lib/auth";

export const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * Checks that someone who sees projects is asking from this site, and reads the meeting id.
 * Returns a refusal to send back, or the id.
 */
export async function openMeetingRoute(request: NextRequest, params: Promise<{ meetingId: string }>) {
  const site = request.headers.get("sec-fetch-site");
  if (request.method !== "GET" && site && site !== "same-origin") return { refusal: reply({ error: "access" }, 403) };
  if (!seesProjects(await getViewer())) return { refusal: reply({ error: "access" }, 403) };
  const id = z.uuid().safeParse((await params).meetingId);
  return id.success ? { id: id.data } : { refusal: reply({ error: "missing" }, 404) };
}
