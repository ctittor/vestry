import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import app, { seedSchemas } from "../server/app.js";
import { pool, scoped } from "../server/db.js";
import { officeScoped } from "../server/hierarchy.js";
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { allowed } from "../server/security.js";
import { today } from "../server/bookings.js";
import { amountInWords, financialYear, formatAmount, defaultBookingTypes, detailFields } from "../shared/bookings.js";
import { accessModules } from "../shared/access.js";

const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
const origin = new URL(base).origin;
type Client = { cookie: string; csrf: string; me: any };
async function raw(client: Client, path: string, init: RequestInit = {}, parish?: string) {
  return fetch(base + path, {
    ...init,
    headers: {
      Cookie: client.cookie,
      "X-CSRF-Token": client.csrf,
      Origin: origin,
      "Content-Type": "application/json",
      "X-Change-Reason": "Synthetic integration test",
      ...(parish ? { "X-Parish-Id": parish } : {}),
    },
  });
}
async function call(client: Client, path: string, body?: unknown, method = body ? "POST" : "GET", parish?: string) {
  const r = await raw(client, path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }, parish);
  return { status: r.status, body: await r.json().catch(() => null) } as { status: number; body: any };
}
async function login(email: string, password: string): Promise<Client> {
  const r = await fetch(base + "/auth/login", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  assert.equal(r.status, 200, email);
  const cookie = r.headers.get("set-cookie")!.split(";")[0];
  const me = await raw({ cookie, csrf: "", me: null }, "/auth/me");
  const body = await me.json();
  return { cookie, csrf: body.csrf, me: body };
}
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
});

test("booking vocabulary, amounts in words and financial years", () => {
  assert.equal(financialYear("2026-03-31"), "2025-26");
  assert.equal(financialYear("2026-04-01"), "2026-27");
  assert.equal(financialYear("2099-12-07"), "2099-00");
  assert.equal(amountInWords(0), "Rupees Zero Only");
  assert.equal(amountInWords(1500), "Rupees One Thousand Five Hundred Only");
  assert.equal(amountInWords(150050.5), "Rupees One Lakh Fifty Thousand Fifty and Paise Fifty Only");
  assert.equal(amountInWords(12345678), "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only");
  assert.equal(amountInWords(11), "Rupees Eleven Only");
  assert.equal(formatAmount(150050.5), "1,50,050.50");
  for (const t of defaultBookingTypes) {
    for (const f of t.required) assert.ok(t.fields.includes(f), `${t.code} requires ${f}`);
    for (const f of t.fields) assert.ok(detailFields[f], f);
  }
  assert.ok(["holy_mass", "nercha", "offering", "oppees", "baptism"].every((c) => defaultBookingTypes.some((t) => t.code === c)));
  assert.ok(accessModules.some((m) => m.key === "bookings" && m.paths.test("/bookings/setup") && m.paths.test("/stations")));
  const r = (role: string, p: string, extra: string[] = []) => allowed({ role, permissions: extra, denied_permissions: [] }, p);
  for (const role of ["admin", "priest"]) assert.ok(r(role, "bookings.settings"), role);
  assert.ok(r("secretary", "bookings.cancel") && !r("secretary", "bookings.settings"));
  assert.ok(r("clerk", "bookings.manage") && !r("clerk", "bookings.cancel"));
  assert.ok(r("auditor", "bookings.view") && !r("auditor", "bookings.manage"));
  assert.equal(r("archivist", "bookings.view"), false);
  for (const role of ["unit_president", "catechism_head", "catechism_teacher"]) assert.equal(r(role, "bookings.view", ["bookings.view"]), false, role);
  assert.ok(r("platform_admin", "printers.manage"));
  for (const role of ["archdiocese_admin", "archdiocese_staff", "forane_admin", "admin"]) assert.equal(r(role, "printers.manage"), false, role);
  for (const role of ["archdiocese_admin", "archdiocese_staff", "forane_admin"]) assert.ok(r(role, "bookings.view"), role);
});

