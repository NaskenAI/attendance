# For the Owner

The Owner sees every project and is the only one who manages managers. Everything in [For managers](/knowledge/guide/managers) applies too.

## Where things are

| Item | What it's for |
| --- | --- |
| **People** | Its **Managers** tab adds managers by email and organises them and their project access; **Requests** approves people waiting. |
| **Feedback** | Every bug report and idea people sent, with a count of new ones. |
| **Settings** | In the account menu. **Organisation** shows whether email is set up, how long records of former employees are kept, and the audit log. |

## Managers

1. Open [People](/employees). While someone waits, **Requests** shows a count: choose **Managers** or **Employees** there, and press **Approve** or **Reject**. **Rejected and revoked** lists earlier decisions.
2. Under **Managers**, choose **Current** and press **Revoke** to remove access, or **Mark as left**.
3. Under **Managers**, choose **Project access** to give each manager **None**, **View** or **Edit** for each project. A project's **People** tab has its own **Access** list too.
4. The [Audit log](/settings/audit), which lists who changed what, is under **Organisation** in Settings.

## Add a manager by email

Only you can do this. Managers can't add other managers.

1. Open [People](/managers?tab=current), choose **Managers**, then **Current**, and press **Add manager**.
2. Fill in **Full name** and **Google email**, and choose **None**, **View** or **Edit** under **Project access** for each project.
3. Press **Add manager**. When they sign in with Google using that email, they become a manager at once with exactly that access. There is no request to approve. Capital letters don't matter, but it must be the email Google confirms for that account.
4. If they had already signed in and are waiting under **Requests**, they become a manager straight away.
5. If the email was rejected or revoked before, you're asked first. Press **Yes, add them anyway** to go ahead.
6. An employee's email can't be a manager too. Use **Make manager** on their page instead.
7. When email is set up, they get an email with the app's address. Otherwise press **Copy sign-in instructions** and send them yourself.
8. Invites not used yet are listed under **Invited, not signed in yet**, with their access, who invited them and when. Press **Change access**, **Revoke** or **Copy sign-in instructions**. An invite lasts 30 days; after that, press **Renew**.
9. The [Audit log](/settings/audit) records each invite, change, renewal, revocation and use.

## Projects and tech leads

1. Press **New project** on [Projects](/projects) to add one.
2. On a project's **People** tab, choose a tech lead's access in the **Tech lead** column.
3. On a project's **People** tab, **Access** shows who else can see or change it.
4. To let a tech lead view other projects, open [People](/managers/access), choose **Managers**, then **Project access**. In their row, choose **View** for each other project. On projects other than their own, they can have only **None** or **View**, and **Edit all current projects** doesn't apply to them.
5. There they see what a manager with **View** sees, with names only: no email, phone, notes, employee ID or **Email** tab. They can't change anything. This access ends by itself when they stop being a tech lead, move project or leave, and the [Audit log](/settings/audit) records it.
6. Under **Settings**, press **Archive project** to close a project. Its records stay.

## The feedback inbox

1. Open [Feedback](/feedback/inbox). The count shows new requests.
2. Filter by **Type**, **Status**, **Impact** and **Sender**, or **Search titles and details**.
3. Open a request. Press **Reply**, or **Change status** and choose a **Status**. **Won't do** needs a reason.
4. When it's done, add the **Pull request link (optional)**. The sender sees it as **Fixed in**.
5. Press **Download CSV** to keep a copy.

## Copy for Claude Code

1. Open a request in the inbox.
2. Press **Copy for Claude Code**.
3. Paste it into Claude Code. It names no sender: only "an employee" or "a manager".

## Keep records of former employees

1. Open [Settings](/settings#organisation) and find **Organisation**.
2. Under **Keep records of former employees**, set **Years after the last working day**.
3. On a leaver's **Leaver summary**, **Erase personal details now** removes their name and details at once. This can't be undone.
