import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import app, { seedSchemas } from "../server/app.js";
import { pool, scoped } from "../server/db.js";
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { allowed } from "../server/security.js";
import { certificateModules, certificateDesigns, certificateTemplates } from "../shared/certificates.js";
import { moduleEnabled, moduleForPath } from "../shared/access.js";
import { temporaryPassword } from "../server/access.js";

const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
const origin = new URL(base).origin;
type Client = { cookie: string; csrf: string; me: any };
const REASON = "Synthetic integration test change";
async function call(client: Client | undefined, path: string, body?: unknown, method = body ? "POST" : "GET") {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(client ? { Cookie: client.cookie, "X-CSRF-Token": client.csrf } : {}),
      Origin: origin,
      "Content-Type": "application/json",
      "X-Change-Reason": REASON,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const type = r.headers.get("content-type") || "";
  return { status: r.status, type, body: type.includes("json") ? await r.json().catch(() => null) : await r.arrayBuffer() };
}
async function login(email: string, password: string): Promise<Client> {
  const r = await fetch(base + "/auth/login", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, 200, email);
  const cookie = r.headers.get("set-cookie")!.split(";")[0];
  const me = await call({ cookie, csrf: "", me: null }, "/auth/me");
  return { cookie, csrf: me.body.csrf, me: me.body };
}
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
});

