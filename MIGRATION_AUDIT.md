# Moving from Supabase to Neon: audit

Written December 2026. Schema facts come from replaying the 35 files in `supabase/migrations` on an empty Supabase. **They are not yet confirmed against the live database**: the dashboard showed about 50 tables and the replay has 53. `node --env-file=.env.local scripts/move-data.mts check` compares the two, and nothing may be moved until it finds no differences.

This repository is public, so nothing here names a person, an account or a key.

## Summary

- The app uses Supabase for three things: the database behind its API, Google sign-in, and two private image buckets. It uses no Edge Functions, Realtime, `pg_cron`, `pg_net` or Vault.
- Every database call is made on the server. The browser never talks to Supabase, except to upload or open an image through a signed link.
- Almost all rules live in Postgres: 83 access policies and 344 functions. **They move unchanged.** Rewriting them in the app would have been the largest risk in this project.
- No email, GitHub or calendar address points at Supabase, so none has to change.

## What was found

| Area | Finding |
| --- | --- |
| Framework | Next.js 16.5 with React 19, on Vercel. Only `main` deploys. One daily cron job, `/api/cron/emails` |
| Data calls | About 164 function calls (153 different functions) and 90 table queries over 27 tables, all in server code |
| Tables | 53 in `public`, 1 in `private`. Row Level Security is on for all of them |
| Rules | 79 policies on 51 tables, and 4 on stored files. `calendar_links` and `email_reply_addresses` have none on purpose: only functions reach them |
| Functions and triggers | 182 functions in `public`, 162 in `private`. 35 triggers on the app's tables, 2 on Supabase's sign-in tables |
| Sign-in | Google only, through Supabase Auth: `app/auth/actions.ts`, `app/auth/callback/route.ts`, `lib/auth.ts`, `proxy.ts` |
| Secret key | Used in one file, `lib/privileged.ts` |
| Files | Private buckets `feedback` and `knowledge`, PNG or JPEG up to 5 MB. Usage was 0 |
| Integrations | Resend, a GitHub App, Anthropic (optional) and a calendar feed. All use the app's own address |
| Other Supabase project | Nothing in the code refers to it |

## Two things to know today

1. **There are no backups.** The private repository `attendance-ops` was meant to make one every night, but every run fails because its `PRODUCTION_DB_URL` secret was never set.
2. **The live app does not use the database password.** It uses the project's address and API keys. Resetting the password therefore breaks nothing that works today. If you still have it, there is no need to reset it. Look for `POSTGRES_*` variables in Vercel first: the README says to delete them, and no code reads them.

## Decisions

| Question | Decision | Why |
| --- | --- | --- |
| Where do the rules live? | In Postgres, as now | They are tested, and they also hold if the app has a bug |
| How does the app reach the data? | Neon's Data API, with the same query code | It speaks the same language as Supabase's API, so the queries did not change |
| Who signs people in? | Better Auth, inside the app, Google only | Neon's managed Auth allows no triggers on its tables and documents no way to import people with chosen ids. The app needs both |
| What happens to user ids? | They stay the same | Ids are also inside lists, the audit log and file names. People are matched by Google account number, so nobody is matched by email alone |
| Files | Neon Object Storage, private | The policies stay in Postgres, and the app signs a link only after asking them |

What changed in the code: `lib/database/` replaces `lib/supabase/`, `lib/sign-in.ts` and `lib/private-files.ts` are new, and `db/migrations/` holds the schema. `RULES_MAP.md` lists every rule.

## Risks

| Risk | What limits it |
| --- | --- |
| The live schema is not what the repository says | `check` compares every column, policy, function, trigger, constraint and permission |
| A row is lost or damaged on the way | `restore` compares a checksum of every table and undoes everything if one differs |
| Someone changes data on Supabase during the switch | `late` names every table that changed after the backup |
| A test key opens live data | Neon accepts a key registered anywhere in a project on **all** its branches. This was tested. `scripts/neon-branch.mts` refuses to set up production while a test key exists, and the other way round |
| The owner's database address reaches the app | It skips every access rule. The app never reads `DATABASE_URL`, and its own sign-in role reaches no app table |
| The free allowance runs out | 100 compute hours a month is 400 hours awake at the smallest size. Neon is set to grow to eight times that size, which would use it eight times faster. `CUTOVER.md` lowers the limit |
| The first page after a quiet spell is slow | Neon sleeps after 5 minutes. This cannot be turned off on the free plan |
| No scheduled backups on Neon Free either | It keeps 6 hours of history. Point `attendance-ops` at Neon before relying on it, using `pg_dump` 18 |
| Postgres goes from 17 to 18 | The full schema loads, and all tests run on 18 |

Vercel's Hobby plan is for personal or non-commercial use. That was so before this move, and it still needs a decision.

## Effort

The code, the tests and the rehearsal with made-up data are done. What is left is mostly waiting for a person: about an hour for settings and testing with two people, and about an hour of quiet time for the switch.

## What only a person can do

1. Give the scripts a read-only path to Supabase (`SUPABASE_DB_URL` in `.env.local`).
2. Add return addresses in Google Cloud, and copy the client ID and secret.
3. Set the variables in Vercel.
4. Test as one employee and one manager.
5. Approve each step of `CUTOVER.md`.
