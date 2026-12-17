import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signInWithGoogle } from "@/app/auth/actions";
import { SubmitButton } from "@/components/button";
import { MessagePage } from "@/components/message-page";
import { getViewer, homeFor } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const viewer = await getViewer();
  if (viewer) redirect(homeFor(viewer));
  const { error } = await searchParams;

  return (
    <MessagePage title="Sign in">
      <p className="text-muted">
        Use your Google account. If your employer has added your email, you go straight to your attendance. Other new accounts
        need approval.
      </p>
      {error && (
        <p role="alert" className="font-medium text-danger">
          Sign-in did not finish. Please try again.
        </p>
      )}
      <form action={signInWithGoogle}>
        <SubmitButton className="w-full" pendingLabel="Opening Google…">
          Sign in with Google
        </SubmitButton>
      </form>
    </MessagePage>
  );
}
