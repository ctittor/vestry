import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import app from "../server/app.js";
import { pool, scoped } from "../server/db.js";
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { seedSchemas } from "../server/app.js";
import { allowed } from "../server/security.js";
import { easter, liturgicalFeasts, expandEvents } from "../shared/calendar.js";

const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
const origin = new URL(base).origin;
type Client = { cookie: string; csrf: string; user: any; me: any };
async function call(client: Client | undefined, path: string, body?: unknown, method = body ? "POST" : "GET") {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(client ? { Cookie: client.cookie, "X-CSRF-Token": client.csrf } : {}),
      Origin: origin,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function login(email: string, password: string): Promise<Client> {
  const r = await fetch(base + "/auth/login", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, 200);
  const cookie = r.headers.get("set-cookie")!.split(";")[0];
  const me = await call({ cookie, csrf: "", user: null, me: null }, "/auth/me");
  return { cookie, csrf: me.body.csrf, user: me.body.user, me: me.body };
}
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
});

test("liturgical calendar and recurrence expansion", () => {
  assert.equal(easter(2026), "2026-04-05");
  assert.equal(easter(2027), "2027-03-28");
  assert.equal(easter(2025), "2025-04-20");
  const f = liturgicalFeasts(2026);
  const find = (t: string) => f.find((x) => x.title.startsWith(t))?.date;
  assert.equal(find("Ash Wednesday"), "2026-02-18");
  assert.equal(find("Pentecost"), "2026-05-24");
  assert.equal(find("First Sunday of Advent"), "2026-11-29");
  assert.equal(find("Our Lord Jesus Christ"), "2026-11-22");
  assert.equal(find("Nativity of the Lord"), "2026-12-25");
  // 2035: Easter is 25 March, so St Joseph (19 March) falls in Holy Week and moves to Saturday 17 March.
  assert.equal(easter(2035), "2035-03-25");
  assert.equal(liturgicalFeasts(2035).find((x) => x.title.startsWith("St Joseph"))?.date, "2035-03-17");
  assert.equal(liturgicalFeasts(2024).find((x) => x.title.startsWith("St Joseph"))?.date, "2024-03-19");
  // 2024: Annunciation fell in Holy Week and moved to the Monday after Divine Mercy Sunday (8 April).
  assert.equal(liturgicalFeasts(2024).find((x) => x.title.startsWith("Annunciation"))?.date, "2024-04-08");
  const masses = expandEvents(
    [{ id: "m", kind: "mass", title: "Mass", starts_on: "2026-01-04", recurrence: "weekly", weekdays: [0, 3] }],
    "2026-12-01",
    "2026-12-31",
  );
  assert.deepEqual(
    masses.map((o) => o.date),
    ["2026-12-02", "2026-12-06", "2026-12-09", "2026-12-13", "2026-12-16", "2026-12-20", "2026-12-23", "2026-12-27", "2026-12-30"],
  );
  const yearly = expandEvents([{ id: "f", kind: "feast", title: "Feast", starts_on: "2020-02-29", recurrence: "yearly" }], "2023-01-01", "2028-12-31");
  assert.deepEqual(yearly.map((o) => o.date), ["2024-02-29", "2028-02-29"]);
  const span = expandEvents([{ id: "s", kind: "celebration", title: "Feast days", starts_on: "2026-12-30", ends_on: "2027-01-02", recurrence: "none" }], "2027-01-01", "2027-01-31");
  assert.deepEqual(span.map((o) => o.date), ["2027-01-01", "2027-01-02"]);
});

test("community roles can never receive sacramental or archive rights", () => {
  const unit = { role: "unit_president", permissions: ["registers.create", "registers.approve", "archive.view", "members.export"], denied_permissions: [] };
  for (const p of ["registers.create", "registers.approve", "archive.view", "members.export"]) assert.equal(allowed(unit, p), false, p);
  assert.equal(allowed(unit, "members.create"), true);
  const teacher = { role: "catechism_teacher", permissions: ["members.view", "registers.view"], denied_permissions: [] };
  assert.equal(allowed(teacher, "members.view"), false);
  assert.equal(allowed(teacher, "registers.view"), false);
  assert.equal(allowed(teacher, "catechism.teach"), true);
  assert.equal(allowed(teacher, "catechism.manage"), false);
});

