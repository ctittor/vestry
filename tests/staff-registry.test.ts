import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import app, { seedSchemas } from "../server/app.js";
import { pool, scoped } from "../server/db.js";
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { allowed, roles, staffAdjustable } from "../server/security.js";
import { guides, roleGuideLabels } from "../shared/guide.js";
import { parishClergyRole, rolesFor } from "../shared/clergy-registry.js";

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

test("archdiocese staff role: defaults, restrictions and adjustable permissions", () => {
  const staff = { role: "archdiocese_staff", permissions: [], denied_permissions: [] };
  for (const p of ["members.create", "registers.create", "clergy.manage", "catechism.manage", "tenant.manage", "clergy_registry.assign"]) assert.ok(allowed(staff, p), p);
  for (const p of ["content.delete", "users.manage", "registers.approve", "members.merge", "members.export"]) assert.equal(allowed(staff, p), false, p);
  assert.ok(allowed({ ...staff, permissions: ["content.delete"] }, "content.delete"));
  assert.equal(allowed({ ...staff, denied_permissions: ["clergy_registry.assign"] }, "clergy_registry.assign"), false);
  assert.ok(staffAdjustable.includes("content.delete"));
  assert.ok(roles.archdiocese_admin.includes("content.delete") && roles.forane_admin.includes("content.delete") && roles.forane_admin.includes("clergy_registry.view") && !roles.forane_admin.includes("clergy_registry.manage"));
  assert.ok(guides.filter((g) => g.roles === "all" || (g.roles as string[]).includes("archdiocese_staff")).length >= 5);
  assert.ok(roleGuideLabels.archdiocese_staff);
  assert.equal(parishClergyRole("catechist", "religious_sister"), "religious_sister");
  assert.equal(parishClergyRole("vicar", "priest"), "vicar");
  assert.ok(!rolesFor("religious_sister").includes("parish_priest"));
});

