import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEmployee } from "@/lib/auth";
import { identify, isGitHubReady } from "@/lib/github";
import { githubResultAddress, githubReturnPage, type GitHubResult } from "@/lib/github-return";
import { connectGitHub } from "@/lib/privileged";

// `back` is checked again here: a cookie from before it existed has none, and nothing unlisted is ever followed.
const pendingSchema = z.object({ state: z.string().min(20), verifier: z.string().min(20), profile: z.uuid(), back: z.unknown().optional() });

function parse(value: string | undefined) {
  try {
    return pendingSchema.parse(JSON.parse(value ?? ""));
  } catch {
    return null;
  }
}

/** GitHub sends the employee back here with a one-time code. */
export async function GET(request: NextRequest) {
  const profile = await requireEmployee();
  const jar = await cookies();
  const pending = parse(jar.get("github-connection")?.value);
  jar.delete({ name: "github-connection", path: "/my/github" });

  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  let result: GitHubResult = "failed";
  // The state proves that this browser, and this person, asked for it.
  if (isGitHubReady() && pending && pending.state === params.get("state") && pending.profile === profile.id) {
    if (code) {
      try {
        const account = await identify(code, pending.verifier, `${request.nextUrl.origin}/my/github/callback`);
        result = await connectGitHub(profile.id, account);
      } catch (error) {
        console.error("GitHub not connected:", error instanceof Error ? error.message : "unknown error");
      }
    } else if (params.get("error") === "access_denied") {
      result = "cancelled";
    }
  }
  redirect(githubResultAddress(githubReturnPage(pending?.back), result));
}
