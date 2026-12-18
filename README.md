# Attendance

A web app for recording who attends project meetings, with Google sign-in and manager approval.

**This repository is public.** Never commit secrets, keys, database dumps or real employee data.

**Status:** phase 4 of 5. Everything is built except the final polish: accessibility review, error handling and a full setup test.

## How access works

| Role | Can do |
| --- | --- |
| Owner (`super_admin`) | Everything, in every project. Only they create and archive projects, approve managers, give project access, choose tech leads, turn managers into employees and back, read the audit log, set how long former employees' records are kept, and delete records added by mistake. One permanent account. |
| Manager (`admin`) | Only what the owner gives them, project by project. See [Project access](#project-access). |
| Employee (`employee`) | See their own attendance and reports, connect their own GitHub account, change their own name, and see and add links to their project's files. Nothing else, unless they are a [tech lead](#tech-leads). |
| Waiting (`pending`) | Ask to be added as an employee, or ask for manager access. |
| Rejected or revoked (`rejected`, `revoked`) | See a "not approved" page. |

The names in brackets are the ones the database and the code use. So are the access levels `view` and `manage`, which people see as View and Edit.

The rules are enforced in Postgres with Row Level Security, so they also hold for someone calling the Supabase API directly. Roles are read from the database on every request, so revoking a manager takes effect at once.

### Project access

The owner gives each manager access to one project at a time, under **Managers > Project access** or in the project's settings. Someone newly approved starts with none.

| Level | Can do |
| --- | --- |
| View | Read the overview, meetings and notes, register, reports, weekly reports, code reviews and files, and download reports. |
| Edit | Also change them: take attendance, add and edit people, approve requests to join, reopen weekly reports, and edit the settings. Not access or archiving. |

- **Edit all current projects** covers the projects that are active now. Later ones still have to be given.
- Lists, totals, exports and emails that cover many projects include only the manager's own.
- Someone who stops being a manager loses all their project access. Restoring them does not bring it back.
- Every change is in the audit log.

### Tech leads

A tech lead is an employee who also has View or Edit on the one project they are on. They keep all their employee pages. The owner sets it on the project's **People** tab or under **Managers > Project access**.

- They see and change the project as a manager with the same level does, with these exceptions, which the database enforces:
  - They never act on themselves: not their own attendance, weekly report, employee record or requests. They cannot delete a meeting they attended or were expected at.
  - They cannot archive, delete or move teammates, decide who joins, change the email of someone who has signed in, or add someone who has asked to join.
- The level ends when they are archived, moved to another project, or made a manager.

In the database, every rule about a project asks `private.can_view_project` or `private.can_manage_project`. `tests/db/permissions.test.ts` checks nine kinds of people against every table and function, and fails if one is missing from its lists.

### Employees

Employees sign in with Google too. There are two ways in:

- **Added first:** put their Google email on their employee record, by hand or by CSV. The account is linked the first time they sign in, with no approval.
- **Asking to join:** someone who is not recognised chooses **I'm an employee**, then enters their name and project. A manager with Edit on that project can correct and approve it under **Requests** (the owner: **Managers > Employee requests**). They start on the day they are approved, so earlier meetings do not count as missed. If they are already listed, add their email to that record instead of approving.

Good to know:

- Only an email that Google has verified counts. Changing it on the record, or archiving the employee, ends their access at the next request.
- If the email belongs to a manager, manager access wins. If it belongs to a revoked manager, they stay revoked.
- **Make manager**, on an employee's page, turns them into a manager. Their record is archived with its attendance and reports, and they start with no project access. Only the owner can do this.
- **Make employee**, under **Managers > Current managers**, does the reverse. It takes away all their project access and adds them to one project. If they were an employee there before, that record comes back.
- **Revoke** locks someone out. They cannot be added as an employee afterwards.
- Employees have no direct access to any table. They use functions that return only their own data, because the tables also hold notes written by managers.
- Anyone with a Google account can sign in and see the names of active projects, because the form has to list them.

### Moving to another project

**Move to another project** is on the employee's page, for the owner and for managers with Edit on both projects. Choose the new project and the move date, which can be today or earlier.

- It is the same person: same sign-in, employee ID, GitHub account and review history. They do not have to sign in or connect anything again.
- Nothing is deleted. Attendance and reports before the move date stay with the old project, which shows the person as **(moved)** and stops expecting them. The new project expects them from that date.
- A draft report for the week of the move goes with them. A submitted one stays, and the new project then expects none for that week. A week that someone joins or leaves partway through is optional, as for anyone.
- GitHub activity before the move date counts for the old project's repositories, and from that date for the new one's.
- Their phone number and notes go with them. Any tech lead level ends.
- Their own pages show their whole history, with the project beside each meeting and report.
- The record left behind cannot be changed, restored or deleted by itself. To undo a move, move them back.

In the database, each project has its own row in `employees`. `person_id` is the same on all of a person's rows, and `moved_to` points from each to the next.

## Adding many employees

Open a project, choose **People > Add many** and paste one employee per line, or choose a CSV file of up to 500 employees.

- Lines can be `name` or `employee ID, name`, with an optional email at the end. Columns copied from a spreadsheet also work.
- If the first row has a **Name** heading, and optionally **Employee ID** and **Email**, the columns can be in any order and others are ignored.
- The preview shows every row before anything is saved. Employee IDs already used in any project are blocked, including those of archived employees. So are emails of active employees. Names already used in any project are left out unless you tick them.
- Either every ticked row is added or none is.

## Meetings

Each project can have a schedule: the weekdays it meets and a usual start time, in the project's timezone. Set it in the project's **Settings**. Changes apply from today, so past dates keep the schedule they had.

Every time in the app is shown in the project's timezone, named by its place, such as "9:30 am Kolkata time". The audit log covers all projects, so it uses Kolkata time.

- The start page lists every project with today's meeting. **Start** creates it and opens the attendance list. Starting it twice opens the same meeting.
- A past scheduled date without a meeting shows as **Not recorded**. Record it late, or mark it as cancelled with a reason. If any unscheduled meeting was held that day, the date counts as held.
- You can also start an unscheduled meeting at any date and time. The same project, date and time always opens the same meeting.
- Future meetings are never stored. They are worked out from the schedule.

The attendance list has everyone who was active in the project on the meeting date. Ticked means attended; not ticked means missed.

- Each tap saves straight away. A failed save shows **Not saved** with a **Retry** button.
- Ticks by other managers appear within about 15 seconds. If two managers change the same person, the later tap wins.
- **Discussion notes** save by themselves as plain text. If someone else changed them while you were typing, the app shows both versions and asks which to keep.
- **Mark meeting as done** changes the status shown for today, and adds the meeting to the register straight away. Everything can still be edited.

## Weekly reports

Each employee writes one report for each week, Monday to Sunday in the project's timezone: what they did, what is next, and blockers.

- Set the due day, or turn reports off, in the project's **Settings**. The default is the end of Monday for the week before.
- A draft saves by itself, and only its author can read it. Managers see only that it exists.
- A submitted report is locked. A manager can reopen it, and the employee then submits it again.
- **Late** is decided the first time a report is submitted. Reopening it later, or changing the due day, does not change that.
- **Missing** covers only full weeks: after the person's start date, and after reports were turned on. The week someone joins or leaves is optional. Turning reports off and on again, or archiving and restoring the project, starts afresh, so earlier weeks without a report stop showing as missing.
- The grid is under **Weekly reports** in each project, and for all projects under **Reports > Weekly reports**, with CSV and Excel downloads. Downloads have the statuses, not the report text.

### GitHub activity

When an employee submits a report, the app can save what they did on GitHub that week with it. It is off until you [set it up](#github-activity-optional).

- List each project's repositories in the project's **Settings**. Each shows whether the app can read it.
- Employees connect GitHub on their own page. GitHub confirms who they are, so nobody can type someone else's username. Managers can disconnect an account but cannot connect one.
- **What is saved:** commits on any branch, pull requests the person opened, merged or closed, and reviews they gave on other people's. People are matched by GitHub account number, so a new username changes nothing. Code is never requested or saved.
- The report is saved first and never waits for GitHub. If collecting fails, it says **Not collected** with a **Retry** button. A report can be collected again five times.
- Commits count on the date git recorded them on the branch, so a rebased commit counts in the week of the rebase. Commits on a branch deleted before the report was submitted are not found. Anything left out because of size is listed.
- **Only the server can write this record.** Employees and managers can read it, but not change it, even through the Supabase API. The server uses the Supabase secret key for this in one file, `lib/privileged.ts`, and a test checks which files use it.
- With an Anthropic API key, a short AI summary appears above the list. Each point links to the commits or pull requests it came from, and a point citing anything else is dropped.

### Emails about reports

These need [email to be set up](#email-optional).

- **Weekly digest:** one email per project and week, after the reports are due. It lists who submitted on time, late or not at all, followed by each submitted report. Managers get it with the GitHub summary.
- **Share reports with the team**, in the project's **Settings**, is off by default. When it is on, employees in the project can read each other's submitted reports, including earlier ones, and get the digest without the GitHub summary. Drafts, reopened reports and GitHub activity stay private.
- **Remind employees the day before the due date** is also off by default. It emails anyone who has not submitted. Only a manager can turn it off, for the whole project.
- Everyone can turn off the digest under **Email settings**. Managers can also ask for an email each time someone submits.

How sending works:

- One job runs each day between 3:30 and 4:30 UTC, about 9:00 to 10:00 in India. Vercel's Hobby plan allows no more than one run a day and does not promise the minute. The job works out from each project's timezone what is due, so a digest arrives on the first run after the due day ends there.
- If runs are missed, the next one sends only the newest digest.
- At most 90 report emails leave in a day, because Resend's free plan allows 100. The rest wait for the next day, up to a week.
- No email is sent twice. If Resend refuses one, it is tried again on later days, five times in all. If no answer comes, it may have arrived, so it is not sent again. Managers see both kinds under **Email settings**.
- The log has who was emailed and when, not what the email said. It is kept for a year.

### Team email

Managers with Edit on a project can email its team from the **Email** tab. Each person gets their own email, so nobody sees the other addresses.

- **Only details are kept:** who, when, subject, attachment names and delivery. The message text is sent and then forgotten, and there is no column it could be stored in.
- **The daily limit** is shared by everything the app sends and receives. Resend's free plan allows 100 a day, counting each recipient and each email received. New emails stop at 90, which keeps ten for replies, answers and access requests.

**How a conversation flows**

1. You email the team from the **Email** tab. Each person's copy has its own reply address.
2. Someone replies. The app records it and forwards the whole reply to you. If you have lost the project, the owner gets it instead.
3. You press **Reply** in Gmail as usual. Your answer goes to an address that belongs to you, for that person in that conversation. The app records it and sends it on from `team@updates.nasken.ai` under your name.
4. Their next reply comes back the same way. Both of you see one thread.

An exchange of one reply and one answer uses four of the day's 100: two received and two sent on.

Your answer is sent on only if all of these hold. If not, nothing is sent, and the Email tab shows **Not delivered** with the reason.

- It comes from you, and you still have Edit on the project.
- Its sender is proven. Either DMARC passes, or the domain's DMARC policy is `none` and DKIM passes for the From domain. SPF alone is not enough under a `none` policy, because Resend doesn't say whether it passed for the From domain.
- It is not an automatic reply, such as an out-of-office note, and it did not come from the app's own domains.
- The person is still active in the project and has an email address.

When all 100 are used, an email in a conversation shows **Held: daily limit**. The daily job sends it the next day, after checking access again. Resend keeps received emails for up to 30 days, and the app reads the text from there.

**When to use Bcc:** only for an email you start in Gmail. Put `log@team.nasken.ai` in Bcc and it is recorded under each project you can edit that has one of the people in it. Replies to such an email go straight to your Gmail, so add the Bcc again when you answer. Don't add it when you answer an email the app forwarded, because that is recorded already. The sender has to be a manager at `nasken.ai`, proven in the same way. Anything else is dropped.

**Sent by the app** in the same tab lists what the app sent by itself for the project: weekly digests, reminders, review requests and access requests. An access request appears once the person asks to join that project. Requests for manager access belong to no project, so they are not listed.

### Code reviews

Projects with [GitHub](#github-activity-optional) set up get a **Reviews** tab for their managers, and employees get a **Reviews** page.

- **The copy:** the app copies details of each repository's pull requests and reviews: titles, sizes, people and times, never code or comments. The first sync covers 90 days, and later ones read only what changed.
- **When it syncs:** in the daily job, right after a review request is sent, and when someone opens a Reviews page and the last try is over 15 minutes old. Opening **Request a review** reads GitHub again after 30 seconds, so a pull request opened a minute ago can be chosen. Managers with Edit can press **Refresh from GitHub**, once in 10 minutes for each repository.
- **Asking for a review:** employees pick one of their own open pull requests and up to three teammates, who get an email with a link. Nothing changes on GitHub. An employee can send ten requests a day, and can ask the same person about the same pull request once in 24 hours.
- **Pull requests:** the tab lists every pull request with activity in the chosen period, newest activity first, with its reviewers, the requests sent from this site and who merged it. **Who merged whose PRs** counts merges in the same period.
- **Counting:** an author's own "reviews" never count, because GitHub makes one each time they answer a comment. Dismissed reviews count as given but not as an approval.
- **Who sees what:** employees see their project's pull requests, but only reviews they gave or received and requests they sent or got. Managers see everything on the tab with View or Edit. Only Edit has **Refresh from GitHub** and **Retry**.

It needs no GitHub permission beyond the ones below. Emails need a `RESEND_API_KEY` that can send from `updates.nasken.ai`.

## Time tracking

Everyone with an account can track time. The clock is in the sidebar on every page, and at the top on phones.

- **Clock in, Start break, End break, Clock out.** Changing **Working on** starts a new entry from that moment. Breaks never count as work.
- After clocking out, the day's entries are shown so that the split can be fixed. The clock has already stopped by then.
- The database's clock decides, never the device's. Times are whole minutes. A second clock-in is refused, on any device.
- **Forgotten clocks:** 12 hours after clocking in, or at the next 3 am, the clock stops counting. The person's next visit asks when they stopped. Until they answer, the extra time is not counted.
- **Changes:** people can add, edit and delete their own time for 7 days. After that an entry is locked. A manager with Edit on the project can unlock its entries, each for another 7 days. A tech lead can unlock their team's, but not their own. Entries show **Added by hand** or **Edited**, and the changes are in the audit log. Entries can never overlap.
- **What it counts against:** a project the person is on or can view, or a personal label such as "Planning".
- **Timezone:** the one under **My time > Settings**, or else the project's. It decides which day time falls on, so work past midnight is split over two days.

| Page | Shows |
| --- | --- |
| My time | Your totals, averages, targets, a chart for each day, and CSV downloads |
| Reports > Time | For managers and tech leads: time on their projects, for each person by day, week and month, with CSV and Excel downloads |
| A weekly report | The hours tracked on that project in that week, read-only |

How the figures count:

- An average per week uses only whole weeks that are over, Monday to Sunday. The difference from the weekly target does too. The difference from the daily target counts the days worked.
- A shift belongs to the day it started for average start and finish times.
- A range that is still running is compared with as many days of the range before it.
- Manager reports use each project's own timezone, and count time once it has ended.

Who can see it:

- The owner, and a project's managers and tech lead, always see the time on it. They never see breaks or labels.
- Each person chooses who else sees their time: **Only me** (the default), **My project team**, **Chosen people** or **Everyone at Nasken**. One entry can have its own setting. A label's name is never shown to anyone else.
- Deleting an employee leaves their time in place, so that the project's totals stay right.
- Row Level Security enforces this, for the owner too. Whoever runs the database can technically read everything, and the privacy page says so.

## To-dos, the timeline and the calendar

**To-dos** are a personal list: a title, with notes, a due date and a project if wanted. Nobody can add to someone else's.

**Timeline** shows a day or a week, in the viewer's timezone: their own lane first, then one for each person who has shared something with them. Project meetings and report due dates are in the viewer's own lane. Managers and tech leads also see lanes for the time on their projects.

- **Sharing** works the same for time and to-dos: one setting for each kind, and any item can have its own. To-dos start as **Only me**, for the owner too, and a project on a to-do does not share it.
- Shared items are read-only. "My project team" always means the team as it is now.
- The database decides who sees what: Row Level Security for the tables, and the same check inside the `timeline` function. A test runs every setting against every kind of viewer, through both.
- A running clock is shown only to the person whose it is.

**Calendar** has month, week and day views of the person's own events, their to-do due dates and their projects' meetings, with what others share with them. Events have a title, a start and end or whole days (up to 60), and optionally a project, a location or link, and notes. There are no repeating events.

- Events use the same **sharing** as time and to-dos, plus **as busy**: others see a Busy block and nothing else. The table can't hide some columns of a row, so a busy event can't be read from `events` at all; the busy block comes only from the `timeline` function.
- Events are saved through `save_event`, which reads the times in the person's own timezone.
- **Subscribe**: each person can make a private iCalendar link for Google Calendar, Outlook or a phone, with their own events, open to-dos and their projects' meetings. Only a SHA-256 hash of it is stored, so it is shown once. A new link ends the old one, and it can be turned off. `/api/calendar/<link>.ics` reads it with the secret key through `lib/privileged.ts`, and works only while its owner has access. The app never connects to anyone's own calendar.

Phones can add the app to the home screen, where it opens without the browser around it.

## Work items, blockers and Catch-up

- **Work items** are requests of any kind, separate from to-dos, which stay personal. Anyone in a project asks someone there (its active employees, anyone with access to it, or the owner) with a title, details and a due date. The default is 2 working days, Monday to Friday in the project's timezone, set per project under **Settings > Work items**.
- The person asked marks it **Start**, **Mark done** or **Decline** (with a reason). Both people can **Add update**. The person who asked can reassign or cancel it. Every change is kept with who and when, and nothing is deleted.
- **Who sees an item:** the two people, editors of the project, and its managers and the owner. **My work** lists only what is assigned or escalated to you, and what you wait on.
- **Overdue** is worked out when a page is read. An overdue item shows under **Escalated** for the project's managers and the owner. The daily job records the escalation once and, if email is set up, sends each of them one digest.
- **Blockers:** anyone in a project raises one, and everyone there sees it. **I'm on it** gives that person a work item linked to it, and marking that done resolves the blocker. The person who raised it or a manager can also resolve or reopen it, with a note.
- **Catch-up** shows what happened since you last pressed **Mark as caught up**, or in days you choose, grouped by day in your own time zone, with what is waiting on you and what you're waiting on.
- Each project has a **Work** tab: overdue and open items, open and resolved blockers, and the history with filters, as a CSV download.
- When someone leaves, the open items they were asked for go back to whoever asked, with a note saying why. Items they asked for stay for a manager to reassign, and their blockers stay open. The leaver summary lists both.

## Feedback

- **Send feedback**, at the bottom of everyone's menu, opens `/feedback/new`. Choose **Something is broken** or **Idea or new feature**, a title, details, and how much it affects your work, with an optional PNG or JPEG screenshot up to 5 MB.
- The form shows what is sent with it before sending: the page you came from (a path on this site, never a full address), the app version (`VERCEL_GIT_COMMIT_SHA`, short), your time zone and your browser. Nothing else is collected.
- Screenshots go straight from the browser to the private `feedback` storage bucket, through a one-time upload link made for the sender, so a large file never passes through the app's server. Only the sender and the owner can read them, through links that work for five minutes.
- **My feedback** (`/feedback`) lists your requests with their status and last reply. A dot on **Send feedback** means the owner replied or changed a status since you last opened it. If email is set up, you also get an email.
- The owner's **Feedback** inbox (`/feedback/inbox`) has every request, with filters, search and a CSV download. **Copy for Claude Code** copies a ready-to-paste prompt without the sender's name or email. A request set to done can carry the pull request link, which the sender sees as "Fixed in".
- Locally, storage is switched on in `supabase/config.jsonc`. On the hosted project, the migration creates the bucket and its policies.

## Knowledge

- **Knowledge** (`/knowledge`) holds the company's rules, best practices and how-tos. It has a search, **Required reading** the viewer hasn't confirmed, sections in the order managers set (none to start with), each project's pages under its name, and **Recently updated**.
- A page is for the **Company** or for one project. A project's pages are read by its people, its managers and the owner, and linked from its home. People who have left lose access after their last working day.
- The owner and managers create, edit, publish, archive and order sections and pages; a project's tech leads do this for its pages. Anyone else writes a draft or presses **Suggest an edit**, and a reviewer publishes it, asks for changes or declines it from **To review**. The writer follows it under **My drafts**.
- Pages are Markdown, shown without any raw HTML; links open in a new tab with `rel="noreferrer"`, and only http(s), mailto and site links work. Images are PNG or JPEG up to 5 MB in the private `knowledge` bucket.
- **History** keeps every version and compares any two; restoring makes a new version. A page can be required reading for everyone or one project's people. Each edit is a **Small fix** (confirmations stay) or **Changed the rules** (everyone confirms again). **Who has read it** lists confirmations, with a CSV download. If email is set up, people get one email when a required page is published or its rules change.
- Each page has **Questions**; publishers accept an answer and can add it to the page.

## When someone leaves

- **Mark as left:** on the person's page, the owner or a manager with Edit on their project enters the last working day, which can be in the past or to come, and an optional private note. Only the owner and managers read the note. The owner marks managers as left on **Managers**.
- **From the day after:** they can't sign in, and see "Your access ended on" that day instead. Any tech lead or manager access ends. Review requests waiting for them are cancelled, they leave team email, and meetings after that day never count as missed. A daily job archives them.
- **Kept:** attendance, meetings, reports, time, to-dos and events shared with others, pull requests and reviews (by GitHub username), review requests, email records, files and the audit log, all with their name. What they kept private stays private: nobody can open it.
- **Restore** brings the same person back with all their history. A tech lead level is not given back.
- **Leaver summary:** a page for each former employee, for managers, with projects and dates, roles and access, attendance per project, hours by project and month, weekly reports, pull requests, review requests, emails (subjects only) and files. **Save as PDF** prints it with nothing else on the page. **Download CSV files (zip)** gives one file for each part.
- **People > Archived** lists former employees with their last working day.
- **Delete** is for records added by mistake. The owner can delete only someone with no attendance, reports, time, reviews or emails. Otherwise the page explains why and offers **Mark as left**.
- **Retention:** under **People > Archived**, the owner can choose how many years to keep former employees' records. With no number, nothing is removed. When the time is up, the daily job replaces their name, email, phone, notes, private items and time notes with "Former employee #N". Counts, hours and dates stay, so totals still add up. **Erase personal details now**, on the leaver summary, does the same straight away for someone who asks to be erased.

## Project files

Each project has a list of links to its files, such as a spec in Google Drive. The app keeps only the link and never opens it.

- **Links don't give access.** Share the file or folder itself with the people who need it.
- Managers see the list in the project's **Files** and can change any link. Employees see it under **My project**, can add links, and can change only their own.
- Links must start with `https://`. The real domain is shown next to each title.
- The audit log keeps the address of every link added, changed or deleted.

## Pages

- **Managers** start from **Projects**: one row for each, with today's meeting, attendance over 30 days, reports due this week and people. **People** lists everyone in the projects they can see.
- Each project has tabs for its meetings, people, reports, weekly reports, files and settings. Its overview shows who needs attention and the **register**: everyone's marks at the last 12 meetings. Cancelled meetings are on it, and one still being recorded today is not.
- **Employees** start from **My project**: the next meeting, this week's report, their own register and the newest files. They can see their project's description and schedule.
- **Reports this week** are the ones that fall due this week, so they cover the week before.
- Old addresses lead to the new pages.

## How reports count

- **Expected** for an employee: meetings held from their start date to the day they were archived, plus any meeting where they were ticked.
- **Attendance %** is attended ÷ expected. For a project it is all ticks ÷ all expected, not an average of the employees' percentages.
- **Cancelled and not recorded** dates are counted apart, and never as missed.
- **Scheduled** covers dates up to today. Today counts once its meeting is started or cancelled. **Held** includes unscheduled meetings, so it can be higher than scheduled.
- Weeks run from Monday to Sunday. Only meetings inside the chosen period count, so a week at its edge can be partial.
- In CSV files, text that starts like a formula gets a leading `'`. Excel files store it as text instead.

Figures come from one SQL function, `attendance_report`. The register needs cancelled meetings too, so it has its own, `meeting_register`, and a test checks that both give the same rates.

## Design

- **Colours, type and shape** are set once, in `app/globals.css`. A unit test checks the contrast of every colour pair in light and dark.
- **Components** in `components/ui` come from [shadcn/ui](https://ui.shadcn.com), on Radix primitives, and use those colours. Icons are from Lucide.
- **Theme:** light unless someone chooses Dark or Match my device, from the account menu or the foot of the sign-in page. The choice is kept in a cookie and read on the server, so the page never flashes the wrong colours.
- **Logo:** replace `public/logo.svg` with a square SVG, then run `npm run icons` to remake the browser and phone icons from it.

## Run it on your computer

You need Node.js 22.18 or later (CI uses 24) and Docker.

1. Run `npm ci`.
2. Run `npm run db:start`. It starts a local Supabase on ports 553xx and prints its URL and publishable key.
3. Copy `.env.example` to `.env.local` and fill in those two values.
4. Optional: run `npm run db:seed` to add a demo project with 30 made-up employees and eight weeks of meetings. It writes only to the local database, and refuses to run in production or on Vercel.
5. Run `npm run dev` and open <http://localhost:3000>.

To sign in with Google locally, create `supabase/.env` with the two values described at the end of `.env.example`, using the "preview and local" OAuth client from step 2 below. Then run `npm run db:stop` and `npm run db:start`.

### Checks

| Command | What it does |
| --- | --- |
| `npm run lint`, `npm run typecheck` | Code checks |
| `npm test` | Unit tests, and access rules tested through the local Supabase API |
| `npm run build && npm run test:e2e` | Browser tests at 360px. First run `npx playwright install chromium` |
| `npm run db:reset` | Rebuild the local database from the migrations |
| `npm run db:types` | Regenerate `lib/database.types.ts` after changing a migration |

Google's own sign-in screen is not automated. Check it by hand after setup.

If tests fail with "Cannot find native binding", delete `node_modules` and run `npm ci`. It is a known npm bug.

## Set up the hosted app

**Production** is the only hosted environment for now. Vercel deploys `main` and nothing else, and changes are tested locally and in CI before merging.

The steps below also cover an optional **preview** environment, with its own Supabase project and made-up data. Skip everything marked preview unless you are [turning previews on](#turn-preview-deployments-on-optional).

### 1. Supabase projects

1. In the [Supabase dashboard](https://supabase.com/dashboard), check how many active projects you have. The free plan allows two. This app needs one, or two with previews.
2. Create `attendance-production`, and `attendance-preview` if you want previews. Choose the Mumbai region (`ap-south-1`) if your users are in India; the region cannot be changed later. Save each database password in a password manager.
3. Note each project's reference: the 20 letters in `https://<ref>.supabase.co`.
4. In each project, open **Authentication > Sign In / Providers** and **turn the Email provider off**. Leave Phone and anonymous sign-ins off. Google must be the only way in.
5. Apply the migrations from this repository. If you have a preview project, start with it:

   ```sh
   npx supabase login
   npx supabase link --project-ref <preview-ref>
   npx supabase db push --remote --dry-run   # shows what will run
   npx supabase db push --remote
   ```

   Then repeat `link` and `db push` with `<production-ref>`. Without `--remote`, `db push` changes only your local database.

   **Do this for every project, including one created through Vercel's Supabase integration.** The integration creates an empty database: no tables, no access rules and no owner. Deploying on Vercel never applies migrations, so sign-in cannot work until you run `db push`.

   Push before anyone signs in. The migrations do not create profiles for accounts that already exist. Such an account has no access until it signs in with Google again.

### 2. Google sign-in

In the [Google Cloud console](https://console.cloud.google.com), create a project and open **Google Auth Platform**.

1. **Audience:** choose **External**, then publish the app (**In production**). While it is in testing, only listed test users can sign in.
2. **Branding:** enter an app name and support email, and add `https://<your-production-domain>/privacy` as the privacy policy. Uploading a logo starts a Google review, so leave it out at first.
3. **Data Access:** add only `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`.
4. **Clients:** create two OAuth clients of type **Web application**. JavaScript origins can stay empty.

   | Client | Authorised redirect URIs |
   | --- | --- |
   | Attendance production | `https://<production-ref>.supabase.co/auth/v1/callback` |
   | Attendance preview and local | `https://<preview-ref>.supabase.co/auth/v1/callback` and `http://127.0.0.1:55321/auth/v1/callback` |

5. In each Supabase project, open **Authentication > Sign In / Providers > Google**, turn it on, and paste the matching client ID and secret.

### 3. Vercel

1. Choose **Add New > Project** and import `NaskenAI/attendance`. If it is not listed, give the Vercel GitHub App access to it in the NaskenAI organisation.
2. Set **Framework Preset** to **Next.js**. Keep the other build settings.
3. Add the environment variables:

   | Name | Production | Preview |
   | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<production-ref>.supabase.co` | `https://<preview-ref>.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | production publishable key | preview publishable key |
   | `PRODUCTION_SUPABASE_PROJECT_REF` | `<production-ref>` | `<production-ref>` (the same) |
   | `PRIVACY_CONTACT_EMAIL` (optional) | a public contact address | the same |

   The publishable key is in Supabase under **Project Settings > API Keys**. A secret key is needed only for [GitHub activity](#github-activity-optional) and [weekly report emails](#email-optional).
   If you connected Supabase through Vercel's integration, it also adds secret keys and `POSTGRES_*` variables. Delete them: the app uses only the variables named in this README.
4. On the **Environment Variables** page, tick **Enable access to System Environment Variables**. Builds stop without it, because the app could not tell a preview from production.
5. **Opt out of AI model training** in your Vercel team settings before adding real employees. On Hobby, [Vercel's terms](https://vercel.com/legal/terms) allow it to train AI models on your content, and to share it with others for that, unless you opt out.
6. Deploy. Environment variable changes apply only to new deployments.

### 4. Supabase redirect URLs

In each Supabase project, open **Authentication > URL Configuration**.

| Setting | Production project | Preview project |
| --- | --- | --- |
| Site URL | `https://<your-production-domain>` | `http://localhost:3000` |
| Redirect URLs | `https://<your-production-domain>/auth/callback` | `https://*-<vercel-account-slug>.vercel.app/auth/callback` and `http://localhost:3000/auth/callback` |

`<your-production-domain>` is the domain Vercel shows for production, such as `attendance-abc.vercel.app`. `<vercel-account-slug>` is the last part of any preview address: `attendance-git-some-branch-<slug>.vercel.app`.

Keep the preview pattern out of the production project.

### 5. Check it

1. Open the production site and sign in with the owner account. You should see **Owner** under your name and a **Managers** link straight away.
2. In a private window, sign in with a different Google account. You should be asked how you will use Attendance. Choose **Request manager access**.
3. Approve that account under **Managers**, then choose **Check again** in the private window.
4. With previews on, repeat on a preview deployment. Its users are separate from production's.

### Turn preview deployments on (optional)

`vercel.json` switches off deployments for every branch except `main`, because there is no preview database. To turn them on:

1. Create the preview Supabase project and follow steps 1, 2 and 4 for it.
2. In Vercel, add the **Preview** variables from step 3. They must point at the preview project. The build stops if they point at production.
3. Delete the `git` part of `vercel.json`, but keep `crons`, and merge that change. Branches created after that get a preview for each push.

### Email (optional)

Without this, no emails are sent, manager pages say that email isn't set up, and everything else works. New access requests then appear only under **Managers**.

1. Create a [Resend](https://resend.com) account. Under **Domains**, add a domain you own. Resend recommends a subdomain, such as `mail.example.com`. Add the DNS records it shows at your domain's provider, and wait until it is verified.
2. Leave open and click tracking **off** for the domain. That is the default.
3. Create an API key with sending access only, limited to that domain. [Team email](#team-email-optional) needs full access instead, because it also reads replies.
4. Create a Supabase secret key as in step 4 of [GitHub activity](#github-activity-optional), unless you already have one. Access request emails work without it; weekly report emails do not.
5. Make a long random secret for the daily job, for example with `openssl rand -hex 32`.
6. In Vercel, add these for **Production** only, mark all except the sender as sensitive, then redeploy:

   | Name | Value |
   | --- | --- |
   | `RESEND_API_KEY` | the key from step 3 |
   | `EMAIL_FROM` | a sender on that domain, such as `Attendance <attendance@mail.example.com>` |
   | `SUPABASE_SECRET_KEY` | the key from step 4 |
   | `CRON_SECRET` | the secret from step 5 |

7. After the deployment, open the project's cron jobs in Vercel's settings. `/api/cron/emails` should be listed. Running it by hand is safe.

If you set this up before `EMAIL_FROM` existed, `ACCESS_REQUEST_EMAIL_FROM` still works. Add `EMAIL_FROM`, then delete the old one.

### Team email (optional)

Do [Email](#email-optional) first. Without this, the **Email** tab says that email isn't set up.

The addresses are in `lib/team-email.ts`: emails leave from `team@updates.nasken.ai`, and replies arrive at `team.nasken.ai`.

1. In Resend, under **Domains**, check that `updates.nasken.ai` is verified for sending.
2. Add a second domain, `team.nasken.ai`, and turn on **receiving** for it. Add the records Resend shows at your DNS provider. The MX record's host must be `team`.

   **Never put this MX record on `nasken.ai` itself.** Company email would stop reaching Google.
3. Under **Webhooks**, add `https://<your-production-domain>/api/webhooks/resend` with these events: `email.received`, `email.sent`, `email.delivered`, `email.bounced`, `email.complained`, `email.failed` and `email.suppressed`. Copy its signing secret.
4. Create an API key with **full access**. A sending key cannot read replies.
5. In Vercel, for **Production** only and marked as sensitive, set `RESEND_API_KEY` to that key and `RESEND_WEBHOOK_SECRET` to the signing secret. Redeploy.
6. Check it with a test project: email a teammate, have them reply with an attachment, answer from Gmail, and have them reply again. Then write one in Gmail with the log address in Bcc. All five should appear in the Email tab, and each of you should see one thread.

### GitHub activity (optional)

Without this, project and report pages say that GitHub isn't connected, and everything else works.

1. **Create the GitHub App.** As an owner of the NaskenAI organisation on GitHub, open the organisation's **Settings > Developer settings > GitHub Apps** and choose **New GitHub App**.

   | Setting | Value |
   | --- | --- |
   | GitHub App name | any free name, such as `NaskenAI Attendance` |
   | Homepage URL | `https://<your-production-domain>` |
   | Callback URL | `https://<your-production-domain>/my/github/callback` |
   | Expire user authorization tokens | on |
   | Request user authorization (OAuth) during installation | **off** |
   | Enable Device Flow | off |
   | Webhook: Active | **off** |
   | Repository permissions | **Contents: Read-only** and **Pull requests: Read-only**. Metadata: Read-only is added by itself. Nothing else. |
   | Where can this GitHub App be installed? | **Only on this account** |

2. On the app's page, note the **App ID** and **Client ID**. Generate a **client secret** and a **private key**. The key downloads as a `.pem` file.
3. **Install it.** Choose **Install App** in the app's menu, then NaskenAI, then **Only select repositories**, and pick the ones your projects use. The number at the end of the address of the page you land on (`.../settings/installations/<number>`) is the installation ID.
4. **Create a Supabase secret key** in the production project under **Project Settings > API Keys**, in the section for secret keys. Use it for this app only, so that you can delete it without affecting anything else. Weekly report emails use the same key.
5. In Vercel, add these for **Production** only, mark everything except the IDs and model as sensitive, then redeploy:

   | Name | Value |
   | --- | --- |
   | `GITHUB_APP_ID` | the App ID |
   | `GITHUB_APP_INSTALLATION_ID` | the number from step 3 |
   | `GITHUB_APP_CLIENT_ID` | the Client ID, which is not the App ID |
   | `GITHUB_APP_CLIENT_SECRET` | the client secret |
   | `GITHUB_APP_PRIVATE_KEY` | everything in the `.pem` file, including the first and last lines |
   | `SUPABASE_SECRET_KEY` | the key from step 4 |
   | `ANTHROPIC_API_KEY` (optional) | turns on AI summaries |
   | `ANTHROPIC_MODEL` (optional) | a model to use in place of `claude-haiku-5-5` |

6. Delete the `.pem` file from your computer. You can generate a new one at any time.

To read a repository that belongs to another GitHub account or organisation, change the app to allow **Any account**. An owner over there then has to install it and choose the repository.

### Updating the hosted database

Deploying never changes the database. When a pull request adds files to `supabase/migrations`, apply them just **before** merging, because the new code needs them:

```sh
npx supabase link --project-ref <production-ref>
npx supabase db push --remote --dry-run   # should list only the new files
npx supabase db push --remote
```

If a migration renames tables, the version already running stops working until the new one is deployed. Merge straight after the push.

### Custom domain (optional)

Add the domain in Vercel (for example `attendance.nasken.ai`) and create the DNS record Vercel shows. Then update the production project's Site URL and Redirect URLs, and the privacy link in Google.

## Plans and limits

| Service | Plan | What can stop the app |
| --- | --- | --- |
| Vercel | Hobby | [Personal or non-commercial use only](https://vercel.com/legal/terms). Vercel may disable a Hobby deployment at its discretion, or pause an account that goes over its limits. |
| Supabase | Free | Pauses after a week without activity. 500 MB database, no automatic backups, two active projects. |

For business use, plan on **Vercel Pro** ($20 per developer a month) and **Supabase Pro** (from $25 a month). Prices were checked in December 2026.

Before real data goes in, set up the separate private repository `attendance-ops`. It keeps the production project awake and takes encrypted nightly backups. Until its first backup has run and you have restored it once, **there are no backups**.

## Changing the owner

The address is defined once, in the SQL function `private.super_admin_email()`. Nothing in the app can change it. To move it, the new person must have signed in once; then add a migration:

```sql
create or replace function private.super_admin_email() returns text
language sql immutable set search_path = ''
as $$ select 'new.person@example.com'::text $$;

-- The order matters: only one owner can exist at a time.
update public.profiles set role = 'admin' where role = 'super_admin';
update public.profiles set role = 'super_admin' where email = private.super_admin_email();
```