test("staff accounts, no-delete rule, priests and religious register, assignments and transfers", async () => {
  const suffix = randomUUID().slice(0, 8);
  const password = "Staff-registry-" + suffix;
  const pw = await hash(password);
  const arch = (await pool.query("INSERT INTO archdioceses(name) VALUES($1) RETURNING id", ["Registry diocese " + suffix])).rows[0].id;
  const other = (await pool.query("INSERT INTO archdioceses(name) VALUES($1) RETURNING id", ["Other registry diocese " + suffix])).rows[0].id;
  const parish = async (code: string, aid: string) => {
    const id = (await pool.query("INSERT INTO tenants(name,code,status,archdiocese_id) VALUES($1,$2,'active',$3) RETURNING id", [`${code} Parish ${suffix}`, `${code}-${suffix}`, aid])).rows[0].id;
    await scoped(id, async (db) => {
      await seedSchemas(db, id);
      await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,'Parish admin','admin',$3)", [id, `admin-${code.toLowerCase()}-${suffix}@sr.example`, pw]);
    });
    return id;
  };
  const a = await parish("SRA", arch);
  const b = await parish("SRB", arch);
  const x = await parish("SRX", other);
  await scoped(a, (db) => db.query("INSERT INTO parish_clergy(tenant_id,title,name,role,status,start_date) VALUES($1,'Rev. Fr.','Local Pastor','parish_priest','current','2020-01-01')", [a]));
  await pool.query("INSERT INTO users(name,email,role,password_hash) VALUES('Registry super',$1,'platform_admin',$2)", [`super-${suffix}@sr.example`, pw]);
  await pool.query("INSERT INTO users(name,email,role,archdiocese_id,password_hash) VALUES('Registry office',$1,'archdiocese_admin',$2,$3)", [`office-${suffix}@sr.example`, arch, pw]);
  const sup = await login(`super-${suffix}@sr.example`, password);
  const office = await login(`office-${suffix}@sr.example`, password);
  const parishAdmin = await login(`admin-sra-${suffix}@sr.example`, password);

  // Only the super administrator creates staff accounts; they must choose a new password first.
  assert.equal((await call(office, "/archdiocese/users", { name: "Staff", email: `staff-${suffix}@sr.example`, archdiocese_id: arch, role: "archdiocese_staff", password })).status, 403);
  const created = await call(sup, "/archdiocese/users", { name: "Office staff", email: `staff-${suffix}@sr.example`, archdiocese_id: arch, role: "archdiocese_staff", password });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  let staff = await login(`staff-${suffix}@sr.example`, password);
  assert.equal(staff.me.must_change_password, true);
  assert.equal((await call(staff, "/auth/password", { current_password: password, new_password: "Staff-own-password-" + suffix })).status, 200);
  staff = await login(`staff-${suffix}@sr.example`, "Staff-own-password-" + suffix);
  assert.equal(staff.me.user.role, "archdiocese_staff");
  assert.ok(!staff.me.user.permissions.includes("content.delete"));

  // Staff work on behalf of the archdiocese: enter parish content, foranes and parishes in scope only.
  assert.equal((await call(staff, "/archdiocese/overview")).status, 200);
  const ev = await call(staff, "/calendar", { kind: "meeting", title: "Archdiocese meeting", starts_on: "2027-01-10" }, "POST", a);
  assert.equal(ev.status, 201, JSON.stringify(ev.body));
  assert.equal((await call(staff, "/calendar/" + ev.body.id, undefined, "DELETE", a)).status, 403, "staff cannot delete");
  assert.equal((await call(staff, "/archdiocese/overview", undefined, "GET", x)).status, 404, "other archdiocese is out of scope");
  const forane = await call(staff, "/foranes", { name: "Staff forane " + suffix, code: "SF-" + suffix.toUpperCase().slice(0, 6) });
  assert.equal(forane.status, 201, JSON.stringify(forane.body));
  assert.equal(
    (await call(staff, "/foranes/" + forane.body.id, { name: forane.body.name, code: forane.body.code, head_parish_id: null, status: "archived", revision: forane.body.revision ?? 1 }, "PATCH")).status,
    403,
    "staff cannot archive a forane",
  );
  assert.equal((await call(staff, "/foranes/" + forane.body.id + "/users", { name: "F", email: `f-${suffix}@sr.example`, password })).status, 403);
  assert.equal((await call(staff, "/platform/tenants/" + b, { status: "archived" }, "PATCH")).status, 403, "staff cannot archive a parish");
  assert.equal((await call(staff, "/access/policy")).status, 403);
  assert.equal((await call(staff, "/certificates/selection/baptism", { template_key: "baptism:royal" }, "PUT")).status, 403);
  // The super administrator can allow deletion for this staff member.
  const staffId = staff.me.user.id;
  assert.equal((await call(sup, "/archdiocese/users/" + staffId, { permissions: ["content.delete"] }, "PATCH")).status, 200);
  assert.equal((await call(staff, "/calendar/" + ev.body.id, undefined, "DELETE", a)).status, 200);
  assert.equal((await call(sup, "/archdiocese/users/" + staffId, { permissions: [], denied_permissions: [] }, "PATCH")).status, 200);
  assert.equal((await call(office, "/archdiocese/users/" + staffId, { permissions: ["content.delete"] }, "PATCH")).status, 403);

  // ---- Register ----
  assert.equal((await call(parishAdmin, "/clergy-registry")).status, 403, "parishes do not see the archdiocese register");
  const fr = await call(staff, "/clergy-registry", { kind: "priest", title: "Rev. Fr.", name: "Registry Priest", ordination_date: "2010-12-28" });
  assert.equal(fr.status, 201, JSON.stringify(fr.body));
  assert.match(fr.body.registry_no, /^PR-\d{4}$/);
  const sr = await call(staff, "/clergy-registry", { kind: "religious_sister", title: "Sr.", name: "Registry Sister", congregation: "Synthetic sisters" });
  assert.match(sr.body.registry_no, /^RS-\d{4}$/);
  const list = await call(staff, "/clergy-registry");
  assert.equal(list.body.total, 2);
  assert.ok(list.body.vacancies.some((p: any) => p.id === b) && !list.body.vacancies.some((p: any) => p.id === a), "parish A has a local parish priest");
  assert.equal(list.body.can_delete, false);
  assert.equal((await call(office, "/clergy-registry?archdiocese_id=" + other)).body.total, 2, "an archdiocese admin always sees their own archdiocese");

  // Appointing a parish priest where the parish already has one asks first.
  const conflict = await call(staff, `/clergy-registry/${fr.body.id}/assign`, { tenant_id: a, role: "parish_priest", start_date: "2026-06-01", order_no: "ORD-1" });
  assert.equal(conflict.status, 409);
  assert.match(conflict.body.error, /Local Pastor/);
  assert.equal((await call(staff, `/clergy-registry/${sr.body.id}/assign`, { tenant_id: b, role: "parish_priest", start_date: "2026-06-01" })).status, 400, "only priests lead a parish");
  const appointed = await call(staff, `/clergy-registry/${fr.body.id}/assign`, { tenant_id: a, role: "parish_priest", start_date: "2026-06-01", order_no: "ORD-1", replace_current: true });
  assert.equal(appointed.status, 201, JSON.stringify(appointed.body));
  const clergyA = await call(parishAdmin, "/clergy?status=all");
  const items = clergyA.body.items || clergyA.body;
  assert.ok(items.some((c: any) => c.name === "Local Pastor" && c.status === "former"), "previous parish priest moved to former");
  assert.ok(items.some((c: any) => c.name === "Registry Priest" && c.status === "current" && c.role === "parish_priest" && c.registry_id === fr.body.id));
  const alerts = await scoped(a, (db) => db.query("SELECT count(*)::int AS n FROM change_alerts WHERE resource='parish_clergy'"));
  assert.ok(alerts.rows[0].n >= 2, "the parish is alerted");
  await call(staff, `/clergy-registry/${sr.body.id}/assign`, { place: "Synthetic convent", role: "superior", start_date: "2025-01-01" });

  // Transfer: A parish priest → B parish priest; A becomes vacant, B is filled, history kept.
  const transfer = await call(staff, `/clergy-registry/${fr.body.id}/transfer`, {
    from_assignment_id: appointed.body.id,
    to: { tenant_id: b, role: "parish_priest", start_date: "2026-09-01", order_no: "ORD-2", order_date: "2026-08-15" },
    reason: "Pastoral needs",
  });
  assert.equal(transfer.status, 201, JSON.stringify(transfer.body));
  const detail = (await call(staff, "/clergy-registry/" + fr.body.id)).body;
  const ended = detail.assignments.find((x: any) => x.id === appointed.body.id);
  assert.equal(ended.status, "completed");
  assert.equal(ended.end_date, "2026-08-31");
  assert.equal(ended.ended_reason, "transfer");
  assert.equal(detail.transfers.length, 1);
  const afterA = (await call(parishAdmin, "/clergy?status=all")).body;
  assert.ok((afterA.items || afterA).some((c: any) => c.name === "Registry Priest" && c.status === "former"));
  const after = await call(staff, "/clergy-registry");
  assert.ok(after.body.vacancies.some((p: any) => p.id === a) && !after.body.vacancies.some((p: any) => p.id === b));
  const transfers = await call(staff, "/clergy-registry/transfers?year=2026");
  assert.equal(transfers.body.items[0].from_place, `SRA Parish ${suffix}`);
  assert.equal(transfers.body.items[0].to_place, `SRB Parish ${suffix}`);

  // End with retirement updates the status; deletion is refused once there is history.
  const cur = detail.assignments.find((x: any) => x.status === "current");
  assert.equal((await call(staff, `/clergy-assignments/${cur.id}/end`, { end_date: "2027-05-31", reason: "retirement", status: "retired" })).status, 200);
  assert.equal((await call(staff, "/clergy-registry/" + fr.body.id)).body.person.status, "retired");
  assert.equal((await call(staff, `/clergy-registry/${fr.body.id}/assign`, { place: "X", role: "office", start_date: "2027-06-01" })).status, 201, "retired priests can still be given an office");
  assert.equal((await call(office, "/clergy-registry/" + fr.body.id, undefined, "DELETE")).status, 409);
  const temp = await call(staff, "/clergy-registry", { kind: "deacon", name: "Temporary Deacon" });
  assert.equal((await call(staff, "/clergy-registry/" + temp.body.id, undefined, "DELETE")).status, 403);
  assert.equal((await call(office, "/clergy-registry/" + temp.body.id, undefined, "DELETE")).status, 200);

  // Reports
  const cat = (await call(staff, "/reports/catalog")).body.items.map((i: any) => i.key);
  assert.ok(cat.includes("clergy-register") && cat.includes("clergy-transfers"));
  const rep = await call(staff, "/reports/run/clergy-transfers?year=2026");
  assert.equal(rep.body.rows.length, 1);
});
