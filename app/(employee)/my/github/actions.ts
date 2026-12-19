"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireEmployee } from "@/lib/auth";
import { isGitHubReady, startConnection } from "@/lib/github";
import { githubResultAddress, githubReturnPage } from "@/lib/github-return";

/** Sends the employee to GitHub to say who they are, and remembers which of their pages to come back to. */
export async function connectMyGitHub(formData?: FormData) {
  const profile = await requireEmployee();
  // Only a page from the fixed list. Anything else, or nothing, means their project's Reviews tab.
  const back = githubReturnPage(formData?.get("return"));
  // Next.js has already checked that Origin matches the host. GitHub checks it against the app's callback URL.
  const origin = (await headers()).get("origin");
  if (!origin || !isGitHubReady()) redirect(githubResultAddress(back, "failed"));
  const { state, verifier, url } = startConnection(`${origin}/my/github/callback`);
  (await cookies()).set("github-connection", JSON.stringify({ state, verifier, profile: profile.id, back }), {
    httpOnly: true,
    // Sent when GitHub sends the browser back, but not with requests other sites make.
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    path: "/my/github",
    maxAge: 600,
  });
  redirect(url);
}
