import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MessagePage } from "@/components/message-page";
import { SignOutButton } from "@/components/sign-out-button";
import { getViewer, homeFor } from "@/lib/auth";

export const metadata: Metadata = { title: "Access not approved" };

export default async function NotApprovedPage() {
  const viewer = await getViewer();
  if (!viewer || homeFor(viewer) !== "/not-approved") redirect(homeFor(viewer));

  return (
    <MessagePage title="Access not approved">
      {viewer.profile ? (
        <p className="break-words text-muted-foreground">
          {viewer.profile.email} does not have access to this app. If you think this is a mistake, contact the
          administrator.
        </p>
      ) : (
        <p className="text-muted-foreground">
          We could not confirm a verified Google email for this account. Sign out and use a different Google account.
        </p>
      )}
      <SignOutButton />
    </MessagePage>
  );
}
