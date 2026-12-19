@AGENTS.md

## Database changes

- A PR that adds a file under `supabase/migrations` starts its title with `[migration]`.
- Its description names the migration file and says what breaks on the live site if the code is merged before the SQL is applied.
- Never merge such a PR, and never tell the user to merge it, before the SQL is applied to production.
- Before telling the user which migrations to apply, list the ones the PR adds and ask them to check production's `supabase_migrations.schema_migrations` first. Don't assume earlier migrations are unapplied.