test("clergy, officiants, calendar, unit president scope and catechism", async () => {
  const suffix = randomUUID().slice(0, 8);
  const password = "Parish-life-test-" + suffix;
  const pw = await hash(password);
  const tenants: string[] = [];
  const units: Record<string, string> = {};
  for (const code of ["A", "B"]) {
    const t = (
      await pool.query("INSERT INTO tenants(name,code,status) VALUES($1,$2,'active') RETURNING id", ["Life " + code, "LIFE-" + suffix + code])
    ).rows[0];
    tenants.push(t.id);
    await scoped(t.id, async (db) => {
      await seedSchemas(db, t.id);
      for (const role of ["admin", "priest", "clerk"])
        await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5)", [t.id, `${role}-${suffix}${code}@life.example`, "Synthetic " + role, role, pw]);
      for (const u of ["North", "South"]) units[code + u] = (await db.query("INSERT INTO parish_units(tenant_id,name) VALUES($1,$2) RETURNING id", [t.id, u])).rows[0].id;
    });
  }
  const admin = await login(`admin-${suffix}A@life.example`, password);
  const priest = await login(`priest-${suffix}A@life.example`, password);
  const adminB = await login(`admin-${suffix}B@life.example`, password);

  // Clergy: a new current parish priest moves the previous one to former service.
  const first = await call(admin, "/clergy", { name: "Old Priest", role: "parish_priest", start_date: "2015-06-01" });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const pp = await call(admin, "/clergy", { name: "New Priest", role: "parish_priest", start_date: "2024-06-01", ordination_date: "2001-12-28", feast_day: "3 July", phone: "+91 1" });
  assert.equal(pp.status, 201);
  const vicar = await call(admin, "/clergy", { name: "Assistant", role: "assistant_vicar" });
  const list = await call(priest, "/clergy");
  assert.equal(list.body.items.find((c: any) => c.name === "Old Priest").status, "former");
  assert.equal(list.body.items.filter((c: any) => c.role === "parish_priest" && c.status === "current").length, 1);
  assert.equal((await call(adminB, "/clergy")).body.items.length, 0, "clergy are parish-isolated");
  assert.equal((await call(adminB, "/clergy/" + pp.body.id, { name: "X", role: "vicar" }, "PATCH")).status, 404);

  // Officiant on register entries, carried into history and amendments.
  const schema = (await call(admin, "/schemas?limit=100")).body.items.find((s: any) => s.kind === "baptism");
  const hh = await call(admin, "/households", { name: "Fixture house", unit_id: units.ANorth });
  const person = await call(admin, "/persons", { name: "Baptised child", household_id: hh.body.id });
  assert.equal(person.status, 201);
  assert.match(person.body.membership_no, /^LIFE[0-9A-F]{4}-\d+$/, "automatic membership number");
  const entry = await call(admin, "/entries", { schema_id: schema.id, person_id: person.body.id, entry_no: "BAP-" + suffix, officiant_id: pp.body.id, officiant_role: "Celebrant", fields: {} });
  assert.equal(entry.status, 201, JSON.stringify(entry.body));
  assert.equal(entry.body.minister, "Rev. Fr. New Priest");
  const detail = await call(priest, "/entries/" + entry.body.id);
  assert.equal(detail.body.officiant.name, "New Priest");
  assert.equal(detail.body.officiant_role, "Celebrant");
  const foreign = await call(adminB, "/entries", { schema_id: (await call(adminB, "/schemas?limit=100")).body.items[0].id, person_id: (await call(adminB, "/persons", { name: "B person" })).body.id, entry_no: "X-" + suffix, officiant_id: pp.body.id, fields: {} });
  assert.equal(foreign.status, 404, "cannot use another parish's priest as officiant");
  assert.equal((await call(admin, "/search?q=New Priest")).body.items.some((i: any) => i.id === entry.body.id), true);

  // Calendar: mass timings, settings and validation.
  const mass = await call(admin, "/calendar", { kind: "mass", title: "Holy Mass", starts_on: "2026-01-04", recurrence: "weekly", weekdays: [0], start_time: "07:00", officiant_id: vicar.body.id });
  assert.equal(mass.status, 201, JSON.stringify(mass.body));
  assert.equal((await call(admin, "/calendar", { kind: "feast", title: "Bad", starts_on: "2026-05-02", ends_on: "2026-05-01" })).status, 400);
  const cal = await call(priest, "/calendar?from=2026-12-01&to=2026-12-31");
  assert.equal(cal.body.items[0].start_time, "07:00");
  assert.equal(cal.body.items[0].officiant_display, "Rev. Fr. Assistant");
  assert.equal(cal.body.general_calendar, true);
  assert.equal((await call(admin, "/calendar/settings", { general_calendar: false }, "PATCH")).status, 200);
  assert.equal((await call(priest, "/calendar")).body.general_calendar, false);
  assert.equal((await call(adminB, "/calendar")).body.items.length, 0);
  assert.equal((await call(adminB, "/calendar/" + mass.body.id, undefined, "DELETE")).status, 404);

  // Unit president: invitation requires a unit; access is limited to that unit and never sacraments.
  assert.equal((await call(admin, "/invitations", { name: "UP", email: `up-${suffix}@life.example`, role: "unit_president" })).status, 400);
  const inv = await call(admin, "/invitations", { name: "Unit President", email: `up-${suffix}@life.example`, role: "unit_president", unit_id: units.ANorth });
  assert.equal(inv.status, 201);
  await pool.query("UPDATE users SET active=true,password_hash=$1 WHERE email=$2", [pw, `up-${suffix}@life.example`]);
  const southHouse = await call(admin, "/households", { name: "South house", unit_id: units.ASouth });
  await call(admin, "/persons", { name: "South member", household_id: southHouse.body.id });
  const up = await login(`up-${suffix}@life.example`, password);
  assert.equal(up.me.unit.id, units.ANorth);
  const households = await call(up, "/households");
  assert.deepEqual(households.body.items.map((h: any) => h.name), ["Fixture house"]);
  assert.equal((await call(up, "/persons")).body.items.every((p: any) => p.unit_name === "North"), true);
  assert.equal((await call(up, "/units")).body.items.length, 1);
  assert.equal((await call(up, "/entries")).status, 403);
  assert.equal((await call(up, "/entries/" + entry.body.id)).status, 403);
  assert.equal((await call(up, "/entries", { schema_id: schema.id, person_id: person.body.id, entry_no: "UP-" + suffix, fields: {} })).status, 403);
  assert.equal((await call(up, "/persons/" + southHouse.body.id + "/profile")).status, 404);
  const southPerson = (await call(admin, "/persons?unit=" + units.ASouth)).body.items[0];
  assert.equal((await call(up, "/persons/" + southPerson.id, { name: "Hijack" }, "PATCH")).status, 404);
  assert.equal((await call(up, "/persons", { name: "Into south", household_id: southHouse.body.id })).status, 404);
  assert.equal((await call(up, "/persons", { name: "No household" })).status, 400);
  // A household created by a unit president is always in their unit, whatever unit is requested.
  const forced = await call(up, "/households", { name: "Forced", unit_id: units.ASouth });
  assert.equal(forced.body.unit_id, units.ANorth);
  const quick = await call(up, "/households/quick", { name: "Quick family", submit: true, members: [{ name: "Head", relation_to_head: "head", gender: "male", birth_date: "1980-01-01" }, { name: "Spouse", relation_to_head: "spouse", gender: "female" }] });
  assert.equal(quick.status, 201, JSON.stringify(quick.body));
  assert.equal(quick.body.household.status, "submitted");
  assert.equal(quick.body.members.length, 2);
  assert.notEqual(quick.body.members[0].membership_no, quick.body.members[1].membership_no);
  assert.equal((await call(up, `/households/${quick.body.household.id}/transition`, { status: "approved", revision: 1 })).status, 403);
  assert.equal((await call(priest, `/households/${quick.body.household.id}/transition`, { status: "approved", revision: 1 })).status, 200);
  const summary = await call(up, "/unit-summary");
  assert.equal(summary.body.unit.name, "North");
  assert.equal(summary.body.members.total, 3);
  // Membership numbers stay unique across units even though the president sees only their unit.
  const all = (await pool.query("SELECT membership_no FROM persons WHERE tenant_id=$1", [tenants[0]])).rows.map((r) => r.membership_no);
  assert.equal(new Set(all).size, all.length);

  // Catechism
  const year = await call(admin, "/catechism/years", { label: "2026-27", starts_on: "2026-06-01", ends_on: "2027-03-31" });
  assert.equal(year.status, 201);
  assert.equal(year.body.is_current, true, "first academic year becomes current");
  const next = await call(admin, "/catechism/years", { label: "2027-28" });
  const c3 = await call(admin, "/catechism/classes", { year_id: year.body.id, standard: 3, division: "a" });
  assert.equal(c3.body.division, "A");
  const c3b = await call(admin, "/catechism/classes", { year_id: year.body.id, standard: 3, division: "B" });
  const n4 = await call(admin, "/catechism/classes", { year_id: next.body.id, standard: 4, division: "A" });
  assert.equal((await call(admin, "/catechism/classes", { year_id: year.body.id, standard: 3, division: "A" })).status, 409);
  const t1 = await call(admin, "/catechism/teachers", { name: "Teacher One", email: `t1-${suffix}@life.example`, joining_year: 2020 });
  const t2 = await call(admin, "/catechism/teachers", { name: "Teacher Two" });
  assert.equal((await call(admin, `/catechism/classes/${c3.body.id}/teachers`, { teacher_id: t1.body.id, start_date: "2026-06-01" })).status, 201);
  // Changing the class teacher closes the previous assignment and keeps history.
  assert.equal((await call(admin, `/catechism/classes/${c3b.body.id}/teachers`, { teacher_id: t2.body.id, start_date: "2026-06-01" })).status, 201);
  assert.equal((await call(admin, `/catechism/classes/${c3b.body.id}/teachers`, { teacher_id: t1.body.id, start_date: "2026-09-01" })).status, 201);
  const c3bDetail = await call(admin, "/catechism/classes/" + c3b.body.id);
  assert.equal(c3bDetail.body.teachers.find((t: any) => t.teacher_id === t2.body.id).end_date, "2026-08-31");
  assert.equal(c3bDetail.body.teachers.filter((t: any) => !t.end_date).length, 1);
  // Student linked to the member register shows sacraments.
  const s1 = await call(admin, "/catechism/students", { name: "Student One", person_id: person.body.id, gender: "female", class_id: c3.body.id, roll_no: "1", guardian_name: "Parent" });
  assert.equal(s1.status, 201, JSON.stringify(s1.body));
  const s2 = await call(admin, "/catechism/students", { name: "Student Two", gender: "male", class_id: c3.body.id, roll_no: "2" });
  const s3 = await call(admin, "/catechism/students", { name: "Student Three", class_id: c3b.body.id });
  assert.equal((await call(admin, "/catechism/enrollments", { student_id: s1.body.id, class_id: c3b.body.id })).status, 409, "one class per year");
  const profile = await call(admin, "/catechism/students/" + s1.body.id);
  assert.equal(profile.body.sacraments[0].kind, "baptism");
  assert.equal(profile.body.sacraments[0].status, "draft");
  // Teacher login sees only assigned classes.
  const tInv = await call(admin, "/invitations", { name: "Teacher One", email: `t1-${suffix}@life.example`, role: "catechism_teacher", catechism_teacher_id: t1.body.id });
  assert.equal(tInv.status, 201, JSON.stringify(tInv.body));
  await pool.query("UPDATE users SET active=true,password_hash=$1 WHERE email=$2", [pw, `t1-${suffix}@life.example`]);
  const teacher = await login(`t1-${suffix}@life.example`, password);
  const tSummary = await call(teacher, "/catechism/summary");
  assert.deepEqual(tSummary.body.classes.map((c: any) => c.division).sort(), ["A", "B"]);
  assert.equal(tSummary.body.can_manage, false);
  assert.equal((await call(teacher, "/persons")).status, 403);
  assert.equal((await call(teacher, "/catechism/students", { name: "Nope" })).status, 403);
  assert.equal((await call(teacher, "/catechism/teachers/" + t2.body.id)).status, 403);
  // Remove teacher from B: B students become invisible.
  const bAssign = c3bDetail.body.teachers.find((t: any) => t.teacher_id === t1.body.id);
  await call(admin, `/catechism/assignments/${bAssign.id}/end`, {});
  // Other classes stay visible to the teacher, read-only.
  const otherClass = await call(teacher, "/catechism/classes/" + c3b.body.id);
  assert.equal(otherClass.status, 200);
  assert.equal(otherClass.body.can_edit, false);
  const otherStudent = await call(teacher, "/catechism/students/" + s3.body.id);
  assert.equal(otherStudent.status, 200);
  assert.equal(otherStudent.body.can_edit, false);
  assert.equal((await call(teacher, "/catechism/students/" + s3.body.id, { name: "Changed" }, "PATCH")).status, 403);
  assert.equal((await call(teacher, `/catechism/classes/${c3b.body.id}/attendance`, { date: "2026-10-04", records: [] }, "PUT")).status, 403);
  assert.equal((await call(teacher, `/catechism/classes/${c3b.body.id}/attendance?date=2026-10-04`)).body.can_edit, false);
  assert.equal((await call(teacher, "/catechism/students")).body.total, 3, "whole parish is viewable");
  assert.equal((await call(teacher, "/catechism/students?mine=1")).body.total, 2, "my class filter");
  // Own class: the teacher corrects a student's details; status and the member link are kept.
  const ownEdit = await call(teacher, "/catechism/students/" + s2.body.id, { name: "Student Two Corrected", gender: "male", contact_phone: "+91 5", status: "discontinued", person_id: person.body.id }, "PATCH");
  assert.equal(ownEdit.status, 200, JSON.stringify(ownEdit.body));
  assert.equal(ownEdit.body.name, "Student Two Corrected");
  assert.equal(ownEdit.body.status, "active");
  assert.equal(ownEdit.body.person_id, null);
  // Teacher's own profile.
  const me = await call(teacher, "/catechism/me");
  assert.equal(me.body.id, t1.body.id);
  assert.equal(me.body.assignments.filter((a: any) => !a.end_date).length, 1);
  const meEdit = await call(teacher, "/catechism/me", { name: "Teacher One", phone: "+91 777", address: "New address", status: "inactive" }, "PATCH");
  assert.equal(meEdit.status, 200);
  assert.equal(meEdit.body.phone, "+91 777");
  assert.equal(meEdit.body.status, "active", "status is managed by the office");
  assert.equal((await call(admin, "/catechism/me")).status, 404);
  // Teacher records textbooks, attendance and marks for own class.
  const cls = await call(teacher, "/catechism/classes/" + c3.body.id);
  const [e1, e2] = cls.body.students.map((s: any) => s.enrollment_id);
  assert.equal((await call(teacher, `/catechism/classes/${c3.body.id}/textbooks`, { enrollment_ids: [e1], issued: true })).body.updated, 1);
  assert.equal((await call(teacher, `/catechism/enrollments/${e1}`, { status: "promoted" }, "PATCH")).status, 403);
  assert.equal((await call(teacher, `/catechism/classes/${c3.body.id}/attendance`, { date: "2026-10-04", records: [{ enrollment_id: e1, present: true }, { enrollment_id: e2, present: false }] }, "PUT")).status, 200);
  const exam = await call(admin, "/catechism/exams", { year_id: year.body.id, name: "Final", kind: "final", max_marks: 100, pass_marks: 40 });
  assert.equal((await call(teacher, `/catechism/exams/${exam.body.id}/marks`, { class_id: c3.body.id, marks: [{ enrollment_id: e1, score: 120 }] }, "PUT")).status, 400);
  assert.equal((await call(teacher, `/catechism/exams/${exam.body.id}/marks`, { class_id: c3.body.id, marks: [{ enrollment_id: e1, score: 88 }, { enrollment_id: e2, score: 21 }] }, "PUT")).status, 200);
  assert.equal((await call(teacher, `/catechism/exams/${exam.body.id}/marks`, { class_id: c3b.body.id, marks: [] }, "PUT")).status, 403);
  const after1 = await call(admin, "/catechism/classes/" + c3.body.id);
  assert.equal(after1.body.students.find((s: any) => s.enrollment_id === e1).textbook_issued, true);
  assert.equal(after1.body.students.find((s: any) => s.enrollment_id === e2).attendance_pct, 0);
  // Year-end promotion.
  const promo = await call(admin, `/catechism/classes/${c3.body.id}/promote`, { target_year_id: next.body.id, decisions: [{ enrollment_id: e1, decision: "promoted" }, { enrollment_id: e2, decision: "retained" }] });
  assert.equal(promo.status, 409, "missing standard 3 in next year is reported");
  await call(admin, "/catechism/classes", { year_id: next.body.id, standard: 3, division: "A" });
  const promo2 = await call(admin, `/catechism/classes/${c3.body.id}/promote`, { target_year_id: next.body.id, decisions: [{ enrollment_id: e1, decision: "promoted" }, { enrollment_id: e2, decision: "retained" }] });
  assert.equal(promo2.status, 200, JSON.stringify(promo2.body));
  assert.deepEqual([promo2.body.promoted, promo2.body.retained], [1, 1]);
  const history = await call(admin, "/catechism/students/" + s1.body.id);
  assert.equal(history.body.enrollments.length, 2);
  assert.equal(history.body.enrollments[0].class_id, n4.body.id);
  assert.equal(history.body.enrollments[1].marks[0].passed, true);
  // Isolation: another parish sees nothing.
  assert.equal((await call(adminB, "/catechism/students/" + s1.body.id)).status, 404);
  assert.equal((await call(adminB, "/catechism/summary")).body.years.length, 0);
  // Unit presidents have no catechism access.
  assert.equal((await call(up, "/catechism/summary")).status, 403);
});

test("certificate verification works without a superuser database owner", async () => {
  const r = await call(undefined, "/verify/VR-NOT-A-REAL-REFERENCE");
  assert.deepEqual(r.body, { status: "not_found" });
});
