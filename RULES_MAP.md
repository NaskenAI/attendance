# Every access rule, before and after

**Result: all 83 rules on Supabase exist on Neon with the same text, and 3 were added for the server.** The comparison covered who a rule applies to, its condition and its check, between a replay of `supabase/migrations` and `db/migrations`. `scripts/move-data.mts check` makes the same comparison against the live database.

How a rule is enforced has not changed: the app sends each request as the signed-in person, and Postgres decides. What changed is who vouches for the person. Supabase used to sign that statement; now the app does, for five minutes at a time, in `lib/database/api.ts`.

## Rules outside the policies

| On Supabase | On Neon | Tested in |
| --- | --- | --- |
| Google is the only way in | Better Auth with Google as its only provider (`lib/sign-in.ts`). One address is open, `/api/auth/callback/google` | `tests/db/sign-in.test.ts` |
| An account counts only if Google verified the email and it has no password | Same function, `private.has_verified_google`, reading the new sign-in tables | `sign-in`, `profiles` |
| A new account gets a waiting profile, and the owner's address becomes owner | Same function and triggers, now on `login."user"` and `login.account` | `sign-in`, `profiles` |
| Access is checked again at every sign-in, so a changed address ends it | Same: every sign-in updates the account, which runs the triggers | `sign-in`, `employee-accounts` |
| Another Google account with the same address does not open an old account | Account linking is off | `sign-in` |
| Someone erased can never sign in as that account again | `private.erase_person` deletes their Google link and sessions | `leavers` |
| Pages need a signed-in person, and each role sees its own pages | `proxy.ts` and `lib/auth.ts`, with the role read from the database on every request | `tests/e2e/routes`, `access` |
| The secret key skips every rule, and is used in one file | The server role **no longer** skips rules. It has its functions and the three tables below. Still one file | `data-api`, `tests/unit/github` |
| Signed-out visitors reach no data | A request without a valid signed statement is refused | `data-api`, `permissions` |
| `calendar_links` and `email_reply_addresses` are closed to everyone | Same: Row Level Security with no policy | `calendar`, `team-email` |
| Who may run which function | Same permissions, compared one by one | `permissions` |
| Buckets accept only PNG and JPEG up to 5 MB | The upload link is signed for one exact size and type, and `confirm_upload` records what arrived. Neon refused a larger file and another type when tried | `feedback`, `knowledge` |

## Added for the server

On Supabase these needed no rule, because the secret key skipped them all.

| Table | Rule |
| --- | --- |
| `email_log` | the server records emails |
| `report_activity` | the server records activity |
| `github_accounts` | the server keeps usernames current |

## Rules on tables

Tested through the API in `tests/db/`, most of all in `permissions.test.ts`, `access.test.ts` and `sharing.test.ts`.

