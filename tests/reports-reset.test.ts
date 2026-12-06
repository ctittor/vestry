import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import app, { seedSchemas } from "../server/app.js";
import { pool, scoped } from "../server/db.js";
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { inflateRawSync } from "node:zlib";
import { buildXlsx } from "../server/xlsx.js";
import { resetPhrase } from "../shared/data-reset.js";
import { guides, roleGuideLabels } from "../shared/guide.js";

const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
const origin = new URL(base).origin;
type Client = { cookie: string; csrf: string; me: any };
async function call(client: Client, path: string, body?: unknown, method = body ? "POST" : "GET") {
  const r = await fetch(base + path, {
    method,
    headers: { Cookie: client.cookie, "X-CSRF-Token": client.csrf, Origin: origin, "Content-Type": "application/json", "X-Change-Reason": "Synthetic integration test" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const type = r.headers.get("content-type") || "";
  return { status: r.status, type, body: type.includes("json") ? await r.json().catch(() => null) : Buffer.from(await r.arrayBuffer()) } as { status: number; type: string; body: any };
}
async function login(email: string, password: string): Promise<Client> {
  const r = await fetch(base + "/auth/login", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  assert.equal(r.status, 200, email);
  const cookie = r.headers.get("set-cookie")!.split(";")[0];
  const me = await call({ cookie, csrf: "", me: null }, "/auth/me");
  return { cookie, csrf: me.body.csrf, me: me.body };
}
/** Reads one file out of a zip produced by buildXlsx (local headers, deflate). */
function unzip(buf: Buffer, name: string) {
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const size = buf.readUInt32LE(i + 18), nlen = buf.readUInt16LE(i + 26), xlen = buf.readUInt16LE(i + 28);
    const fname = buf.subarray(i + 30, i + 30 + nlen).toString();
    const start = i + 30 + nlen + xlen;
    if (fname === name) return inflateRawSync(buf.subarray(start, start + size)).toString();
    i = start + size;
  }
  return null;
}
after(async () => {
  delete process.env.DATA_RESET_KEY;
  await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
});

test("xlsx writer: valid package, typed cells and formula-injection guard", () => {
  const buf = buildXlsx({
    title: "Test & <report>",
    columns: [{ key: "a", label: "Name" }, { key: "n", label: "Count", type: "number" }, { key: "d", label: "Date", type: "date" }],
    rows: [{ a: "=HYPERLINK(\"x\")", n: 3, d: "2024-02-29" }, { a: "Ann\u0007", n: null, d: "" }],
    summary: [{ label: "Total", value: 3 }],
  });
  assert.equal(buf.subarray(0, 2).toString(), "PK");
  const sheet = unzip(buf, "xl/worksheets/sheet1.xml")!;
  assert.ok(sheet.includes("'=HYPERLINK"), "formulas are neutralised");
  assert.ok(!sheet.includes("\u0007"), "control characters removed");
  assert.ok(sheet.includes("<v>3</v>"));
  assert.ok(sheet.includes("<v>45351</v>"), "2024-02-29 as an Excel date serial");
  assert.ok(unzip(buf, "docProps/core.xml")!.includes("Test &amp; &lt;report&gt;"));
});

test("learning guides cover every role and point to real modules", () => {
  for (const role of Object.keys(roleGuideLabels)) {
    const mine = guides.filter((g) => g.roles === "all" || (g.roles as string[]).includes(role));
    assert.ok(mine.length >= 3, `${role} has guides`);
  }
  for (const g of guides) assert.ok(g.steps.length >= 3, g.id);
});

test("reports, exports and the super administrator's independent data resets", async () => {
  const suffix = randomUUID().slice(0, 8);
  const password = "Reports-reset-" + suffix;
  const pw = await hash(password);
  const mk = async (code: string) => {
    const id = (await pool.query("INSERT INTO tenants(name,code,status) VALUES($1,$2,'active') RETURNING id", [`${code} Parish ${suffix}`, `${code}-${suffix}`])).rows[0].id;
    await scoped(id, async (db) => {
      await seedSchemas(db, id);
      const unit = (await db.query("INSERT INTO parish_units(tenant_id,name) VALUES($1,'St. Paul Unit') RETURNING id", [id])).rows[0].id;
      const other = (await db.query("INSERT INTO parish_units(tenant_id,name) VALUES($1,'St. Peter Unit') RETURNING id", [id])).rows[0].id;
      for (const role of ["admin", "priest", "clerk"])
        await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5)", [id, `${role}-${code.toLowerCase()}-${suffix}@rr.example`, "Synthetic " + role, role, pw]);
      await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash,unit_id) VALUES($1,$2,'Unit lead','unit_president',$3,$4)", [id, `unit-${code.toLowerCase()}-${suffix}@rr.example`, pw, unit]);
      await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,'Catechism lead','catechism_head',$3)", [id, `cat-${code.toLowerCase()}-${suffix}@rr.example`, pw]);
      for (const [u, fam] of [[unit, "Paul"], [other, "Peter"]]) {
        const h = (await db.query("INSERT INTO households(tenant_id,name,unit_id) VALUES($1,$2,$3) RETURNING id", [id, fam + " family", u])).rows[0].id;
        await db.query("INSERT INTO persons(tenant_id,household_id,membership_no,name,gender,phone) VALUES($1,$2,$3,$4,'male','=1+1')", [id, h, `${fam}-${suffix}`, fam + " Head"]);
      }
      const person = (await db.query("SELECT id FROM persons WHERE name='Paul Head'")).rows[0].id;
      const year = (await db.query("INSERT INTO catechism_years(tenant_id,label,is_current) VALUES($1,'2026-27',true) RETURNING id", [id])).rows[0].id;
      const cls = (await db.query("INSERT INTO catechism_classes(tenant_id,year_id,standard,division) VALUES($1,$2,1,'A') RETURNING id", [id, year])).rows[0].id;
      const st = (await db.query("INSERT INTO catechism_students(tenant_id,name,person_id,status) VALUES($1,'Child One',$2,'active') RETURNING id", [id, person])).rows[0].id;
      await db.query("INSERT INTO catechism_enrollments(tenant_id,student_id,class_id,year_id,roll_no) VALUES($1,$2,$3,$4,1)", [id, st, cls, year]);
      await db.query("INSERT INTO parish_clergy(tenant_id,name,role,status) VALUES($1,'Fr. Test','parish_priest','current')", [id]);
    });
    return id;
  };
  const a = await mk("RA");
  const b = await mk("RB");
  await pool.query("INSERT INTO users(name,email,role,password_hash) VALUES('Test super admin',$1,'platform_admin',$2)", [`super-${suffix}@rr.example`, pw]);
  const admin = await login(`admin-ra-${suffix}@rr.example`, password);
  const priest = await login(`priest-ra-${suffix}@rr.example`, password);
  const unit = await login(`unit-ra-${suffix}@rr.example`, password);
  const cat = await login(`cat-ra-${suffix}@rr.example`, password);
  const sup = await login(`super-${suffix}@rr.example`, password);

  // An approved register entry, so the reset has to pass the official-entry protection.
  const schema = (await call(admin, "/schemas?limit=100")).body.items.find((s: any) => s.kind === "baptism");
  const pid = (await pool.query("SELECT id FROM persons WHERE tenant_id=$1 AND name='Paul Head'", [a])).rows[0]?.id
    ?? (await scoped(a, (db) => db.query("SELECT id FROM persons WHERE name='Paul Head'"))).rows[0].id;
  const entry = await call(admin, "/entries", { schema_id: schema.id, person_id: pid, entry_no: "RR-" + suffix, event_date: "2025-03-01", date_precision: "exact", fields: {} });
  assert.equal(entry.status, 201, JSON.stringify(entry.body));
  await call(admin, `/entries/${entry.body.id}/transition`, { status: "submitted" });
  assert.equal((await call(priest, `/entries/${entry.body.id}/transition`, { status: "approved" })).status, 200);

  // ---- Reports ----
  const keys = (c: Client) => call(c, "/reports/catalog").then((r) => r.body.items.map((i: any) => i.key));
  const adminKeys = await keys(admin);
  for (const k of ["register-coverage", "sacraments-by-year", "member-directory", "certificates-issued", "catechism-classes", "audit-activity"]) assert.ok(adminKeys.includes(k), k);
  const unitKeys = await keys(unit);
  assert.ok(unitKeys.includes("households-by-unit"));
  assert.ok(!unitKeys.includes("register-coverage") && !unitKeys.includes("member-directory") && !unitKeys.includes("catechism-classes"));
  const catKeys = await keys(cat);
  assert.ok(catKeys.includes("catechism-students") && !catKeys.includes("households-by-unit"));
  assert.equal((await call(unit, "/reports/run/register-coverage")).status, 403);
  const unitRows = (await call(unit, "/reports/run/households-by-unit")).body.rows;
  assert.deepEqual(unitRows.map((r: any) => r.unit), ["St. Paul Unit"], "unit presidents see only their unit");
  assert.equal((await call(admin, "/reports/run/households-by-unit")).body.rows.length, 2);
  const cov = (await call(admin, "/reports/run/register-coverage")).body;
  assert.equal(cov.rows.find((r: any) => r.kind === "baptism").approved, 1);
  // Required choices and personal data
  const entries = await call(admin, "/reports/run/register-entries");
  assert.equal(entries.status, 200);
  assert.equal(entries.body.rows.length, 0);
  assert.ok(entries.body.params.find((p: any) => p.key === "kind").options.length >= 6);
  assert.equal((await call(admin, "/reports/export/register-entries?format=pdf")).status, 400);
  assert.equal((await call(admin, "/reports/run/register-entries?kind=baptism&year=2025")).body.rows.length, 1);
  assert.equal((await call(admin, "/reports/run/member-directory")).body.needs_purpose, true);
  assert.equal((await call(admin, "/reports/export/member-directory?format=pdf")).status, 400);
  const dir = await call(admin, "/reports/export/member-directory?format=xlsx&purpose=Synthetic%20census%20check");
  assert.equal(dir.status, 200);
  assert.match(dir.type, /spreadsheetml/);
  const sheet = unzip(dir.body, "xl/worksheets/sheet1.xml")!;
  assert.ok(sheet.includes("Paul Head") && sheet.includes("Purpose — Synthetic census check"));
  assert.ok(sheet.includes("&apos;=1+1") || sheet.includes("'=1+1"), "phone formula neutralised");
  const pdf = await call(admin, "/reports/export/sacraments-by-year?format=pdf");
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 4).toString(), "%PDF");
  const audits = (await scoped(a, (db) => db.query("SELECT detail FROM audit_events WHERE action='report.export.xlsx' ORDER BY created_at DESC LIMIT 1"))).rows[0];
  assert.equal(audits.detail.purpose, "Synthetic census check");
  // Module switch hides module reports
  await pool.query("UPDATE tenants SET settings=jsonb_set(coalesce(settings,'{}'),'{modules}','{\"catechism\":false}') WHERE id=$1", [a]);
  assert.ok(!(await keys(admin)).includes("catechism-classes"));
  assert.equal((await call(cat, "/reports/run/catechism-classes")).status, 403);
  await pool.query("UPDATE tenants SET settings=settings-'modules' WHERE id=$1", [a]);

  // ---- Data reset: access and confirmations ----
  assert.equal((await call(admin, "/admin/data-reset")).status, 403);
  const summary = await call(sup, `/admin/data-reset?tenant_id=${a}`);
  assert.equal(summary.status, 200);
  assert.equal(summary.body.counts.content.persons, 2);
  assert.equal(summary.body.counts.catechism.catechism_students, 1);
  const ch = await call(sup, "/admin/data-reset/challenge", { scope: "content", tenant_id: a });
  assert.equal(ch.body.phrase, resetPhrase("content"));
  const run = (extra: object) => call(sup, "/admin/data-reset/run", { scope: "content", tenant_id: a, method: "confirmation", reason: "Synthetic reset of test parish", challenge: ch.body.challenge, ...extra });
  assert.equal((await run({ phrase: "clear", password })).status, 400);
  assert.equal((await run({ phrase: resetPhrase("content"), password: "wrong-password" })).status, 403);
  assert.equal((await run({ phrase: resetPhrase("content"), password, challenge: "forged" })).status, 409);
  const done = await run({ phrase: resetPhrase("content"), password });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.counts.persons, 2);
  assert.equal(done.body.counts.entries, 1);
  assert.equal((await run({ phrase: resetPhrase("content"), password })).status, 409, "challenge is single use");

  // Content reset: parish A content gone, catechism kept (unlinked), accounts kept, parish B untouched.
  const countA = await scoped(a, async (db) => (await db.query(`SELECT (SELECT count(*)::int FROM persons) p,(SELECT count(*)::int FROM entries) e,(SELECT count(*)::int FROM entry_versions) v,
    (SELECT count(*)::int FROM parish_clergy) c,(SELECT count(*)::int FROM catechism_students) s,(SELECT count(*)::int FROM catechism_students WHERE person_id IS NOT NULL) linked,
    (SELECT count(*)::int FROM users WHERE tenant_id=current_setting('app.tenant_id')::uuid) u,(SELECT count(*)::int FROM parish_units) units,(SELECT count(*)::int FROM register_schemas) schemas`)).rows[0]);
  assert.deepEqual({ ...countA, schemas: countA.schemas > 0 }, { p: 0, e: 0, v: 0, c: 0, s: 1, linked: 0, u: 5, units: 2, schemas: true });
  const countB = await scoped(b, async (db) => (await db.query("SELECT (SELECT count(*)::int FROM persons) p,(SELECT count(*)::int FROM catechism_students) s")).rows[0]);
  assert.deepEqual(countB, { p: 2, s: 1 });
  assert.ok((await login(`admin-ra-${suffix}@rr.example`, password)).me.user, "accounts still sign in");
  // Append-only protection still applies to the application role after a reset.
  await assert.rejects(scoped(a, (db) => db.query("DELETE FROM audit_events WHERE tenant_id=$1", [a])), /Append-only|permission denied/);
  await scoped(a, async (db) => {
    await db.query("SELECT set_config('vestry.data_reset','on',true)");
    await assert.rejects(db.query("DELETE FROM audit_events WHERE tenant_id=$1", [a]), /Append-only|permission denied/);
  });

  // Catechism reset with the reset key: catechism gone, everything else stays.
  assert.equal((await call(sup, "/admin/data-reset/run", { scope: "catechism", tenant_id: b, method: "reset_key", reason: "Synthetic catechism reset", reset_key: "x".repeat(30) })).status, 409);
  process.env.DATA_RESET_KEY = "Synthetic-reset-key-" + suffix + "-long-enough";
  assert.equal((await call(sup, "/admin/data-reset/run", { scope: "catechism", tenant_id: b, method: "reset_key", reason: "Synthetic catechism reset", reset_key: "wrong-key-wrong-key-wrong" })).status, 403);
  const cr = await call(sup, "/admin/data-reset/run", { scope: "catechism", tenant_id: b, method: "reset_key", reason: "Synthetic catechism reset", reset_key: process.env.DATA_RESET_KEY });
  assert.equal(cr.status, 200, JSON.stringify(cr.body));
  const afterB = await scoped(b, async (db) => (await db.query("SELECT (SELECT count(*)::int FROM persons) p,(SELECT count(*)::int FROM catechism_students) s,(SELECT count(*)::int FROM catechism_years) y,(SELECT count(*)::int FROM parish_clergy) c")).rows[0]);
  assert.deepEqual(afterB, { p: 2, s: 0, y: 0, c: 1 });
  const history = (await call(sup, "/admin/data-reset")).body.history;
  assert.ok(history.some((h: any) => h.scope === "content" && h.method === "confirmation" && h.reason === "Synthetic reset of test parish"));
  assert.ok(history.some((h: any) => h.scope === "catechism" && h.method === "reset_key"));
});