test("parish bookings, manual payments, receipts, printers and dashboards", async () => {
  const suffix = randomUUID().slice(0, 8);
  const password = "Bookings-test-" + suffix;
  const pw = await hash(password);
  const arch = (await pool.query("INSERT INTO archdioceses(name) VALUES($1) RETURNING id", ["Booking diocese " + suffix])).rows[0].id;
  const other = (await pool.query("INSERT INTO archdioceses(name) VALUES($1) RETURNING id", ["Other booking diocese " + suffix])).rows[0].id;
  const forane_ = (name: string, code: string) =>
    officeScoped({ role: "platform_admin" } as any, async (db) => (await db.query("INSERT INTO foranes(archdiocese_id,name,code) VALUES($1,$2,$3) RETURNING id", [arch, name, code])).rows[0].id);
  const fa = await forane_("Booking forane A " + suffix, "BFA-" + suffix.slice(0, 5).toUpperCase());
  const fb = await forane_("Booking forane B " + suffix, "BFB-" + suffix.slice(0, 5).toUpperCase());
  const parish = async (code: string, aid: string, forane: string | null) => {
    const id = (await pool.query("INSERT INTO tenants(name,code,status,archdiocese_id,forane_id) VALUES($1,$2,'active',$3,$4) RETURNING id", [`${code} Parish ${suffix}`, `${code}-${suffix}`, aid, forane])).rows[0].id;
    await scoped(id, async (db) => {
      await seedSchemas(db, id);
      const unit = (await db.query("INSERT INTO parish_units(tenant_id,name) VALUES($1,'Booking unit') RETURNING id", [id])).rows[0].id;
      for (const role of ["admin", "secretary", "clerk", "auditor", "archivist"])
        await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5)", [id, `${role}-${code.toLowerCase()}-${suffix}@bk.example`, "Synthetic " + role, role, pw]);
      await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash,unit_id) VALUES($1,$2,'Unit lead','unit_president',$3,$4)", [id, `unit-${code.toLowerCase()}-${suffix}@bk.example`, pw, unit]);
      const h = (await db.query("INSERT INTO households(tenant_id,name,unit_id) VALUES($1,'Devotee family',$2) RETURNING id", [id, unit])).rows[0].id;
      await db.query("INSERT INTO persons(tenant_id,household_id,membership_no,name,phone) VALUES($1,$2,$3,'Devotee Member','+91 90000 22222')", [id, h, `BK-${code}-${suffix}`]);
    });
    return id;
  };
  const a = await parish("BKA", arch, fa);
  const b = await parish("BKB", arch, fb);
  const x = await parish("BKX", other, null);
  await pool.query("INSERT INTO users(name,email,role,archdiocese_id,password_hash) VALUES('Booking office',$1,'archdiocese_admin',$2,$3)", [`office-${suffix}@bk.example`, arch, pw]);
  await pool.query("INSERT INTO users(name,email,role,archdiocese_id,forane_id,password_hash) VALUES('Forane A office',$1,'forane_admin',$2,$3,$4)", [`forane-${suffix}@bk.example`, arch, fa, pw]);
  await pool.query("INSERT INTO users(name,email,role,password_hash) VALUES('Booking super',$1,'platform_admin',$2)", [`super-${suffix}@bk.example`, pw]);
  const admin = await login(`admin-bka-${suffix}@bk.example`, password);
  const secretary = await login(`secretary-bka-${suffix}@bk.example`, password);
  const clerk = await login(`clerk-bka-${suffix}@bk.example`, password);
  const auditor = await login(`auditor-bka-${suffix}@bk.example`, password);
  const archivist = await login(`archivist-bka-${suffix}@bk.example`, password);
  const unit = await login(`unit-bka-${suffix}@bk.example`, password);
  const adminB = await login(`admin-bkb-${suffix}@bk.example`, password);
  const adminX = await login(`admin-bkx-${suffix}@bk.example`, password);
  const office = await login(`office-${suffix}@bk.example`, password);
  const forane = await login(`forane-${suffix}@bk.example`, password);
  const superAdmin = await login(`super-${suffix}@bk.example`, password);
  const d = today();
  const fy = financialYear(d);

  // Setup: default booking types appear on first use; sub-parishes are kept by parish authorities.
  const setup = await call(clerk, "/bookings/setup");
  assert.equal(setup.status, 200);
  assert.equal(setup.body.types.length, defaultBookingTypes.length);
  assert.equal(setup.body.can.manage, true);
  assert.equal(setup.body.can.cancel, false);
  assert.equal(setup.body.printer.source, "System default");
  const mass = setup.body.types.find((t: any) => t.code === "holy_mass");
  const nercha = setup.body.types.find((t: any) => t.code === "nercha");
  const oppees = setup.body.types.find((t: any) => t.code === "oppees");
  assert.equal((await call(clerk, "/stations", { name: "St. Joseph's Chapel", kind: "chapel" })).status, 403);
  const chapel = await call(admin, "/stations", { name: "St. Joseph's Chapel", kind: "chapel", place: "Hill side" });
  assert.equal(chapel.status, 201);
  assert.equal((await call(admin, "/stations", { name: " st. joseph's chapel " })).status, 409, "duplicate sub-parish names are refused");
  const sub = (await call(admin, "/stations", { name: "Holy Cross Sub-parish", kind: "sub_parish" })).body;
  for (const c of [unit, archivist]) assert.equal((await call(c, "/bookings/setup")).status, 403);
  assert.equal((await call(auditor, "/bookings/setup")).status, 200);

  // Detail entry validation.
  const devotee = (await scoped(a, (db) => db.query("SELECT id FROM persons WHERE name='Devotee Member'"))).rows[0].id;
  assert.equal((await call(clerk, "/bookings", { type_id: mass.id, devotee_name: "Mary", service_date: d, details: {} })).status, 400, "intention is required");
  assert.equal((await call(clerk, "/bookings", { type_id: mass.id, devotee_name: "Mary", details: { intention: "Thanksgiving" } })).status, 400, "Mass needs a date");
  assert.equal((await call(clerk, "/bookings", { type_id: mass.id, devotee_name: "", service_date: d, details: { intention: "x" } })).status, 400);
  assert.equal((await call(clerk, "/bookings", { type_id: mass.id, devotee_name: "Mary", service_date: d, amount: -5, details: { intention: "x" } })).status, 400);
  assert.equal((await call(adminB, "/bookings", { type_id: mass.id, devotee_name: "Mary", service_date: d, details: { intention: "x" } })).status, 400, "another parish's type is refused");

  // 1. A Holy Mass intention booked now, paid later.
  const m1 = await call(clerk, "/bookings", {
    type_id: mass.id,
    person_id: devotee,
    devotee_name: "Devotee Member",
    phone: "+91 90000 22222",
    service_date: d,
    service_time: "06:30",
    amount: 500,
    details: { intention: "Thanksgiving for the family", occasion: "Birthday", not_a_field: "dropped" },
  });
  assert.equal(m1.status, 201, JSON.stringify(m1.body));
  assert.equal(m1.body.booking_no, `BK/${fy}/00001`);
  assert.equal(m1.body.status, "booked");
  assert.equal(m1.body.receipt_no, null);
  assert.equal(m1.body.details.not_a_field, undefined);
  assert.equal(m1.body.membership_no, `BK-BKA-${suffix}`);
  const same = await call(clerk, `/bookings/check?type_id=${mass.id}&service_date=${d}&service_time=06:30`);
  assert.equal(same.body.count, 1, "another intention for the same Mass is reported");
  assert.equal((await call(clerk, `/bookings/check?type_id=${mass.id}&service_date=${d}&service_time=06:30&exclude=${m1.body.id}`)).body.count, 0);

  // Booking slip before payment; receipts need manual payment details.
  const slip = await raw(clerk, `/bookings/${m1.body.id}/pdf`);
  assert.equal(slip.status, 200);
  assert.match(slip.headers.get("content-type") || "", /application\/pdf/);
  assert.equal(Buffer.from(await slip.arrayBuffer()).subarray(0, 4).toString(), "%PDF");
  assert.equal((await call(clerk, `/bookings/${m1.body.id}/pay`, { payment_mode: "upi" })).status, 400, "UPI needs a reference");
  assert.equal((await call(clerk, `/bookings/${m1.body.id}/pay`, { payment_mode: "cash", paid_on: "2999-01-01" })).status, 400, "no future payment dates");
  assert.equal((await call(auditor, `/bookings/${m1.body.id}/pay`, { payment_mode: "cash" })).status, 403);
  const paid = await call(clerk, `/bookings/${m1.body.id}/pay`, { payment_mode: "upi", payment_ref: "UPI 4455" });
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal(paid.body.status, "paid");
  assert.equal(paid.body.receipt_no, `RC/${fy}/00001`);
  assert.equal(paid.body.paid_on.slice(0, 10), d);
  assert.equal(paid.body.received_by_name, "Synthetic clerk");
  assert.equal((await call(clerk, `/bookings/${m1.body.id}/pay`, { payment_mode: "cash" })).status, 409, "no double receipts");
  const lockAmount = await call(clerk, `/bookings/${m1.body.id}`, { ...m1.body, person_id: devotee, amount: 900 }, "PATCH");
  assert.equal(lockAmount.status, 409, "a receipted amount cannot change");
  const fixName = await call(clerk, `/bookings/${m1.body.id}`, { ...m1.body, person_id: devotee, devotee_name: "Devotee M. Member", amount: 500 }, "PATCH");
  assert.equal(fixName.status, 200, JSON.stringify(fixName.body));
  assert.equal(fixName.body.devotee_name, "Devotee M. Member");
  await assert.rejects(scoped(a, (db) => db.query("UPDATE bookings SET amount=1 WHERE id=$1", [m1.body.id])), /receipted payment cannot be changed/);
  await assert.rejects(scoped(a, (db) => db.query("DELETE FROM bookings WHERE id=$1", [m1.body.id])), /cannot be deleted/);

  // Printing: the first print is the original, later prints are duplicates.
  const p1 = await raw(clerk, `/bookings/${m1.body.id}/pdf?print=1`);
  assert.equal(p1.status, 200);
  await p1.arrayBuffer();
  await (await raw(clerk, `/bookings/${m1.body.id}/pdf?print=1`)).arrayBuffer();
  await (await raw(auditor, `/bookings/${m1.body.id}/pdf?print=1`)).arrayBuffer(); // view-only users preview, never count
  const after2 = await call(clerk, `/bookings/${m1.body.id}`);
  assert.equal(after2.body.print_count, 2);
  assert.ok(after2.body.history.some((h: any) => h.action === "booking.paid"));
  assert.ok(after2.body.history.some((h: any) => h.action === "booking.print"));

  // 2. Nercha paid at the counter immediately (sub-parish), 3. Oppees left unpaid, 4. a booking cancelled after receipt.
  const n1 = await call(secretary, "/bookings", {
    type_id: nercha.id,
    station_id: chapel.body.id,
    devotee_name: "Walk-in devotee",
    amount: 0,
    details: { vow_description: "Candles and oil" },
    pay_now: { payment_mode: "cash", amount: 250.5 },
  });
  assert.equal(n1.status, 201, JSON.stringify(n1.body));
  assert.equal(n1.body.receipt_no, `RC/${fy}/00002`);
  assert.equal(Number(n1.body.amount), 250.5);
  assert.equal(n1.body.station_name, "St. Joseph's Chapel");
  assert.equal((await call(secretary, "/bookings", { type_id: nercha.id, devotee_name: "Zero", details: { vow_description: "x" }, pay_now: { payment_mode: "cash" } })).status, 400, "no receipt for nothing");
  const o1 = await call(clerk, "/bookings", { type_id: oppees.id, station_id: sub.id, devotee_name: "Family of late Ouseph", service_date: d, amount: 300, details: { departed_name: "Late Ouseph" } });
  assert.equal(o1.status, 201);
  const c1 = await call(clerk, "/bookings", { type_id: nercha.id, devotee_name: "Mistaken entry", details: { vow_description: "Gold" }, pay_now: { payment_mode: "cheque", payment_ref: "000123", amount: 1000 } });
  assert.equal(c1.body.receipt_no, `RC/${fy}/00003`);
  assert.equal((await call(clerk, `/bookings/${c1.body.id}/cancel`, { reason: "Entered twice" })).status, 403, "clerks cannot cancel");
  assert.equal((await call(secretary, `/bookings/${c1.body.id}/cancel`, { reason: "x" })).status, 400);
  const cancelled = await call(secretary, `/bookings/${c1.body.id}/cancel`, { reason: "Entered twice" });
  assert.equal(cancelled.body.status, "cancelled");
  assert.equal(cancelled.body.receipt_no, `RC/${fy}/00003`, "the receipt number stays, marked cancelled");
  assert.equal((await call(secretary, `/bookings/${c1.body.id}/cancel`, { reason: "Again" })).status, 409);
  assert.equal((await call(clerk, `/bookings/${c1.body.id}`, { ...c1.body, amount: 1000 }, "PATCH")).status, 409);
  const cpdf = await raw(clerk, `/bookings/${c1.body.id}/pdf`);
  assert.equal(cpdf.status, 200);
  await cpdf.arrayBuffer();
  assert.equal((await call(clerk, `/bookings/${m1.body.id}/complete`, { completed_on: d })).body.completed_on.slice(0, 10), d);

  // Lists, filters and the parish dashboard.
  const all = await call(auditor, "/bookings?status=all");
  assert.equal(all.body.total, 4);
  assert.equal(all.body.totals.collected, 750.5);
  assert.equal(all.body.totals.due, 300);
  assert.equal(all.body.totals.cancelled, 1);
  assert.equal((await call(auditor, "/bookings?status=booked")).body.total, 1);
  assert.equal((await call(auditor, `/bookings?station=${chapel.body.id}`)).body.total, 1);
  assert.equal((await call(auditor, "/bookings?station=main")).body.total, 2);
  assert.equal((await call(auditor, "/bookings?q=ouseph")).body.total, 1, "search covers the details");
  assert.equal((await call(auditor, `/bookings?q=RC/${fy}/00002`)).body.total, 1);
  assert.equal((await call(auditor, `/bookings?basis=paid&from=${d}&to=${d}`)).body.total, 3);
  const sum = await call(auditor, "/bookings/summary");
  assert.equal(sum.status, 200, JSON.stringify(sum.body));
  assert.equal(sum.body.totals.today, 750.5);
  assert.equal(sum.body.totals.today_receipts, 2);
  assert.equal(sum.body.totals.due_count, 1);
  assert.equal(sum.body.trend.length, 6);
  assert.ok(sum.body.by_station.some((s: any) => s.name === "St. Joseph's Chapel" && s.collected === 250.5));
  assert.ok(sum.body.by_station.some((s: any) => s.name === "Parish church"));
  const chapelSum = await call(auditor, `/bookings/summary?station=${chapel.body.id}`);
  assert.equal(chapelSum.body.totals.today, 250.5, "each sub-parish has its own dashboard");
  assert.equal(chapelSum.body.recent.length, 1);
  assert.equal((await call(auditor, "/bookings/summary?station=main")).body.totals.today, 500);

  // Isolation between parishes and roles.
  assert.equal((await call(adminB, `/bookings/${m1.body.id}`)).status, 404);
  assert.equal((await call(adminB, "/bookings")).body.total, 0);
  assert.equal((await call(unit, "/bookings")).status, 403);
  assert.equal((await raw(adminB, `/bookings/${m1.body.id}/pdf`)).status, 404);

  // Module switch: the archdiocese can turn bookings off for a parish.
  await pool.query(`UPDATE tenants SET settings=jsonb_set(settings,'{modules}',coalesce(settings->'modules','{}')||'{"bookings":false}') WHERE id=$1`, [b]);
  assert.equal((await call(adminB, "/bookings/setup")).status, 403);
  await pool.query(`UPDATE tenants SET settings=settings #- '{modules,bookings}' WHERE id=$1`, [b]);
  const bt = (await call(adminB, "/bookings/setup")).body.types.find((t: any) => t.code === "offering");
  assert.equal((await call(adminB, "/bookings", { type_id: bt.id, devotee_name: "B devotee", details: {}, pay_now: { payment_mode: "cash", amount: 100 } })).body.receipt_no, `RC/${fy}/00001`, "each parish has its own series");
  const xt = (await call(adminX, "/bookings/setup")).body.types.find((t: any) => t.code === "offering");
  await call(adminX, "/bookings", { type_id: xt.id, devotee_name: "X devotee", details: {}, pay_now: { payment_mode: "cash", amount: 999 } });

  // Archdiocese and forane offices: collections of every parish they oversee, nothing else.
  const central = await call(office, "/central/bookings");
  assert.equal(central.status, 200, JSON.stringify(central.body));
  assert.equal(central.body.totals.collected, 850.5);
  assert.deepEqual(new Set(central.body.by_parish.map((p: any) => p.id)), new Set([a, b]));
  assert.ok(central.body.by_station.some((s: any) => s.parish_id === a && s.name === "St. Joseph's Chapel"));
  assert.ok(central.body.by_category.some((c: any) => c.category === "vow"));
  assert.equal((await call(office, `/central/bookings?forane_id=${fb}`)).body.totals.collected, 100);
  assert.equal((await call(office, `/central/bookings?parish_id=${x}`)).body.totals.count, 0, "another archdiocese stays invisible");
  const fview = await call(forane, "/central/bookings");
  assert.deepEqual(fview.body.by_parish.map((p: any) => p.id), [a], "a forane sees its own parishes only");
  assert.equal((await call(forane, `/central/bookings?forane_id=${fb}`)).body.totals.count, 4, "a forane cannot widen its scope");
  assert.equal((await call(admin, "/central/bookings")).status, 403);
  assert.equal((await call(superAdmin, "/central/bookings")).body.totals.collected >= 1849.5, true);
  // Opening a parish from the archdiocese shows that parish's own bookings.
  assert.equal((await call(office, "/bookings", undefined, "GET", a)).body.total, 4);

  // Receipt printers: only the super administrator chooses them; the most specific assignment applies.
  assert.equal((await call(office, "/printers")).status, 403);
  assert.equal((await call(admin, "/printers", { name: "Mine", paper: "a4" })).status, 403);
  const thermal = await call(superAdmin, "/printers", { name: "Counter thermal " + suffix, device: "TVS RP 3220", paper: "thermal_80", copies: 2 });
  assert.equal(thermal.status, 201, JSON.stringify(thermal.body));
  const a4 = (await call(superAdmin, "/printers", { name: "Office A4 counterfoil " + suffix, paper: "a4_duplicate" })).body;
  const small = (await call(superAdmin, "/printers", { name: "Chapel 58mm " + suffix, paper: "thermal_58" })).body;
  assert.equal((await call(superAdmin, "/printers/assignments", { scope: "archdiocese", target_id: arch, profile_id: a4.id }, "PUT")).status, 200);
  assert.equal((await call(admin, "/bookings/setup")).body.printer.name, a4.name);
  await call(superAdmin, "/printers/assignments", { scope: "forane", target_id: fa, profile_id: small.id }, "PUT");
  assert.equal((await call(admin, "/bookings/setup")).body.printer.source, "Forane printer");
  await call(superAdmin, "/printers/assignments", { scope: "parish", target_id: a, profile_id: thermal.body.id }, "PUT");
  await call(superAdmin, "/printers/assignments", { scope: "station", target_id: chapel.body.id, profile_id: small.id }, "PUT");
  const s2 = (await call(admin, "/bookings/setup")).body;
  assert.equal(s2.printer.name, thermal.body.name);
  assert.equal(s2.station_printers[chapel.body.id].name, small.name, "the chapel's own printer wins");
  assert.equal(s2.station_printers[sub.id].name, thermal.body.name, "other sub-parishes use the parish printer");
  assert.equal((await call(adminB, "/bookings/setup")).body.printer.name, a4.name, "forane B falls back to the archdiocese printer");
  const listed = await call(superAdmin, `/printers/parishes?q=BKA-${suffix}`);
  assert.equal(listed.body.items[0].printer.source, "Parish printer");
  assert.equal(listed.body.items[0].stations.length, 2);
  for (const id of [thermal.body.id, a4.id, small.id]) {
    for (const kind of ["paid", "slip"]) {
      const pdf = await raw(superAdmin, `/printers/${id}/sample?kind=${kind}`);
      assert.equal(pdf.status, 200);
      assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), "%PDF");
    }
  }
  // Receipts in every printer format, including the chapel's 58 mm roll.
  const chapelPdf = await raw(clerk, `/bookings/${n1.body.id}/pdf`);
  assert.equal(chapelPdf.status, 200);
  assert.ok((await chapelPdf.arrayBuffer()).byteLength > 1000);
  await call(superAdmin, "/printers/assignments", { scope: "station", target_id: chapel.body.id, profile_id: null }, "PUT");
  assert.equal((await call(admin, "/bookings/setup")).body.station_printers[chapel.body.id].name, thermal.body.name, "removing the chapel's printer falls back to the parish");
  const defaults = (await call(superAdmin, "/printers")).body.profiles.filter((p: any) => p.is_default);
  assert.equal(defaults.length, 1);
  assert.equal((await call(superAdmin, `/printers/${defaults[0].id}`, undefined, "DELETE")).status, 409, "the system default stays");
  assert.equal((await call(superAdmin, `/printers/${small.id}`, undefined, "DELETE")).status, 200);
  assert.equal((await call(superAdmin, `/printers/${a4.id}`, undefined, "DELETE")).status, 200);
  assert.equal((await call(superAdmin, `/printers/${thermal.body.id}`, undefined, "DELETE")).status, 200);
  assert.equal((await call(adminB, "/bookings/setup")).body.printer.source, "System default");

  // Booking types: parish authorities adjust them; inactive types are no longer offered.
  assert.equal((await call(clerk, "/bookings/types", { name: "Feast Prasudhenthi", category: "offering", receipt_title: "Prasudhenthi" })).status, 403);
  const feast = await call(admin, "/bookings/types", { name: "Feast Prasudhenthi", category: "offering", receipt_title: "Prasudhenthi", default_amount: 1000, needs_schedule: false, fields: ["beneficiary", "occasion"], required: ["occasion", "intention"] });
  assert.equal(feast.status, 201, JSON.stringify(feast.body));
  assert.deepEqual(feast.body.required, ["occasion"], "required fields must be fields of the type");
  assert.equal(feast.body.code, "feast_prasudhenthi");
  await call(admin, `/bookings/types/${feast.body.id}`, { ...feast.body, default_amount: 1000, active: false }, "PATCH");
  assert.equal((await call(clerk, "/bookings", { type_id: feast.body.id, devotee_name: "Late", details: { occasion: "Feast" } })).status, 400);
  // Reports: day book, register, schedule, by type; central collections; Excel and PDF downloads.
  const catalog = (await call(auditor, "/reports/catalog")).body.items.map((r: any) => r.key);
  for (const key of ["collections-day-book", "booking-register", "mass-intentions-schedule", "collections-by-type"]) assert.ok(catalog.includes(key), key);
  const dayBook = await call(auditor, "/reports/run/collections-day-book");
  assert.equal(dayBook.status, 200, JSON.stringify(dayBook.body));
  assert.equal(dayBook.body.rows.length, 3, "two live receipts and one cancelled");
  assert.ok(dayBook.body.summary.some((x: any) => x.label === "Total collected" && x.value === "Rs. 750.50"));
  assert.equal((await call(auditor, `/reports/run/collections-day-book?station=${chapel.body.id}`)).body.rows.length, 1);
  assert.equal((await call(auditor, "/reports/run/booking-register")).body.rows.length, 4);
  const sched = await call(auditor, "/reports/run/mass-intentions-schedule");
  assert.equal(sched.body.rows.length, 1, "the offered Mass drops off; the Oppees remains");
  assert.match(sched.body.rows[0].details, /Late Ouseph/);
  const byType = await call(auditor, "/reports/run/collections-by-type");
  assert.equal(byType.status, 200);
  assert.ok(byType.body.rows.some((r: any) => r.name === "Nercha (vow)" && r.collected === 250.5));
  for (const format of ["xlsx", "pdf"]) {
    const r = await raw(auditor, `/reports/export/collections-day-book?format=${format}`);
    assert.equal(r.status, 200, format);
    assert.ok((await r.arrayBuffer()).byteLength > 500);
  }
  assert.equal((await call(unit, "/reports/run/collections-day-book")).status, 403);
  const across = await call(office, "/reports/run/collections-across-parishes");
  assert.equal(across.status, 200, JSON.stringify(across.body));
  assert.deepEqual(new Set(across.body.rows.map((r: any) => r.parish)), new Set([`BKA Parish ${suffix}`, `BKB Parish ${suffix}`]));
  const fAcross = await call(forane, "/reports/run/collections-across-parishes");
  assert.deepEqual(new Set(fAcross.body.rows.map((r: any) => r.parish)), new Set([`BKA Parish ${suffix}`]));
});

