import { emailConfig } from "@/lib/email";

/** What the app stores, why, and who sees it. On the public /privacy page, and in Settings for people signed in. */
export function PrivacyNotice({ nested = false }: { nested?: boolean }) {
  // In Settings it sits under its own heading, so its headings go one level down.
  const Heading = nested ? "h3" : "h2";
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  return (
    <div className="space-y-4 [&_h2]:pt-4 [&_h2]:text-base [&_h2]:font-medium [&_h3]:pt-2 [&_h3]:font-medium [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        <Heading>What is stored</Heading>
        <ul>
          <li>
            <strong>Employees:</strong> name, project and start date. Employee ID, email, phone and notes are optional.
            If someone moves to another project, each project keeps its own record of them, with the date they moved.
          </li>
          <li>
            <strong>Meetings:</strong> date, time and name, who attended, who marked it and when. Anyone expected and not
            marked counts as missed. Discussion notes and a reason for cancelling are stored if a manager writes them.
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
            <strong>Pull requests, if a project uses GitHub:</strong> for each pull request in the project&apos;s
            repositories, the app copies its title, size, state and times, and the GitHub username and account number of
            whoever opened, reviewed or merged it. This includes people who don&apos;t use this app. It never copies code
            or what a review says. The copy stays after a repository is taken off a project, where nobody can see
            it, and after a person leaves or their details are removed, when it still shows their GitHub username.
          </li>
          <li>
            <strong>Review requests:</strong> who asked whom to review which pull request, when, and whether the email
            arrived. The note goes in the email and isn&apos;t kept.
          </li>
          <li>
            <strong>Project files:</strong> links only, with a title, what each is for, who added it and when. The app never
            opens or copies the file.
          </li>
          <li>
            <strong>Time:</strong> for people who clock in or add time by hand, when each piece of work and each break started and
            ended, the project or personal label it counts against, and a note if they write one. Also whether it was added by
            hand or edited, their timezone, their targets, their labels and who they share with.
          </li>
          <li>
            <strong>To-dos:</strong> the title, notes, due date, project and sharing of each one, and when it was done. Deleting one removes it for good.
          </li>
          <li>
            <strong>Work items and blockers:</strong> who asked whom for what in a project, the due date, every update and change
            of state with who made it and when, and blockers with who raised, took and resolved them. They are never deleted. An
            item is seen by the person who asked, the person asked, people who can edit the project, and its managers and the
            owner. Everyone in a project sees its blockers. When someone leaves, the items they were asked for go back to whoever
            asked.
          </li>
          <li>
            <strong>Feedback:</strong> what you send with &ldquo;Send feedback&rdquo;: its type, title, details, how much it affects
            your work, the page you came from (the path only), the app version, your time zone, your browser and system in a few
            words, and a screenshot if you add one. Only you and the owner can read it; the screenshot is kept in private storage
            and shown through links that expire after five minutes. Replies and status changes are kept with who made them and
            when. Nothing is deleted, and after you leave your requests stay with the owner.
          </li>
          <li>
            <strong>Knowledge:</strong> every published version of each page with who wrote and published it and when, drafts and
            suggested edits with their review, questions and answers, and when each person confirmed a required page. Images are
            kept in private storage and shown through links that expire after five minutes. Nothing is deleted; when someone
            leaves, their pages and answers stay with their name.
          </li>
          <li>
            <strong>Calendar:</strong> the title, start and end, project, location or link, notes and sharing of each event. If you make a
            subscribe link, a scrambled form of it (a hash) and when it was made, which can&apos;t be turned back into the link. The app does not
            connect to Google Calendar or any other calendar.
          </li>
          <li>
            <strong>People who sign in:</strong> name and email from Google, plus the organisation and reason they enter
            when asking for manager access. Employees asking to be added enter their name, project and, if they want, their
            employee ID. If a manager rejects a request, the reason is kept with it.
          </li>
          <li>
            <strong>Activity log:</strong> who approved managers or employees, made a manager an employee or the reverse, moved
            someone to another project, or changed access, employees, meetings or attendance,
            and who submitted or reopened a weekly report. Report text is not copied there. It also records when a GitHub
            account is connected or disconnected, with its username, and the address of each file link added, changed or
            deleted. When someone adds, edits or deletes their own time by hand, it records only that something changed:
            never when, or on which project.
          </li>
        </ul>

        <Heading>Why</Heading>
        <p>
          To take attendance, report it by meeting, week and month, collect weekly reports, let people see where their time goes, and correct mistakes. Nothing
          is used for adverts.
        </p>

        <Heading>Who can see it</Heading>
        <ul>
          <li>
            Approved managers can see only the projects the owner gave them: their employees, meetings, notes, attendance and submitted weekly
            reports with their GitHub activity. They can see that a draft exists, but not what it says.
          </li>
          <li>
            The owner can make an employee the tech lead of their project. A tech lead sees that project as its
            managers do, including teammates&apos; attendance, weekly reports, and notes about them. They cannot see requests to join.
          </li>
          <li>
            When someone moves to another project, the old project&apos;s managers still see what was recorded there before the
            move, and their GitHub username. The new project&apos;s managers see their details, phone and notes, but not
            their attendance or reports from before.
          </li>
          <li>Managers who can edit a project can also see requests from people asking to join it.</li>
          <li>The owner can see every project, requests for manager access and the activity log.</li>
          <li>
            Employees can sign in and see only their own record: name, employee ID, email, start date, project name,
            description and schedule, the meetings they attended and missed, and their own weekly reports and GitHub activity, in every project they have been on. They can change their own name. They
            cannot see other employees&apos; attendance, meeting notes, or notes a manager wrote about them.
          </li>
          <li>
            Employees can see the names of their active teammates when they ask for a review, and whether each has connected GitHub. In
            their project&apos;s repositories they can see pull requests, the reviews they gave or received, and the
            requests they sent or were sent.
          </li>
          <li>
            Managers of a project can see its pull requests: who opened, reviewed and merged each, who was asked to review
            it, how many pull requests and reviews each person had, who reviewed whom and who merged whose. It is sorted by name, and nobody is ranked.
          </li>
          <li>
            If a manager turns on sharing for a project, its employees can also read each other&apos;s submitted weekly
            reports, including earlier ones, and see who was late or missing. They never see drafts or GitHub activity.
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

        <Heading>Who can see time, to-dos and events</Heading>
        <p>
          Time is private to each person. Nobody else sees it, not their manager, their tech lead or the owner, unless the person
          shares it: not in reports, on project pages, on weekly reports or when they leave. Every to-do and calendar event is the
          same. Putting a to-do or event on a project doesn&apos;t share it. Everyone has one setting for each of time, to-dos and events, and can give a
          single item a setting of its own:
        </p>
        <ul>
          <li>
            <strong>Only me</strong> (for time, <strong>Private (only you)</strong>): nobody else sees it. Everyone starts with this.
          </li>
          <li>
            <strong>My project team:</strong> for time, the people on the project you are on now, its tech lead among them. For to-dos and
            events, also its managers and the owner. If you move, it means your new team.
          </li>
          <li>
            <strong>Chosen people:</strong> only the people you pick, for as long as they have access to this app.
          </li>
          <li>
            <strong>Everyone at Nasken:</strong> everyone with an active account.
          </li>
        </ul>
        <p>
          Changing a setting takes effect at once, also for earlier items. People you share with see the times or due date, the title of a
          to-do or event, the project, the location and your notes, and can&apos;t change anything. Events can instead be shared{" "}
          <strong>as busy</strong>: those people see a block marked Busy at that time, and nothing else about it, not even its project. Breaks and the names of your labels are never shown to anyone else. To choose people, everyone with an account sees the
          names of the others, and an email address where two people have the same name.
        </p>
        <p>
          The timeline shows each person their own items, what others share with them, and the meetings and report due dates of their
          projects. It follows the same rules, so it never shows more than the other pages do.
        </p>
        <p>
          Your calendar&apos;s subscribe link holds your own events, the due dates of your open to-dos and your projects&apos; meetings,
          and nothing others share with you. Anyone who has the link can read all of that without signing in, so keep it private. Making a
          new link or turning it off stops the old one at once, and it stops working when your access ends.
        </p>
        <p>
          These rules are enforced by the database and not only by the pages. Whoever runs the database can still technically read
          everything in it, private items included.
        </p>

        <Heading>Where it is kept</Heading>
        <p>
          The database, private files and sign-in records are kept on Neon, the app runs on Vercel, and Google confirms who you are when
          you sign in. The app asks Google only for your name, email and profile picture address. Its only cookies are the
          ones that keep you signed in, one that remembers the theme you chose, and a short-lived one while you connect GitHub.
        </p>

        <Heading>Emails</Heading>
        <p>
          {emailConfig()
            ? "The app sends emails through Resend, a company outside this organisation. "
            : "Emails are turned off now. If they are turned on, the app sends them through Resend, a company outside this organisation. "}
          Resend handles the address and the text of each email. The emails have no tracking.
        </p>
        <ul>
          <li>The owner is told the name and email of anyone new who asks for access.</li>
          <li>
            Once a week, the owner and the managers of a project get its weekly reports: who submitted on time, late or not at all, what
            each person wrote, and the AI summary of their GitHub activity if there is one. If the project shares reports
            with the team, its employees get the same email without the GitHub summary.
          </li>
          <li>They can ask for an email each time someone submits a report. It has the person&apos;s name, not the text.</li>
          <li>
            An employee can ask up to three teammates to review a pull request. Each gets an email with the
            employee&apos;s name, the pull request&apos;s title and size, and the note. A reply goes to the employee&apos;s email address.
          </li>
          <li>If a manager turns on reminders for a project, employees without a submitted report get one the day before.</li>
          <li>
            A manager can email someone who hasn&apos;t connected GitHub a reminder with instructions, at most once a day. The activity log
            records who sent it and when.
          </li>
        </ul>
        <p>
          The app keeps a list of report emails for a year: the kind, project, week, address, time and whether it was sent,
          but not what it said. Managers can see it, and for review and access requests as well. Everyone can turn off the weekly email under Email settings.
        </p>
        <p>
          Managers can email a project&apos;s team from the site. Those emails, and the replies to them, are recorded: who
          wrote to whom, when, the subject, the names of attachments and whether it was delivered. A reply is forwarded in
          full to the manager who started the conversation, or to the owner if that person has left the project. The
          manager&apos;s answer goes back through the site, and is recorded and sent on in the same way. A manager can also copy
          the site on an email they start in Gmail, to record it. Message text and
          attachments aren&apos;t kept on the site. Resend keeps its own copy for up to 30 days. Only managers who can edit the
          project see the record, which is kept as long as the project.
        </p>

        <Heading>AI summaries of GitHub activity</Heading>
        <p>
          {process.env.ANTHROPIC_API_KEY
            ? "A short summary is added above the GitHub list. "
            : "Summaries are turned off now. If they are turned on, a short summary is added above the GitHub list. "}
          It is written by an AI model run by Anthropic, a company outside this organisation. Anthropic is sent commit
          messages, pull request titles and descriptions, and the names and sizes of changed files. It is not sent code,
          weekly report text or the person&apos;s username, though people sometimes write names in commit messages. The
          summary describes the work and is not used to score or compare people.
        </p>

        <Heading>Removing data</Heading>
        <p>
          GitHub activity and its summary are kept for as long as the weekly report. Employees can disconnect GitHub at any
          time. That stops new activity being collected, and what is already saved with a report stays.
        </p>
        <p>
          When someone leaves, a manager marks their last working day. From the day after they can no longer sign in, and
          nobody can open what they kept private. Everything else they did stays, with their name, so that project history
          and letters about their work stay right: attendance, reports, time, pull requests, reviews, emails and files. A
          manager can write a private note about their leaving, which only the owner and managers can read. If they join
          again, they come back as the same person.
        </p>
        <p>
          The owner can choose to keep former employees&apos; records for a number of years after their last working day. When
          that time is up, or straight away if someone asks to be erased, their name, email, phone, notes, private items and
          time notes are removed, and they are shown as a numbered former employee. Counts, hours and dates stay. Their
          sign-in account loses its name and email too. If discussion notes mention them, a manager has to edit those notes.
        </p>
        <p>
          Only a record added by mistake, with nothing recorded for it yet, can be deleted. Its details are also taken out of
          the activity log.
        </p>
        <p>
          To see, correct or delete your data, contact{" "}
          {contact ? (
            <a className="link" href={`mailto:${contact}`}>
              {contact}
            </a>
          ) : (
            "the owner of this site"
          )}
          .
        </p>
    </div>
  );
}
