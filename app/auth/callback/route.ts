import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { notifyOfAccessRequest } from "@/lib/access-request-email";
import { createClient } from "@/lib/database/server";
import { getSession } from "@/lib/sign-in";

/** People come here once they have signed in with Google. */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) redirect("/sign-in?error=1");
  await notifyOfAccessRequest(await createClient(), session.userId, request.nextUrl.origin);
  redirect("/");
}
