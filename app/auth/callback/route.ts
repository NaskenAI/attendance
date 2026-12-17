import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { notifyOfAccessRequest } from "@/lib/access-request-email";
import { createClient } from "@/lib/supabase/server";

/** Google sends people back here, through Supabase, with a one-time code. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (!code) redirect("/sign-in?error=1");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) redirect("/sign-in?error=1");
  await notifyOfAccessRequest(supabase, data.user.id, request.nextUrl.origin);
  redirect("/");
}
