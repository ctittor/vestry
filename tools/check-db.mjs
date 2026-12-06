// Diagnoses which databases the app and migrations use. Prints host and database names only, never passwords.
import "dotenv/config";
import pg from "pg";
for (const key of ["MIGRATION_DATABASE_URL", "DATABASE_URL"]) {
  const value = process.env[key];
  if (!value) {
    console.log(`${key}: not set`);
    continue;
  }
  const url = new URL(value);
  const client = new pg.Client({ connectionString: value, connectionTimeoutMillis: 10000 });
  try {
    await client.connect();
    const { rows: [r] } = await client.query(
      "SELECT current_database() AS db, current_user AS role, to_regclass('public.parish_clergy') IS NOT NULL AS has_017",
    );
    let latest = "(not readable by this role)";
    try {
      latest = (await client.query("SELECT max(name) AS m FROM schema_migrations")).rows[0].m;
    } catch {}
    console.log(`${key}: host=${url.hostname} database=${r.db} role=${r.role} migration_017_tables=${r.has_017} latest_migration=${latest}`);
  } catch (error) {
    console.log(`${key}: host=${url.hostname} connection failed: ${error.message}`);
  } finally {
    await client.end().catch(() => {});
  }
}
