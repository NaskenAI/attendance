import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-10 [&_h2]:pt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
      <h1 className="text-2xl font-bold">Privacy</h1>
      <p>This app records who attends project meetings. This page says what it stores, why, and who can see it.</p>

      <h2>What is stored</h2>
      <ul>
        <li>
          <strong>Employees:</strong> name, project and start date. Employee ID, email, phone and notes are optional.
        </li>
        <li>
          <strong>Meetings:</strong> date, time and name, who attended, who marked it and when. Anyone expected and not
          marked counts as missed. Discussion notes and a reason for cancelling are stored if an admin writes them.
        </li>
        <li>
          <strong>Weekly reports:</strong> what employees write about their week, and when they submit it.
        </li>
        <li>
          <strong>GitHub activity, if an employee connects GitHub:</strong> their GitHub username and account number.
          When they submit a weekly report, the app also saves a list of what they did that week in their
          project&apos;s repositories: the first line, branch, date and id of each commit, the number, title and state
          of pull requests they opened, merged or closed, and reviews they gave. It never saves code.
        </li>
        <li>
          <strong>Project files:</strong> links only, with a title, what each is for, who added it and when. The app never
          opens or copies the file.
        </li>
        <li>
          <strong>People who sign in:</strong> name and email from Google, plus the organisation and reason they enter
          when asking for admin access. Employees asking to be added enter their name, project and, if they want, their
          employee ID. If an admin rejects a request, the reason is kept with it.
        </li>
        <li>
          <strong>Activity log:</strong> who approved admins or employees, or changed employees, meetings or attendance,
          and who submitted or reopened a weekly report. Report text is not copied there. It also records when a GitHub
          account is connected or disconnected, with its username, and the address of each file link added, changed or
          deleted.
        </li>
      </ul>

      <h2>Why</h2>
      <p>
        To take attendance, report it by meeting, week and month, collect weekly reports, and correct mistakes. Nothing
        is used for adverts.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li>
          Approved admins can see every project, its employees, meetings, notes, attendance and submitted weekly
          reports with their GitHub activity. They can see that a draft exists, but not what it says.
        </li>
        <li>Approved admins can also see requests from people asking to be added as employees.</li>
        <li>The super admin can also see requests for admin access and the activity log.</li>
        <li>
          Employees can sign in and see only their own record: name, employee ID, email, start date, project name, and
          the meetings they attended and missed, and their own weekly reports and GitHub activity. They can change their own name. They
          cannot see other employees, meeting notes, or notes an admin wrote about them.
        </li>
        <li>
          Employees also see their own project&apos;s file links, with the name of whoever added each one. They can change
          only links they added.
        </li>
        <li>
          People waiting for approval can see the details they entered, and the names of active projects so that they
          can choose theirs.
        </li>
      </ul>

      <h2>Where it is kept</h2>
      <p>
        The database and sign-in service run on Supabase, the app runs on Vercel, and Google confirms who you are when
        you sign in. The app asks Google only for your name, email and profile picture address. The only cookies are the
        ones that keep you signed in.
        {process.env.RESEND_API_KEY &&
          " When someone new asks for access, their name and email are sent to the super admin by email through Resend."}
      </p>

      <h2>AI summaries of GitHub activity</h2>
      <p>
        {process.env.ANTHROPIC_API_KEY
          ? "A short summary is added above the GitHub list. "
          : "Summaries are turned off now. If they are turned on, a short summary is added above the GitHub list. "}
        It is written by an AI model run by Anthropic, a company outside this organisation. Anthropic is sent commit
        messages, pull request titles and descriptions, and the names and sizes of changed files. It is not sent code,
        weekly report text or the person&apos;s username, though people sometimes write names in commit messages. The
        summary describes the work and is not used to score or compare people.
      </p>

      <h2>Removing data</h2>
      <p>
        GitHub activity and its summary are kept for as long as the weekly report. Employees can disconnect GitHub at any
        time. That stops new activity being collected, and what is already saved with a report stays.
      </p>
      <p>
        Archived employees stay in past reports. When an employee is permanently deleted, their details, attendance and
        weekly reports are removed, and their personal details are taken out of the activity log. If discussion notes
        mention them, an admin has to edit those notes. Their sign-in account, with their name and email from Google,
        stays until they ask for it to be removed.
      </p>
      <p>
        To see, correct or delete your data, contact{" "}
        {contact ? (
          <a className="text-accent underline" href={`mailto:${contact}`}>
            {contact}
          </a>
        ) : (
          "the administrator who runs your project"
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
