import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MessagePage } from "@/components/message-page";
import { SignOutButton } from "@/components/sign-out-button";
import { getViewer, homeFor } from "@/lib/auth";
import { RequestForm } from "./request-form";

export const metadata: Metadata = { title: "Waiting for approval" };

export default async function PendingPage() {
  const viewer = await getViewer();
  if (!viewer?.profile || viewer.profile.role !== "pending") redirect(homeFor(viewer));
  const { email, full_name, organisation, request_reason } = viewer.profile;

  return (
    <MessagePage title="Request received, waiting for approval">
      <p className="break-words text-muted">
        You are signed in as {email}. You can use the app once the administrator approves you. Tell them who you are:
      </p>
      <RequestForm
        initial={{
          full_name: full_name ?? "",
          organisation: organisation ?? "",
          request_reason: request_reason ?? "",
        }}
      />
      <div className="flex flex-wrap items-center gap-4 border-t border-line pt-5">
        <Link href="/" prefetch={false} className="flex min-h-11 items-center text-accent underline">
          Check again
        </Link>
        <SignOutButton />
      </div>
    </MessagePage>
  );
}
