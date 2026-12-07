import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import app, { seedSchemas } from "../server/app.js";
import { pool, scoped } from "../server/db.js";
import { officeScoped } from "../server/hierarchy.js";
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { allowed } from "../server/security.js";
import { teamCategories, teamCategoryLabels, teamPositions } from "../shared/parish-team.js";

const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
const origin = new URL(base).origin;
type Client = { cookie: string; csrf: string; me: any };
async function call(client: Client, path: string, body?: unknown, method = body ? "POST" : "GET", parish?: string) {
  const r = await fetch(base + path, {
    method,
    headers: {
      Cookie: client.cookie,
      "X-CSRF-Token": client.csrf,
      Origin: origin,
      "Content-Type": "application/json",
      "X-Change-Reason": "Synthetic integration test",
      ...(parish ? { "X-Parish-Id": parish } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: await r.json().catch(() => null) } as { status: number; body: any };
}
async function login(email: string, password: string): Promise<Client> {
  const r = await fetch(base + "/auth/login", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  assert.equal(r.status, 200, email);
  const cookie = r.headers.get("set-cookie")!.split(";")[0];
  const me = await call({ cookie, csrf: "", me: null }, "/auth/me");
  return { cookie, csrf: me.body.csrf, me: me.body };
}
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
});

test("team permissions and vocabulary", () => {
  for (const role of ["admin", "priest", "secretary"]) assert.ok(allowed({ role, permissions: [], denied_permissions: [] }, "team.manage"), role);
  for (const role of ["clerk", "archivist", "auditor", "forane_admin", "archdiocese_staff"]) assert.ok(allowed({ role, permissions: [], denied_permissions: [] }, "team.view"), role);
  assert.equal(allowed({ role: "clerk", permissions: [], denied_permissions: [] }, "team.manage"), false);
  for (const role of ["unit_president", "catechism_head", "catechism_teacher"])
    assert.equal(allowed({ role, permissions: ["team.view", "team.manage"], denied_permissions: [] }, "team.view"), false, "community roles can never be granted the team");
  for (const c of teamCategories) assert.ok(teamCategoryLabels[c].plural && teamPositions[c].length);
});

test("parish authorities keep trustees and staff; archdiocese and forane see each parish's team", async () => {
  const suffix = randomUUID().slice(0, 8);
  const password = "Parish-team-" + suffix;
  const pw = await hash(password);
  const arch = (await pool.query("INSERT INTO archdioceses(name) VALUES($1) RETURNING id", ["Team diocese " + suffix])).rows[0].id;
  const other = (await pool.query("INSERT INTO archdioceses(name) VALUES($1) RETURNING id", ["Other team diocese " + suffix])).rows[0].id;
  const forane_ = (name: string, code: string) =>
    officeScoped({ role: "platform_admin" } as any, async (db) => (await db.query("INSERT INTO foranes(archdiocese_id,name,code) VALUES($1,$2,$3) RETURNING id", [arch, name, code])).rows[0].id);
  const fa = await forane_("Team forane A " + suffix, "TFA-" + suffix.slice(0, 5).toUpperCase());
  const fb = await forane_("Team forane B " + suffix, "TFB-" + suffix.slice(0, 5).toUpperCase());
  const parish = async (code: string, aid: string, forane: string | null) => {
    const id = (await pool.query("INSERT INTO tenants(name,code,status,archdiocese_id,forane_id) VALUES($1,$2,'active',$3,$4) RETURNING id", [`${code} Parish ${suffix}`, `${code}-${suffix}`, aid, forane])).rows[0].id;
    await scoped(id, async (db) => {
      await seedSchemas(db, id);
      const unit = (await db.query("INSERT INTO parish_units(tenant_id,name) VALUES($1,'Team unit') RETURNING id", [id])).rows[0].id;
      for (const role of ["admin", "secretary", "clerk"])
        await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5)", [id, `${role}-${code.toLowerCase()}-${suffix}@pt.example`, "Synthetic " + role, role, pw]);
      await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash,unit_id) VALUES($1,$2,'Unit lead','unit_president',$3,$4)", [id, `unit-${code.toLowerCase()}-${suffix}@pt.example`, pw, unit]);
      const h = (await db.query("INSERT INTO households(tenant_id,name,unit_id) VALUES($1,'Trustee family',$2) RETURNING id", [id, unit])).rows[0].id;
      await db.query("INSERT INTO persons(tenant_id,household_id,membership_no,name,phone) VALUES($1,$2,$3,'Member Trustee','+91 90000 11111')", [id, h, `PT-${code}-${suffix}`]);
    });
    return id;
  };
  const a = await parish("PTA", arch, fa);
  const b = await parish("PTB", arch, fb);
  const x = await parish("PTX", other, null);
  await pool.query("INSERT INTO users(name,email,role,archdiocese_id,password_hash) VALUES('Team office',$1,'archdiocese_admin',$2,$3)", [`office-${suffix}@pt.example`, arch, pw]);
  await pool.query("INSERT INTO users(name,email,role,archdiocese_id,forane_id,password_hash) VALUES('Forane A office',$1,'forane_admin',$2,$3,$4)", [`forane-${suffix}@pt.example`, arch, fa, pw]);
  const admin = await login(`admin-pta-${suffix}@pt.example`, password);
  const secretary = await login(`secretary-pta-${suffix}@pt.example`, password);
  const clerk = await login(`clerk-pta-${suffix}@pt.example`, password);
  const unit = await login(`unit-pta-${suffix}@pt.example`, password);
  const adminB = await login(`admin-ptb-${suffix}@pt.example`, password);
  const office = await login(`office-${suffix}@pt.example`, password);
  const forane = await login(`forane-${suffix}@pt.example`, password);

  const member = (await scoped(a, (db) => db.query("SELECT id FROM persons WHERE name='Member Trustee'"))).rows[0].id;
  const trustee = await call(admin, "/team", { category: "trustee", position: "Kaikkaran", name: "Member Trustee", person_id: member, phone: "+91 90000 11111", term_start: "2025-01-01", term_end: "2027-12-31", sort_order: 1 });
  assert.equal(trustee.status, 201, JSON.stringify(trustee.body));
  const staffMember = await call(secretary, "/team", { category: "office_staff", position: "Office secretary", name: "Office Person", email: "office@pt.example" });
  assert.equal(staffMember.status, 201);
  assert.equal((await call(clerk, "/team", { category: "council", position: "Member", name: "Nope" })).status, 403, "clerks only view");
  assert.equal((await call(admin, "/team", { category: "trustee", position: "Trustee", name: "Bad", term_start: "2026-01-01", term_end: "2025-01-01" })).status, 400);
  const otherMember = (await scoped(b, (db) => db.query("SELECT id FROM persons LIMIT 1"))).rows[0].id;
  assert.equal((await call(admin, "/team", { category: "trustee", position: "Trustee", name: "Cross", person_id: otherMember })).status, 400, "members of another parish cannot be linked");
  const list = await call(clerk, "/team");
  assert.equal(list.body.items.length, 2);
  assert.equal(list.body.items[0].category, "trustee");
  assert.equal(list.body.items[0].membership_no, `PT-PTA-${suffix}`);
  assert.equal(list.body.can_manage, false);
  assert.equal((await call(unit, "/team")).status, 403, "unit presidents do not see the team");
  assert.equal((await call(adminB, "/team")).body.items.length, 0, "each parish sees only its own team");
  assert.equal((await call(adminB, "/team/parish/" + a)).status, 403, "other parishes cannot read it");

  // Archdiocese and forane offices: read-only view of parishes in their jurisdiction.
  const seen = await call(office, "/team/parish/" + a);
  assert.equal(seen.status, 200);
  assert.deepEqual(seen.body.items.map((m: any) => m.position), ["Kaikkaran", "Office secretary"]);
  assert.equal(seen.body.parish.name, `PTA Parish ${suffix}`);
  assert.equal((await call(forane, "/team/parish/" + a)).status, 200);
  assert.equal((await call(forane, "/team/parish/" + b)).status, 404, "forane offices see only their forane");
  assert.equal((await call(office, "/team/parish/" + x)).status, 404, "archdiocese offices see only their archdiocese");

  // Ending a term keeps the history; the read-only view shows only people serving now.
  assert.equal((await call(admin, `/team/${staffMember.body.id}/end`, { term_end: "2026-12-31" })).status, 200);
  assert.equal((await call(office, "/team/parish/" + a)).body.items.length, 1);
  const all = await call(admin, "/team?status=all");
  assert.equal(all.body.counts.former, 1);
  // Central changes from inside the parish are audited and alert the parish.
  const edit = await call(office, "/team/" + trustee.body.id, { ...trustee.body, position: "Senior Kaikkaran", person_id: member }, "PATCH", a);
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  const alerts = await scoped(a, (db) => db.query("SELECT count(*)::int AS n FROM change_alerts WHERE resource='parish_team'"));
  assert.ok(alerts.rows[0].n >= 1);
  assert.equal((await call(admin, "/team/" + staffMember.body.id, undefined, "DELETE")).status, 200);

  // Reports
  const rep = await call(admin, "/reports/run/parish-team");
  assert.equal(rep.body.rows.length, 1);
  const central = await call(office, "/reports/run/trustees-across-parishes?kind=trustee");
  assert.ok(central.body.rows.some((r: any) => r.parish === `PTA Parish ${suffix}` && r.position === "Senior Kaikkaran"));
});
