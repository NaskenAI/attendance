"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/sign-in";

export async function signInWithGoogle() {
  // Next.js has already checked that Origin matches the host. Google also checks the address against its own list.
  const result = await getAuth()
    .api.signInSocial({
      body: { provider: "google", callbackURL: "/auth/callback", errorCallbackURL: "/sign-in?error=1", disableRedirect: true },
      headers: await headers(),
    })
    .catch(() => null);
  redirect(result?.url ?? "/sign-in?error=1");
}

export async function signOut() {
  // Ends this session only. Other browsers stay signed in.
  await getAuth().api.signOut({ headers: await headers() });
  redirect("/sign-in");
}
