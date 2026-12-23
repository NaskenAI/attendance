# Switching from Supabase to Neon

> [!WARNING]
> **Changing `main` on GitHub is the deploy.** Vercel puts every change to `main` on the live site by itself. Do not push to `main`, merge the pull request, or turn on auto-merge until all of these are true:
>
> 1. The final copy is in Neon production, and every table matched.
> 2. The Vercel environment variables for Neon are in place.
> 3. The live site's return address is in the live Google client (done).
> 4. The owner has approved this step, at that moment. An earlier approval does not count.
>
> Pushing the `migrate-to-neon` branch is safe: only `main` deploys.

Each step needs the owner's approval. **Supabase is only read, never changed**, and stays as the way back for at least 30 days.

**Until the switch, nothing changes on the live site:** it stays on Supabase, nothing is deployed to Vercel, and Neon's production branch stays empty. Only the Supabase project the app uses is involved. The company's other Supabase project has nothing to do with it and is never touched.

| Stage | State |
| --- | --- |
| Compare, back up, and copy real data to the test branch | Done on 23 December 2026: no differences, and every table matched |
| Sign-in test on one computer | Done on 23 December 2026: owner, manager and employee all passed |
| Test branch and its key removed. Neon production set up, with one key and at most 0.5 CU | Done on 23 December 2026 |
| Final copy into Neon production | Done on 23 December 2026: every table matched. Run `$MOVE late` just before the deployment, and copy again with `--replace` if it names a table |
| Vercel variables for Neon | Waiting |
| Return addresses in the live Google client | Done on 23 December 2026 |
| The deployment, then tests on the live site | Waiting for approval |
| Nightly backups of Neon production | Straight after the switch |
| Delete the Supabase project | After 30 days, only if the owner says so |

Names used below: `<domain>` is the live site's domain. `$MOVE` is `node --env-file=.env.local scripts/move-data.mts`.

## Before the day

Sign-in test on one computer: run `npm run dev:neon-test` and open <http://localhost:3000>. The manager and the employee each sign in there in a private window, and check that they see their own projects and records, and nothing else.

1. **Rehearse with real data** on the test branch (`$MOVE backup`, then `$MOVE restore migration-test --replace`), and test there as one employee and one manager. Leave `RESEND_API_KEY` unset while testing: the copy holds real addresses, and emails would reach real people. Email is therefore tested on the live site, below.
2. **Check the schema:** `$MOVE check` must end with "The live schema is the one in this repository."
3. **Google Cloud: return addresses added on 23 December 2026.** The live client, **Attendance production (Supabase)**, now allows `/api/auth/callback/google` on both of the site's addresses: `https://attendance.nasken.ai` and its `vercel.app` one.
   - The Supabase return address is still there, and must stay until 30 days after the switch. The live site and the way back both use it.
   - A second client secret was added for Vercel. Do not turn off or delete the first one, because Supabase uses it.
   - `<domain>` is `attendance.nasken.ai`. Pages opened at the `vercel.app` address go there by themselves, through a rule built from `APP_URL` (`lib/one-address.ts`). Set `APP_URL` before the deployment. `/api` answers at both, so the daily job, Resend's webhook and calendar links keep working.
   - The GitHub App already lists `https://attendance.nasken.ai/my/github/callback`.
4. **Remove every test branch and its key. Do not go live until this is done.** Neon accepts any key registered in the project on every branch, so a test key could reach production data.
   - Run `npm run db:branch migration-test -- --remove`, and the same for any other test branch. Deleting a branch in the console is not enough: its key stays registered.
   - The next step refuses to run while any key is left, and lists it. Production then gets a new key of its own.
   - After step 5, run `npx neon@latest api /projects/<project-id>/jwks`. It must list exactly one key, and its address must contain the production branch's id.
   - From then on, never make a test branch with a key in this project. Use a second Neon project.