| Table | Action | Old rule | New enforcement |
| --- | --- | --- | --- |
| `attendance` | delete | managers clear attendance, never their own | Same rule, unchanged |
| `attendance` | add | managers add attendance, never their own | Same rule, unchanged |
| `attendance` | read | admins read their projects' attendance | Same rule, unchanged |
| `attention_settings` | read | people read their own attention settings | Same rule, unchanged |
| `audit_log` | read | super admin reads the audit log | Same rule, unchanged |
| `blocker_events` | read | everyone in a project sees its blockers' history | Same rule, unchanged |
| `blockers` | read | everyone in a project sees its blockers | Same rule, unchanged |
| `catch_up_marks` | read | people see their own catch-up mark | Same rule, unchanged |
| `dismissed_tips` | read | people read their own dismissed tips | Same rule, unchanged |
| `email_conversations` | read | managers read their projects' conversations | Same rule, unchanged |
| `email_log` | read | admins read their projects' email log | Same rule, unchanged |
| `email_recipients` | read | managers read their projects' recipients | Same rule, unchanged |
| `email_settings` | all | people manage their own email settings | Same rule, unchanged |
| `emails` | read | managers read their projects' emails | Same rule, unchanged |
| `employee_requests` | read | read own employee request, admins who manage read theirs | Same rule, unchanged |
| `employees` | delete | the owner deletes employees with no history | Same rule, unchanged |
| `employees` | add | managers add employees | Same rule, unchanged |
| `employees` | read | admins read their projects' employees | Same rule, unchanged |
| `employees` | change | managers edit employees, never themselves | Same rule, unchanged |
| `events` | all | people manage their own events | Same rule, unchanged |
| `events` | read | people read events that are shared with them in full | Same rule, unchanged |
| `feedback` | read | senders and the owner read requests | Same rule, unchanged |
| `feedback_events` | read | senders and the owner read the thread | Same rule, unchanged |
| `github_accounts` | read | admins read their projects' github accounts | Same rule, unchanged |
| `github_accounts` | read | employees read own github account | Same rule, unchanged |
| `hidden_todos` | read | people read their own hidden entries | Same rule, unchanged |
| `knowledge_answers` | read | readers see answers | Same rule, unchanged |
| `knowledge_confirmations` | read | people see their own confirmations, publishers all | Same rule, unchanged |
| `knowledge_drafts` | read | writers and publishers see drafts | Same rule, unchanged |
| `knowledge_pages` | read | readers see pages | Same rule, unchanged |
| `knowledge_questions` | read | readers see questions | Same rule, unchanged |
| `knowledge_sections` | read | members read sections | Same rule, unchanged |
| `knowledge_versions` | read | readers see versions | Same rule, unchanged |
| `leaver_notes` | read | managers read notes about people who left | Same rule, unchanged |
| `manager_invite_access` | read | the owner reads what invites give | Same rule, unchanged |
| `manager_invites` | read | the owner reads invites | Same rule, unchanged |
| `meetings` | delete | managers delete meetings | Same rule, unchanged |
| `meetings` | add | managers add meetings | Same rule, unchanged |
| `meetings` | read | admins read their projects' meetings | Same rule, unchanged |
| `meetings` | change | managers edit meetings | Same rule, unchanged |
| `pr_reviews` | read | admins read reviews, employees those they gave or got | Same rule, unchanged |
| `profiles` | read | read own profile, super admin reads all | Same rule, unchanged |
| `project_access` | read | read own access, super admin reads all | Same rule, unchanged |
| `project_files` | delete | employees delete files they added | Same rule, unchanged |
| `project_files` | delete | managers delete files | Same rule, unchanged |
| `project_files` | add | employees add files to their project | Same rule, unchanged |
| `project_files` | add | managers add files | Same rule, unchanged |
| `project_files` | read | admins read their projects' files | Same rule, unchanged |
| `project_files` | read | employees read their project's files | Same rule, unchanged |
| `project_files` | change | employees edit files they added | Same rule, unchanged |
| `project_files` | change | managers edit files | Same rule, unchanged |
| `project_repositories` | delete | managers remove repositories | Same rule, unchanged |
| `project_repositories` | add | managers add repositories | Same rule, unchanged |
| `project_repositories` | read | admins read their projects' repositories | Same rule, unchanged |
| `project_schedules` | delete | managers replace schedules from today | Same rule, unchanged |
| `project_schedules` | add | managers add schedules from today | Same rule, unchanged |
| `project_schedules` | read | admins read their projects' schedules | Same rule, unchanged |
| `projects` | add | super admin adds projects | Same rule, unchanged |
| `projects` | read | admins read their projects | Same rule, unchanged |
| `projects` | change | managers edit projects | Same rule, unchanged |
| `pull_requests` | read | admins and the team read pull requests | Same rule, unchanged |
| `read_markers` | read | people read their own read markers | Same rule, unchanged |
| `report_activity` | read | admins read their projects' activity | Same rule, unchanged |
| `report_activity` | read | employees read own activity | Same rule, unchanged |
| `repository_syncs` | read | admins and the team read syncs | Same rule, unchanged |
| `retention_settings` | read | the owner reads how long records are kept | Same rule, unchanged |
| `review_requests` | read | admins read requests, employees their own | Same rule, unchanged |
| `sharing_settings` | all | people manage their own sharing | Same rule, unchanged |
| `time_entries` | read | people read their own time | Same rule, unchanged |
| `time_entries` | read | people read work time shared with them | Same rule, unchanged |
| `time_labels` | all | people manage their own labels | Same rule, unchanged |
| `time_settings` | all | people manage their own time settings | Same rule, unchanged |
| `to_dos` | all | people manage their own to-dos | Same rule, unchanged |
| `to_dos` | read | people read to-dos that are shared with them | Same rule, unchanged |
| `weekly_reports` | read | admins read their projects' submitted reports | Same rule, unchanged |
| `weekly_reports` | read | employees read own reports | Same rule, unchanged |
| `weekly_reports` | read | employees read shared reports | Same rule, unchanged |
| `work_item_events` | read | people see the history of items they may see | Same rule, unchanged |
| `work_items` | read | people see the items they may | Same rule, unchanged |

## Rules on files

| Table | Action | Old rule | New enforcement |
| --- | --- | --- | --- |
| `objects` | add | feedback screenshots go in the sender's own folder | Same rule on `storage.objects`; the app signs a link only after it allows it |
| `objects` | add | knowledge images go in the writer's own folder | Same rule on `storage.objects`; the app signs a link only after it allows it |
| `objects` | read | feedback screenshots are read by the sender and the owner | Same rule on `storage.objects`; the app signs a link only after it allows it |
| `objects` | read | knowledge images are read by whoever reads that scope | Same rule on `storage.objects`; the app signs a link only after it allows it |
