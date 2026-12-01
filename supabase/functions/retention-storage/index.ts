// CHR-40: deletes uploaded files queued by run_settlement_retention().
//
// The SQL job (daily, pg_cron) clears the vendor's contact details, deletes
// the listing_documents rows and queues their Storage paths in
// retention_storage_deletions. Removing files has to go through the Storage
// API (a SQL delete on storage.objects leaves the file behind), so this
// function does that part and marks each path done.
//
// Not called by the app. Run on a schedule (see the end of
// supabase/migrations/20261201090000_settlement_retention.sql) with the header
//   x-retention-secret: <RETENTION_CRON_SECRET>
// Deploy with JWT verification off (the secret header is the check):
//   npx supabase functions deploy retention-storage --no-verify-jwt
//   npx supabase secrets set RETENTION_CRON_SECRET=<long random string>
//
// Safe to run repeatedly: a path Storage no longer has counts as done.

import { createClient } from "npm:@supabase/supabase-js@2";

const BATCH = 100;
const MAX_BATCHES = 20;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const secret = Deno.env.get("RETENTION_CRON_SECRET");
  if (!secret || req.headers.get("x-retention-secret") !== secret) return json({ error: "forbidden" }, 403);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  let deleted = 0;
  let failed = 0;
  const seen = new Set<number>();
  for (let b = 0; b < MAX_BATCHES; b++) {
    const { data: rows, error } = await admin
      .from("retention_storage_deletions")
      .select("id, bucket_id, object_path, attempts")
      .is("deleted_at", null)
      .lt("attempts", 5)
      .order("queued_at")
      .limit(BATCH);
    if (error) return json({ error: error.message, deleted, failed }, 500);
    const todo = (rows ?? []).filter((r) => !seen.has(r.id));
    if (todo.length === 0) break;
    todo.forEach((r) => seen.add(r.id));

    const byBucket = new Map<string, typeof todo>();
    for (const r of todo) byBucket.set(r.bucket_id, [...(byBucket.get(r.bucket_id) ?? []), r]);

    for (const [bucket, items] of byBucket) {
      const { error: rmError } = await admin.storage.from(bucket).remove(items.map((i) => i.object_path));
      const ids = items.map((i) => i.id);
      if (rmError) {
        failed += items.length;
        for (const i of items) {
          await admin
            .from("retention_storage_deletions")
            .update({ attempts: i.attempts + 1, last_error: rmError.message })
            .eq("id", i.id);
        }
      } else {
        deleted += items.length;
        await admin
          .from("retention_storage_deletions")
          .update({ deleted_at: new Date().toISOString(), last_error: null })
          .in("id", ids);
      }
    }
  }
  return json({ deleted, failed });
});