5. **Set up production on Neon:** `npm run db:branch production -- --production`. It writes `.env.neon-production`.
6. **Limit the compute size:** in the Neon console, open the production branch's compute, choose **Edit**, and set the maximum to 0.5 CU, so a busy day cannot use up the month's free hours.
7. **Vercel:** in **Settings > Environment Variables**, for **Production**, add everything in `.env.neon-production`, then `APP_URL` (`https://<domain>`), `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, both from the **live** client. Mark the secrets as sensitive.
   - Copy the new Google secret straight from Google Cloud into Vercel. It goes nowhere else: not into a file, a chat or this repository.
   - Do not remove or change any Supabase variable. The way back needs them.
   - Do not redeploy. The live site keeps its old values until the next deployment.
8. **Open the pull request** from `migrate-to-neon`, with a title that starts with `[migration]`, and let CI pass. Do not merge.

## The switch

Pick a quiet hour. With 14 users, writes are not paused; the check for changed tables is what catches a late one. Avoid 3:30 to 4:30 UTC, when the daily job runs. The site stays up on Supabase until step 4, and **nothing stops people from saving**, so tell everyone when it happens. `late` names the table that changed, not the row.

1. **Final backup:** `$MOVE backup`. It goes to `~/attendance-backups`, outside this repository. Check the size, the rows and "0 stored files". If there are stored files, stop: the script does not copy them.
2. **Load it:** `$MOVE restore production --production`. It must end with "Every table matches". If it stops, nothing was changed.
3. **Check for late changes:** `$MOVE late` must say that nothing has changed. If something has, run step 1 again, then step 2 with `--replace` at the end.
4. **Ask the owner, then merge the pull request.** This is the deploy: check the four points in the warning at the top first. Mark the pull request as ready, merge it, and Vercel deploys `main`.
5. **Check for late changes again** as soon as the new version is live: `$MOVE late`. If a table is named, someone saved during the deployment. Enter that change again by hand on the new site.

## Test the live site

Do this straight after the switch. Everyone has to sign in once more.

**Keep the rollback ready:** before starting, open the project in Vercel in another tab, at the production deployment with **Instant Rollback**. Deploy nothing else until this list is done, because Hobby can only go back one deployment.

First, sign-in and access. If any of these fails, go back at once.

- [ ] The `vercel.app` address leads to `attendance.nasken.ai`, and signing in from there works
- [ ] The owner signs in and sees **Owner** and **Managers**
- [ ] A manager sees only their projects, and starts and finishes a meeting in a test project
- [ ] An employee sees only their own attendance, saves a report and clocks in and out
- [ ] A new Google account gets the waiting page

Then email and GitHub. These were only tested against stand-ins, so this is their first real test.

- [ ] Email out: send one from a test project's **Email** tab to a teammate who expects it. It arrives, and the tab shows it as delivered
- [ ] Email back: the teammate replies, the reply is forwarded, and an answer from Gmail reaches them. All of it is in one thread in the tab
- [ ] In Resend, the webhook to `/api/webhooks/resend` shows successful deliveries
- [ ] GitHub: **Refresh from GitHub** works on a project with a repository
- [ ] GitHub: someone connects their account and comes back to the app, signed in

If only email or GitHub fails, decide between going back and fixing it: nothing people enter is at risk, but email replies that arrive meanwhile may need a resend from Resend's webhook page.

Last, the rest.

- [ ] Feedback with a screenshot can be sent and opened
- [ ] A calendar link made before the switch still works
- [ ] In Vercel, `/api/cron/emails` is listed. Look at its log after the next run

## Going back

Use this if people can't sign in or see wrong data, and it can't be fixed quickly.

1. In Vercel, open the project's overview. On the production deployment, choose **Instant Rollback**, then **Continue** and **Confirm Rollback**. The old version returns with its old variables and uses Supabase again. This takes a minute or two.
2. What people saved on the new site since the switch is on Neon only. Note it and enter it again.
3. Pushes to `main` no longer go live by themselves. When the problem is fixed, choose **Manage** on the same tile and promote the new deployment.

**On Vercel's Hobby plan, only the deployment just before the current one can be restored.** So do not deploy anything else until the tests above pass. After a second deployment, go back by reverting the merge on `main` instead: the Supabase variables are still in Vercel.

After a day of real use, going back would lose that day's work. From then on, fix problems on Neon.

## Straight after, and the next day

1. **Fix the nightly backup in `attendance-ops`, and prove it works.** Until this is done **there are no backups**, except for the file from the switch.
   - Change it for Neon: `pg_dump` 18, the sign-in tables `login."user"` and `login.account` in place of `auth.users` and `auth.identities`, and `migrations.applied` in place of `supabase_migrations.schema_migrations`. Leave out `login.session`.
   - Turn off its keep-alive job: Neon wakes by itself.
   - Set its `PRODUCTION_DB_URL` secret to the direct address of the production branch, not the pooled one.
   - Run the workflow once by hand. It must finish, and leave an encrypted file.
   - Restore that file into an empty database and compare the number of rows in each table.
2. Delete `.env.neon-production` from the computer.
3. Look at Neon's usage after a week: compute hours, storage and traffic.
4. For later testing, use a second Neon project, never a branch of the live one.

## The 30 days after

The Supabase project stays as the fallback. Change nothing in it.

- On the free plan, Supabase pauses a project after about a week without use, and the old site doesn't work while it is paused. If it is needed again, restore it in the dashboard first. Don't leave it paused for long: Supabase limits how long a paused project can be restored.
- The nightly backup of Neon has to work during this time: look at its runs each week, and restore one more backup before the 30 days end.

## After 30 days

Start only if the nightly backup works and a restore of it has been checked. **Ask the owner before each of these.**

1. Take the Supabase address out of the Google client, and rename the client. If a second secret was added, turn the first one off.
2. Remove `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SECRET_KEY` and `PRODUCTION_SUPABASE_PROJECT_REF` from Vercel.
3. Remove `@supabase/ssr` and `@supabase/supabase-js`, and the `supabase/` folder. Keep `@supabase/postgrest-js`, which talks to Neon's Data API, and the `supabase` command, which writes `lib/database.types.ts`.
4. Delete the Supabase project the app used, and only that one. First check that the backup file from the switch opens (`pg_restore --list full.dump`), and that a copy is kept somewhere other than one computer. **Keep that file**: it holds personal details, so store it encrypted.
