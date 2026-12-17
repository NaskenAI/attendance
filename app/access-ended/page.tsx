import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MessagePage } from "@/components/message-page";
import { SignOutButton } from "@/components/sign-out-button";
import { getViewer, homeFor } from "@/lib/auth";
import { formatDay } from "@/lib/dates";

export const metadata: Metadata = { title: "Access ended" };

/** For someone who left. Their records stay, and the owner or a manager can bring them back. */
export default async function AccessEndedPage() {
  const viewer = await getViewer();
  if (!viewer?.ended) redirect(homeFor(viewer));

  return (
    <MessagePage title="Access ended">
      <p className="text-muted-foreground">
        Your access ended on {formatDay(viewer.ended)}. Your attendance, reports and other work are kept. If you are joining again, ask your
        manager or the owner to restore your access.
      </p>
      <SignOutButton />
    </MessagePage>
  );
}
