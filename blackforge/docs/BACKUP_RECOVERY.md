# Backup and recovery

| Data | Where | Protection |
| --- | --- | --- |
| Records, notes, audit log | Supabase Postgres | Pro: daily backups kept 7 days. Free: none, so take your own |
| Files and evidence | Cloudflare R2 | Not covered by Supabase backups. Copy the bucket separately |
| Training content, code | Git | The repository |
| Keys | Vercel, Railway | Your password manager |

## Your own weekly copy

```bash
pg_dump "$BF_DATABASE_URL" --format=custom --no-owner --schema=public --schema=app --schema=auth --file "blackforge-$(date +%F).dump"
rclone sync r2:blackforge-files ./blackforge-files --checksum
```

Encrypt both before storing them, for example with `age`. They contain everything. For evidence, also consider an R2 bucket lock so objects can't be deleted early.

## Restoring

1. Stop the API service so nothing writes.
2. Restore the backup in the Supabase dashboard, or use `pg_restore --clean --if-exists --no-owner` for your own copy.
3. Restore files that are missing from R2. Object names must not change.
4. Start the API. Migrations run again and skip what is already applied.
5. In **Settings → Audit** choose "Check the chain", and run the "Verify evidence" job. It recalculates every hash and reports mismatches.

Practise this every few months in a separate project. A backup that has never been restored is a guess. The restore steps have not yet been rehearsed against Supabase.

## If something is lost

- **Lost authenticator**: the owner has no self-service bypass. Delete the factor for that user in the Supabase dashboard, then sign in and enrol again.
- **Deleted record**: restore a backup into a temporary project and copy the record back.
- **Leaving**: **Settings → Your data** exports your records. Notes export as Markdown from the knowledge base.