test("certificate catalogue: seven certificates, ten designs each", () => {
  assert.equal(certificateDesigns.length, 10);
  assert.equal(certificateTemplates.length, certificateModules.length * 10);
  for (const m of certificateModules) {
    assert.ok(m.fields.some((f) => f.required), m.kind + " has required fields");
    assert.ok(m.fields.some((f) => f.source.includes("register_ref")), m.kind + " reproduces the register reference");
  }
  assert.ok(certificateModules.find((m) => m.kind === "baptism")!.fields.some((f) => f.key === "notations"));
  assert.equal(moduleForPath("/certificates/abc/pdf")?.key, "certificates");
  assert.equal(moduleEnabled("catechism", { modules: { catechism: false } }, {}), false);
  assert.equal(moduleEnabled("catechism", { modules: { catechism: false } }, { catechism: true }), true);
  assert.match(temporaryPassword(), /^[A-Z][a-z]+-[A-Z][a-z]+-[A-Z][a-z]+-\d{4}[!#$%&*+?]$/);
});

test("policy grants and denials refine role permissions but never unlock protected community limits", () => {
  const clerk = { role: "clerk", permissions: [], denied_permissions: [], policy_grants: ["reports.view"], policy_denials: ["members.export"] };
  assert.equal(allowed(clerk, "reports.view"), true);
  assert.equal(allowed(clerk, "members.export"), false);
  const unit = { role: "unit_president", permissions: [], denied_permissions: [], policy_grants: ["registers.approve", "archive.view"] };
  assert.equal(allowed(unit, "registers.approve"), false);
  assert.equal(allowed(unit, "archive.view"), false);
});

test("archdiocese template selection, parish issuing, modules, roles, value lists and passwords", async () => {
  const suffix = randomUUID().slice(0, 8);
  const password = "Certificates-test-" + suffix;
  const pw = await hash(password);
  const arch = (await pool.query("INSERT INTO archdioceses(name) VALUES($1) RETURNING id", ["Cert diocese " + suffix])).rows[0].id;
  const otherArch = (await pool.query("INSERT INTO archdioceses(name) VALUES($1) RETURNING id", ["Other cert diocese " + suffix])).rows[0].id;
  const tenant = (
    await pool.query(
      "INSERT INTO tenants(name,code,status,archdiocese_id,address,phone,email) VALUES($1,$2,'active',$3,'1 Church Lane, Testville','+91 100','office@cert.example') RETURNING id",
      ["Cert Parish " + suffix, "CERT-" + suffix, arch],
    )
  ).rows[0].id;
  const otherTenant = (
    await pool.query("INSERT INTO tenants(name,code,status,archdiocese_id) VALUES($1,$2,'active',$3) RETURNING id", ["Other Parish " + suffix, "OCERT-" + suffix, otherArch])
  ).rows[0].id;
  await scoped(tenant, async (db) => {
    await seedSchemas(db, tenant);
    for (const role of ["admin", "priest", "clerk"])
      await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5)", [tenant, `${role}-${suffix}@cert.example`, "Synthetic " + role, role, pw]);
  });
  await scoped(otherTenant, async (db) => {
    await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,'Other admin','admin',$3)", [otherTenant, `other-${suffix}@cert.example`, pw]);
  });
  await pool.query("INSERT INTO users(name,email,role,archdiocese_id,password_hash) VALUES('Diocese office',$1,'archdiocese_admin',$2,$3)", [`office-${suffix}@cert.example`, arch, pw]);
  const office = await login(`office-${suffix}@cert.example`, password);
  const admin = await login(`admin-${suffix}@cert.example`, password);
  const priest = await login(`priest-${suffix}@cert.example`, password);
  let clerk = await login(`clerk-${suffix}@cert.example`, password);

  // An approved baptism entry to certify.
  const schema = (await call(admin, "/schemas?limit=100")).body.items.find((s: any) => s.kind === "baptism");
  const person = await call(admin, "/persons", { name: "Certified Child", birth_date: "2020-01-15", date_precision: "exact" });
  const entry = await call(admin, "/entries", { schema_id: schema.id, person_id: person.body.id, entry_no: "BAP-C-" + suffix, event_date: "2020-02-02", date_precision: "exact", fields: {} });
  assert.equal(entry.status, 201, JSON.stringify(entry.body));
  assert.equal((await call(admin, `/entries/${entry.body.id}/transition`, { status: "submitted" })).status, 200);
  assert.equal((await call(priest, `/entries/${entry.body.id}/transition`, { status: "approved" })).status, 200);

  // Parish cannot issue before the archdiocese chooses a template.
  const prep = await call(priest, "/certificates/prepare/" + entry.body.id);
  assert.equal(prep.status, 200, JSON.stringify(prep.body));
  assert.equal(prep.body.letterhead.address, "1 Church Lane, Testville");
  assert.equal(prep.body.fields.find((f: any) => f.key === "full_name").register_value, "Certified Child");
  const issueBody = { entry_id: entry.body.id, purpose: "Marriage preparation", signatory_name: "Rev. Fr. Test", signatory_title: "Parish Priest" };
  assert.equal((await call(priest, "/certificates/issue", issueBody)).status, 409);

  // Only the archdiocese / super administrator chooses templates.
  assert.equal((await call(admin, "/certificates/selection/baptism", { template_key: "baptism:royal" }, "PUT")).status, 403);
  assert.equal((await call(office, "/certificates/selection/baptism", { template_key: "marriage:royal" }, "PUT")).status, 400);
  const sel = await call(office, "/certificates/selection/baptism", { template_key: "baptism:royal", archdiocese_id: arch }, "PUT");
  assert.equal(sel.status, 200, JSON.stringify(sel.body));
  const catalog = await call(priest, "/certificates/catalog");
  assert.equal(catalog.body.selections.find((s: any) => s.kind === "baptism").template_key, "baptism:royal");
  assert.equal(catalog.body.can_design, false);
  const other = await login(`other-${suffix}@cert.example`, password);
  assert.equal((await call(other, "/certificates/catalog")).body.selections.length, 0, "selections stay inside their archdiocese");

  // Corrections against the register need a reason and are flagged.
  const corrected = { ...issueBody, values: { full_name: "Certified Child Joseph" } };
  assert.equal((await call(priest, "/certificates/issue", corrected)).status, 400);
  const issued = await call(priest, "/certificates/issue", { ...corrected, correction_reason: "Name spelled as on civil birth certificate" });
  assert.equal(issued.status, 201, JSON.stringify(issued.body));
  const list = await call(priest, "/certificates");
  const row = list.body.items.find((c: any) => c.id === issued.body.id);
  assert.equal(row.template_key, "baptism:royal");
  assert.equal(row.corrected, true);
  assert.equal(row.purpose, "Marriage preparation");
  const pdf = await call(priest, `/certificates/${issued.body.id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.match(pdf.type, /pdf/);
  assert.equal(Buffer.from(pdf.body as ArrayBuffer).subarray(0, 4).toString(), "%PDF");

  // Modules: archdiocese switch, parish override, server enforcement.
  assert.equal((await call(admin, "/access/policy", { modules: { certificates: false } }, "PUT")).status, 403);
  assert.equal((await call(office, "/access/policy", { archdiocese_id: arch, modules: { certificates: false } }, "PUT")).status, 200);
  assert.equal((await call(priest, "/certificates/catalog")).status, 403);
  assert.equal((await call(priest, "/auth/me")).body.modules.certificates, false);
  assert.equal((await call(office, `/access/parishes/${tenant}/modules`, { modules: { certificates: true } }, "PUT")).status, 200);
  assert.equal((await call(priest, "/certificates/catalog")).status, 200);
  assert.ok([403, 404].includes((await call(office, `/access/parishes/${otherTenant}/modules`, { modules: { certificates: false } }, "PUT")).status), "other archdiocese parish is out of reach");
  await call(office, `/access/parishes/${tenant}/modules`, { modules: { certificates: null } }, "PUT");
  await call(office, "/access/policy", { archdiocese_id: arch, modules: {} }, "PUT");

  // Role grants / denials and value lists.
  const grant = await call(office, "/access/policy", { archdiocese_id: arch, role_denials: { clerk: ["members.create"] }, value_lists: { clergy_titles: ["Rev. Fr.", "Msgr."] } }, "PUT");
  assert.equal(grant.status, 200, JSON.stringify(grant.body));
  const meClerk = await call(clerk, "/auth/me");
  assert.equal(meClerk.body.user.permissions.includes("members.create"), false);
  assert.deepEqual(meClerk.body.value_lists.clergy_titles, ["Rev. Fr.", "Msgr."]);
  assert.equal((await call(clerk, "/persons", { name: "Denied" })).status, 403);
  await call(office, "/access/policy", { archdiocese_id: arch, role_denials: {} }, "PUT");
  assert.equal((await call(clerk, "/persons", { name: "Allowed again" })).status, 201);

  // Password change by the member.
  assert.equal((await call(clerk, "/auth/password", { current_password: "wrong", new_password: "Another-password-1" })).status, 400);
  assert.equal((await call(clerk, "/auth/password", { current_password: password, new_password: "short1" })).status, 400);
  const changed = await call(clerk, "/auth/password", { current_password: password, new_password: "Clerk-new-password-" + suffix });
  assert.equal(changed.status, 200);
  clerk = await login(`clerk-${suffix}@cert.example`, "Clerk-new-password-" + suffix);

  // Archdiocese reset: scoped, forces a change, signs out sessions.
  const accounts = await call(office, "/access/accounts");
  assert.ok(accounts.body.items.some((a: any) => a.email === `clerk-${suffix}@cert.example`));
  assert.ok(!accounts.body.items.some((a: any) => a.email === `other-${suffix}@cert.example`), "other archdiocese is out of scope");
  const otherId = (await pool.query("SELECT id FROM users WHERE email=$1", [`other-${suffix}@cert.example`])).rows[0].id;
  assert.equal((await call(office, `/access/accounts/${otherId}/reset-password`, {})).status, 404);
  assert.equal((await call(admin, `/access/accounts/${clerk.me.user.id}/reset-password`, {})).status, 403);
  const reset = await call(office, `/access/accounts/${clerk.me.user.id}/reset-password`, {});
  assert.equal(reset.status, 200);
  assert.equal((await call(clerk, "/auth/me")).status, 401, "existing sessions end");
  const temp = await login(`clerk-${suffix}@cert.example`, reset.body.password);
  assert.equal(temp.me.must_change_password, true);
  assert.equal((await call(temp, "/persons")).status, 403);
  assert.equal((await call(temp, "/auth/password", { current_password: reset.body.password, new_password: "Clerk-final-password-" + suffix })).status, 200);
  assert.equal((await call(temp, "/persons")).status, 200);
});
