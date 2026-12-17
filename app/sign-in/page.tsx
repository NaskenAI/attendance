import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GoogleButton } from "@/components/google-button";
import { MessagePage } from "@/components/message-page";
import { getViewer, homeFor } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const viewer = await getViewer();
  if (viewer) redirect(homeFor(viewer));
  const { error } = await searchParams;

  return (
    <MessagePage title="Sign in to Attendance">
      <p className="text-muted-foreground">Meeting attendance and weekly reports for Nasken AI teams.</p>
      {error && (
        <p role="alert" className="text-destructive">
          Sign-in did not finish. Try again, and choose the account you use for work.
        </p>
      )}
      <GoogleButton />
      <p className="text-xs text-muted-foreground">
        If a manager has added your email, you go straight in. Other new accounts need approval.
      </p>
    </MessagePage>
  );
}
