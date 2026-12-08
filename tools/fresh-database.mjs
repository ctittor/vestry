// Start a TEST database again from nothing: empty it, apply every migration, then load the real church
// directory and the training data (npm run db:seed).
//
//   CONFIRM_FRESH=<database name> npm run db:fresh
//
// Uses MIGRATION_DATABASE_URL (owner, direct connection) to empty the database, then the normal migrate and
// seed scripts (DATABASE_URL, DB_APP_PASSWORD, SEED_PASSWORD). Everything in the database is deleted:
// records, accounts, sessions and settings. Never use it on a database with real parish records.
import "dotenv/config";
import pg from "pg";
import { spawnSync } from "node:child_process";

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error("Set MIGRATION_DATABASE_URL (the owner's direct connection URL) first.");
if (process.env.NODE_ENV === "production" && !process.env.ALLOW_FRESH_PRODUCTION)
  throw new Error("Refusing to empty a production database (NODE_ENV=production).");
for (const name of ["DATABASE_URL", "DB_APP_PASSWORD", "SEED_PASSWORD"])
  if (!process.env[name]) throw new Error(`Set ${name} first.`);

const db = new pg.Client({ connectionString: url });
await db.connect();
const { rows: [info] } = await db.query("SELECT current_database() AS name, current_user AS owner");
if (process.env.CONFIRM_FRESH !== info.name) {
  console.error(`This deletes EVERYTHING in database "${info.name}". To continue, set CONFIRM_FRESH=${info.name} and run again.`);
  await db.end();
  process.exit(1);
}
const { rows: [counts] } = await db.query(
  "SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema='public')::int AS tables",
);
console.log(`Emptying database "${info.name}" (${counts.tables} tables) as ${info.owner}…`);
try {
  await db.query("DROP SCHEMA IF EXISTS public CASCADE");
  await db.query("CREATE SCHEMA public");
  await db.query("GRANT USAGE ON SCHEMA public TO PUBLIC");
} catch (e) {
  // Some hosts do not let the database owner drop the public schema itself: drop everything inside it instead.
  console.log(`Could not recreate the public schema (${e.message}); dropping its contents instead.`);
  await db.query(`DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', r.tablename); END LOOP;
    FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN ('f','p')
      AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e') LOOP EXECUTE format('DROP ROUTINE IF EXISTS %s CASCADE', r.f); END LOOP;
    FOR r IN SELECT sequencename FROM pg_sequences WHERE schemaname='public' LOOP EXECUTE format('DROP SEQUENCE IF EXISTS public.%I CASCADE', r.sequencename); END LOOP;
    FOR r IN SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype IN ('e','c','d') AND t.typrelid=0
      AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.objid=t.oid AND d.deptype='e') LOOP EXECUTE format('DROP TYPE IF EXISTS public.%I CASCADE', r.typname); END LOOP;
  END $$`);
}
await db.end();

const run = (script) => {
  console.log(`\n> npm run ${script}`);
  const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", script], { stdio: "inherit", env: process.env, shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status || 1);
};
run("db:migrate");
run("db:seed");
console.log("\nDone. Sign in with the logins listed in DUMMY_LOGIN_CREDENTIALS.md (password: SEED_PASSWORD).");
