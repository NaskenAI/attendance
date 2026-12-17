"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireEmployee } from "@/lib/auth";
import { isGitHubReady, startConnection } from "@/lib/github";

/** Sends the employee to GitHub to say who they are. */
export async function connectMyGitHub() {
  const profile = await requireEmployee();
  // Next.js has already checked that Origin matches the host. GitHub checks it against the app's callback URL.
  const origin = (await headers()).get("origin");
  if (!origin || !isGitHubReady()) redirect("/my/attendance?github=failed#github");
  const { state, verifier, url } = startConnection(`${origin}/my/github/callback`);
  (await cookies()).set("github-connection", JSON.stringify({ state, verifier, profile: profile.id }), {
    httpOnly: true,
    // Sent when GitHub sends the browser back, but not with requests other sites make.
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    path: "/my/github",
    maxAge: 600,
  });
  redirect(url);
}
