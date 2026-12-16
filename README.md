# Attendance

A web app for taking class attendance, with Google sign-in and admin approval.

**This repository is public.** Never commit secrets, keys, database dumps or real student data.

**Status:** phase 2 of 5. Sign-in, admin approval, classes, students and the audit log are built. Marking attendance and reports follow.

## How access works

| Role | Can do |
| --- | --- |
| `super_admin` | Everything, including approving admins, reading the audit log and permanently deleting students. One permanent account. |
| `admin` | Manage every class, student and attendance record. |
| `pending` | See a waiting page and edit their own access request. |
| `rejected`, `revoked` | See a "not approved" page. |

The rules are enforced in Postgres with Row Level Security, so they also hold for someone calling the Supabase API directly. Roles are read from the database on every request, so revoking an admin takes effect at once.

## Adding many students

Open **Students > Add many** and paste one student per line, or choose a CSV file of up to 500 students.

- Lines can be `name` or `roll number, name`. Two columns copied from a spreadsheet also work.
- If the first row has a **Name** heading, and optionally **Roll number**, the columns can be in any order and others are ignored.
- The preview shows every row before anything is saved. Roll numbers already in the class are blocked, including those of archived students. Repeated names are left out unless you tick them.
- Either every ticked row is added or none is.

## Run it on your computer

You need Node.js 22.18 or later (CI uses 24) and Docker.

1. Run `npm ci`.
2. Run `npm run db:start`. It starts a local Supabase on ports 553xx and prints its URL and publishable key.
3. Copy `.env.example` to `.env.local` and fill in those two values.
4. Optional: run `npm run db:seed` to add a demo class with 30 made-up students. It writes only to the local database, and refuses to run in production or on Vercel.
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

You will have two Supabase projects. **Production** holds real data. **Preview** holds made-up data and serves every Vercel preview. The seed script does not run there, so add a test class through the app.

### 1. Supabase projects

1. In the [Supabase dashboard](https://supabase.com/dashboard), check how many active projects you have. The free plan allows two, and this app needs both.
2. Create `attendance-production` and `attendance-preview`. Choose the Mumbai region (`ap-south-1`) if your users are in India; the region cannot be changed later. Save each database password in a password manager.
3. Note each project's reference: the 20 letters in `https://<ref>.supabase.co`.
4. In each project, open **Authentication > Sign In / Providers** and **turn the Email provider off**. Leave Phone and anonymous sign-ins off. Google must be the only way in.
5. Apply the migrations from this repository. Start with preview:

   ```sh
   npx supabase login
   npx supabase link --project-ref <preview-ref>
   npx supabase db push --remote --dry-run   # shows what will run
   npx supabase db push --remote
   ```

   Then repeat `link` and `db push` with `<production-ref>`. Without `--remote`, `db push` changes only your local database.

   **Do this for every project, including one created through Vercel's Supabase integration.** The integration creates an empty database: no tables, no access rules and no super admin. Deploying on Vercel never applies migrations, so sign-in cannot work until you run `db push`.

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

   The publishable key is in Supabase under **Project Settings > API Keys**. Do not add a secret or `service_role` key.
4. On the **Environment Variables** page, tick **Enable access to System Environment Variables**. Builds stop without it, because the app could not tell a preview from production.
5. **Opt out of AI model training** in your Vercel team settings before adding real students. On Hobby, [Vercel's terms](https://vercel.com/legal/terms) allow it to train AI models on your content, and to share it with others for that, unless you opt out.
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

1. Open the production site and sign in with the super admin account. You should see "super admin access" and an **Admins** link straight away.
2. In a private window, sign in with a different Google account. You should see "Request received, waiting for approval".
3. Approve that account under **Admins**, then choose **Check again** in the private window.
4. Repeat on a preview deployment. Its users are separate from production's.

### Custom domain (optional)

Add the domain in Vercel (for example `attendance.nasken.ai`) and create the DNS record Vercel shows. Then update the production project's Site URL and Redirect URLs, and the privacy link in Google.

## Plans and limits

| Service | Plan | What can stop the app |
| --- | --- | --- |
| Vercel | Hobby | [Personal or non-commercial use only](https://vercel.com/legal/terms). Vercel may disable a Hobby deployment at its discretion, or pause an account that goes over its limits. |
| Supabase | Free | Pauses after a week without activity. 500 MB database, no automatic backups, two active projects. |

For business use, plan on **Vercel Pro** ($20 per developer a month) and **Supabase Pro** (from $25 a month). Prices were checked in December 2026.

Before real data goes in, a separate private repository, `NaskenAI/attendance-ops`, will keep the production project awake and take encrypted nightly backups. Until it exists and a restore has been tested, **there are no backups**.

## Changing the super admin

The address is defined once, in the SQL function `private.super_admin_email()`. Nothing in the app can change it. To move it, the new person must have signed in once; then add a migration:

```sql
create or replace function private.super_admin_email() returns text
language sql immutable set search_path = ''
as $$ select 'new.person@example.com'::text $$;

-- The order matters: only one super admin can exist at a time.
update public.profiles set role = 'admin' where role = 'super_admin';
update public.profiles set role = 'super_admin' where email = private.super_admin_email();
```
