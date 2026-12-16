import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-10 [&_h2]:pt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
      <h1 className="text-2xl font-bold">Privacy</h1>
      <p>This app records class attendance. This page says what it stores, why, and who can see it.</p>

      <h2>What is stored</h2>
      <ul>
        <li>
          <strong>Students:</strong> name and class. Roll number, email, phone and notes are optional.
        </li>
        <li>
          <strong>Attendance:</strong> whether a student was present or absent at each class session, who marked it and
          when.
        </li>
        <li>
          <strong>People who sign in:</strong> name and email from Google, plus the organisation and reason they enter
          when asking for access.
        </li>
        <li>
          <strong>Activity log:</strong> who approved admins, edited students or changed attendance, and when.
        </li>
      </ul>

      <h2>Why</h2>
      <p>To take attendance, report it by session, week and month, and correct mistakes. Nothing is used for adverts.</p>

      <h2>Who can see it</h2>
      <ul>
        <li>Approved admins can see every class, its students and their attendance.</li>
        <li>The super admin can also see access requests and the activity log.</li>
        <li>People waiting for approval can see only the details they entered themselves.</li>
      </ul>

      <h2>Where it is kept</h2>
      <p>
        The database and sign-in service run on Supabase, the app runs on Vercel, and Google confirms who you are when
        you sign in. The app asks Google only for your name, email and profile picture address. The only cookies are the
        ones that keep you signed in.
      </p>

      <h2>Removing data</h2>
      <p>
        Archived students stay in past reports. When a student is permanently deleted, their details and attendance are
        removed, and their personal details are taken out of the activity log.
      </p>
      <p>
        To see, correct or delete your data, contact{" "}
        {contact ? (
          <a className="text-accent underline" href={`mailto:${contact}`}>
            {contact}
          </a>
        ) : (
          "the administrator who runs your class"
        )}
        .
      </p>
      <p className="pt-4">
        <Link className="text-accent underline" href="/">
          Back to the app
        </Link>
      </p>
    </main>
  );
}
