import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlainFooter } from "@/components/message-page";
import { PageHeader } from "@/components/page-header";
import { PrivacyNotice } from "@/components/privacy-notice";
import { getViewer } from "@/lib/auth";

export const metadata: Metadata = { title: "Privacy" };

/** Public, for anyone signed out, as the sign-in page links here. People signed in read it in Settings. */
export default async function PrivacyPage() {
  if ((await getViewer())?.profile) redirect("/settings#privacy");
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-8">
      <main className="w-full max-w-[75ch] space-y-4">
        <PageHeader
          title="Privacy"
          crumbs={[{ href: "/", label: "Attendance" }]}
          description="This app records who attends project meetings. This page says what it stores, why, and who can see it."
        />
        <PrivacyNotice />
      </main>
      <PlainFooter />
    </div>
  );
}
