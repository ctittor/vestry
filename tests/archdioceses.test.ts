import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import app, { seedSchemas } from "../server/app.js";
import { pool, scoped } from "../server/db.js";
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { allowed, roles } from "../server/security.js";

const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
const origin = new URL(base).origin;
type Client = { cookie: string; csrf: string };
async function call(c: Client, path: string, body?: unknown, method = body ? "POST" : "GET", headers: Record<string, string> = {}) {
  const r = await fetch(base + path, {
    method,
    headers: { Cookie: c.cookie, "X-CSRF-Token": c.csrf, Origin: origin, "Content-Type": "application/json", "X-Change-Reason": "Synthetic integration test", ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
}
async function login(email: string, password: string): Promise<Client> {
  const r = await fetch(base + "/auth/login", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  assert.equal(r.status, 200, email);
  const cookie = r.headers.get("set-cookie")!.split(";")[0];
  const me = await (await fetch(base + "/auth/me", { headers: { Cookie: cookie } })).json();
  return { cookie, csrf: me.csrf };
}
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
});

test("the Overseer holds only viewing rights", () => {
  assert.ok(roles.overseer.length > 5);
  for (const p of roles.overseer) assert.match(p, /\.(view|download_original)$/, p);
  const o = { role: "overseer", permissions: [] as string[], denied_permissions: [] };
  for (const p of ["members.view", "registers.view", "bookings.view", "clergy_registry.view", "catechism.view", "archive.view", "team.view"]) assert.ok(allowed(o, p), p);
  for (const p of ["members.create", "registers.approve", "bookings.manage", "content.delete", "users.manage", "printers.manage", "clergy_registry.manage"]) assert.equal(allowed(o, p), false, p);
});

test("the super administrator provisions archdioceses; the Overseer sees everything and changes nothing", async () => {
  const suffix = randomUUID().slice(0, 8);
  const password = "Archdiocese-test-" + suffix;
  const pw = await hash(password);
  await pool.query("INSERT INTO users(name,email,role,password_hash) VALUES('Arch super',$1,'platform_admin',$2)", [`super-${suffix}@ar.example`, pw]);
  const superAdmin = await login(`super-${suffix}@ar.example`, password);

  // Provisioning with a first administrator (who must choose a new password).
  const a = await call(superAdmin, "/archdioceses", {
    name: `Archdiocese of Testpur ${suffix}`,
    short_name: "Testpur",
    code: `TP-${suffix.slice(0, 5)}`,
    kind: "archeparchy",
    rite: "syro_malabar",
    head_title: "Archbishop",
    head_name: "Mar Synthetic",
    website: "https://example.org",
    admin: { name: "Testpur office", email: `office-${suffix}@ar.example`, password },
  });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.code, `TP-${suffix.slice(0, 5)}`.toUpperCase());
  assert.equal(a.body.kind, "archeparchy");
  assert.ok(a.body.admin?.id);
  assert.equal((await pool.query("SELECT must_change_password FROM users WHERE id=$1", [a.body.admin.id])).rows[0].must_change_password, true);
  assert.equal((await call(superAdmin, "/archdioceses", { name: `archdiocese of testpur ${suffix}` })).status, 409, "duplicate names are refused");
  assert.equal((await call(superAdmin, "/archdioceses", { name: "Bad code " + suffix, code: "no spaces!" })).status, 400);
  const b = (await call(superAdmin, "/archdioceses", { name: `Diocese of Otherpur ${suffix}`, kind: "diocese" })).body;
  assert.match(b.code, /^OTHERP-/, "a code is generated");
  const empty = (await call(superAdmin, "/archdioceses", { name: `Empty eparchy ${suffix}`, kind: "eparchy" })).body;

  // A forane and parish in each archdiocese, created by the super administrator.
  const parishIn = async (aid: string, code: string) => {
    const f = (await call(superAdmin, "/foranes", { name: `${code} forane ${suffix}`, code: `${code}F${suffix.slice(0, 4)}`.toUpperCase(), archdiocese_id: aid })).body;
    assert.ok(f.id, JSON.stringify(f));
    const t = (await pool.query("INSERT INTO tenants(name,code,status,archdiocese_id,forane_id) VALUES($1,$2,'active',$3,$4) RETURNING id", [`${code} Parish ${suffix}`, `${code}-${suffix}`, aid, f.id])).rows[0].id;
    await scoped(t, async (db) => {
      await seedSchemas(db, t);
      await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,'Parish admin','admin',$3)", [t, `admin-${code.toLowerCase()}-${suffix}@ar.example`, pw]);
      await db.query("INSERT INTO persons(tenant_id,membership_no,name) VALUES($1,$2,'Synthetic member')", [t, `${code}-1-${suffix}`]);
    });
    return { forane: f.id, parish: t };
  };
  const pa = await parishIn(a.body.id, "TPA");
  const pb = await parishIn(b.id, "OPB");

  // Listing and totals.
  const list = await call(superAdmin, "/archdioceses");
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const rowA = list.body.items.find((x: any) => x.id === a.body.id);
  assert.equal(rowA.parishes, 1);
  assert.equal(rowA.foranes, 1);
  assert.equal(rowA.members, 1);
  assert.equal(rowA.administrators, 1);
  assert.equal(list.body.can_manage, true);

  // Archdiocese offices see only their own profile.
  await pool.query("UPDATE users SET must_change_password=false WHERE id=$1", [a.body.admin.id]);
  const office = await login(`office-${suffix}@ar.example`, password);
  assert.equal((await call(office, "/archdioceses")).status, 403);
  assert.equal((await call(office, "/archdioceses/" + a.body.id)).status, 200);
  assert.equal((await call(office, "/archdioceses/" + b.id)).status, 403);
  assert.equal((await call(office, "/archdioceses/" + a.body.id, { name: "Renamed" }, "PATCH")).status, 403);
  const officeView = await call(office, "/archdiocese/overview?q=" + suffix);
  assert.deepEqual(officeView.body.items.map((p: any) => p.id), [pa.parish], "an archdiocese sees only its parishes");

  // Focus: the super administrator looks at one archdiocese at a time.
  const all = await call(superAdmin, "/archdiocese/overview?q=" + suffix);
  assert.equal(all.body.total, 2);
  const focused = await call(superAdmin, "/archdiocese/overview?q=" + suffix, undefined, "GET", { "X-Archdiocese-Id": b.id });
  assert.deepEqual(focused.body.items.map((p: any) => p.id), [pb.parish]);
  const ignored = await call(superAdmin, "/archdiocese/overview?q=" + suffix, undefined, "GET", { "X-Archdiocese-Id": randomUUID() });
  assert.equal(ignored.body.total, 2, "an unknown archdiocese in focus is ignored");
  assert.equal((await call(office, "/archdiocese/overview?q=" + suffix, undefined, "GET", { "X-Archdiocese-Id": b.id })).body.total, 1, "others cannot widen their scope");
  const me = await call(superAdmin, "/auth/me", undefined, "GET", { "X-Archdiocese-Id": b.id });
  assert.equal(me.body.archdiocese.id, b.id);
  assert.ok(me.body.archdioceses.some((x: any) => x.id === a.body.id));

  // The Overseer account: created by the super administrator, no archdiocese, view only.
  const ov = await call(superAdmin, "/archdiocese/users", { name: "Synthetic overseer", email: `overseer-${suffix}@ar.example`, role: "overseer", password });
  assert.equal(ov.status, 201, JSON.stringify(ov.body));
  const ovRow = (await pool.query("SELECT archdiocese_id,must_change_password FROM users WHERE id=$1", [ov.body.id])).rows[0];
  assert.equal(ovRow.archdiocese_id, null);
  assert.equal(ovRow.must_change_password, true);
  assert.equal((await call(office, "/archdiocese/users", { name: "x", email: `x-${suffix}@ar.example`, role: "overseer", password })).status, 403);
  await pool.query("UPDATE users SET must_change_password=false WHERE id=$1", [ov.body.id]);
  const overseer = await login(`overseer-${suffix}@ar.example`, password);
  const ome = await call(overseer, "/auth/me");
  assert.equal(ome.body.read_only, true);
  assert.ok(!ome.body.user.permissions.some((p: string) => !/\.(view|download_original)$/.test(p)), "only viewing rights");
  assert.equal((await call(overseer, "/archdioceses")).body.can_manage, false);
  assert.equal((await call(overseer, "/archdiocese/overview?q=" + suffix)).body.total, 2, "sees every archdiocese");
  assert.equal((await call(overseer, "/foranes")).status, 200);
  assert.equal((await call(overseer, "/clergy-registry?archdiocese_id=" + a.body.id)).status, 200);
  assert.equal((await call(overseer, "/central/bookings")).status, 200);
  assert.equal((await call(overseer, "/printers")).status, 200);
  assert.equal((await call(overseer, "/reports/catalog")).status, 200);
  // Inside a parish: members visible, nothing changeable.
  const people = await call(overseer, "/persons", undefined, "GET", { "X-Parish-Id": pa.parish });
  assert.equal(people.status, 200, JSON.stringify(people.body));
  assert.equal(people.body.items.length, 1);
  for (const [path, body, method, headers] of [
    ["/archdioceses", { name: "Nope " + suffix }, "POST", {}],
    ["/archdioceses/" + a.body.id, { name: "Nope" }, "PATCH", {}],
    ["/archdioceses/" + empty.id, undefined, "DELETE", {}],
    ["/persons", { name: "Nope" }, "POST", { "X-Parish-Id": pa.parish }],
    ["/printers/assignments", { scope: "parish", target_id: pa.parish, profile_id: null }, "PUT", {}],
    ["/foranes", { name: "Nope", code: "NOPE" }, "POST", {}],
    ["/data-reset/challenge", { scope: "content" }, "POST", {}],
  ] as const) {
    const r = await call(overseer, path, body ?? {}, method, headers as Record<string, string>);
    assert.equal(r.status, 403, `${method} ${path} must be refused`);
    assert.match(r.body.error, /view-only/);
  }
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM archdioceses WHERE id=$1", [empty.id])).rows[0].n, 1);

  // Suspension makes an archdiocese read-only for its offices and parishes.
  const adminB = await login(`admin-opb-${suffix}@ar.example`, password);
  assert.equal((await call(adminB, "/persons", { name: "Before suspension", household_id: null })).status === 403, false);
  assert.equal((await call(superAdmin, "/archdioceses/" + b.id, { status: "suspended" }, "PATCH")).body.status, "suspended");
  const blocked = await call(adminB, "/persons", { name: "During suspension" });
  assert.equal(blocked.status, 403);
  assert.match(blocked.body.error, /suspended/);
  assert.equal((await call(adminB, "/persons")).status, 200, "reading continues");
  await call(superAdmin, "/archdioceses/" + b.id, { status: "active" }, "PATCH");
  assert.notEqual((await call(adminB, "/persons", { name: "After suspension" })).status, 403);

  // Archiving and deleting.
  assert.equal((await call(superAdmin, "/archdioceses/" + a.body.id, { status: "archived" }, "PATCH")).status, 409, "parishes must be moved first");
  assert.equal((await call(superAdmin, "/archdioceses/" + a.body.id, undefined, "DELETE")).status, 409);
  assert.equal((await call(superAdmin, "/archdioceses/" + empty.id, undefined, "DELETE")).status, 200);
  assert.equal((await call(superAdmin, "/archdioceses/" + empty.id)).status, 404);
});
