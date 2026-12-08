import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "../server/db.js";
import { officeScoped } from "../server/hierarchy.js";
import { loadDirectories, seedDirectory, removeDummy, DUMMY_PREFIX } from "../server/seed-directory.js";

after(async () => {
  await pool.end();
});

test("the bundled directory files are complete and consistent", () => {
  const dirs = loadDirectories();
  const codes = dirs.map((d) => d.archdiocese.code).sort();
  assert.deepEqual(codes, ["EAM", "IJK", "TCR"]);
  const all = new Set<string>();
  for (const d of dirs) {
    const foranes = new Set(d.foranes.map((f) => f.code));
    for (const p of d.parishes) {
      assert.ok(!all.has(p.code), `duplicate parish code ${p.code}`);
      all.add(p.code);
      assert.match(p.code, /^[A-Z0-9-]{2,20}$/);
      if (p.forane) assert.ok(foranes.has(p.forane), `${p.code} forane ${p.forane}`);
      for (const m of p.masses) {
        assert.match(m.time, /^([01]\d|2[0-3]):[0-5]\d$/, `${p.code} ${m.time}`);
        assert.ok(m.weekdays.length && m.weekdays.every((w) => w >= 0 && w <= 6));
      }
      // Anything not published by the source must be declared, so the UI can show the dummy hint.
      if (!p.masses.length) assert.ok(p.dummy.includes("masses"), p.code);
    }
  }
  const tcr = dirs.find((d) => d.archdiocese.code === "TCR")!;
  assert.equal(tcr.foranes.length, 16);
  assert.equal(tcr.parishes.length, 221);
  assert.ok(tcr.parishes.filter((p) => p.masses.length).length >= 215);
  assert.equal(dirs.find((d) => d.archdiocese.code === "IJK")!.foranes.length, 10);
  assert.equal(dirs.find((d) => d.archdiocese.code === "EAM")!.foranes.length, 16);
});

test("loading a directory creates the hierarchy, clergy and calendar once, and keeps parish edits", async () => {
  const s = randomUUID().slice(0, 6).toUpperCase();
  const dir = {
    fetched: "2026-12-08",
    archdiocese: { code: `DT${s}`, name: `Directory test eparchy ${s}`, short_name: "Test", kind: "eparchy", rite: "syro_malabar", source: "test" },
    foranes: [{ code: `DT${s}-F1`, name: "Alpha Forane", church: "St. Thomas Forane Church", vicar: "Joseph Alpha" }],
    parishes: [
      {
        code: `DT${s}-1`, name: "Alpha, St. Thomas Forane Church", place: "Alpha", forane: `DT${s}-F1`, vicar: "Joseph Alpha",
        assistants: ["John Beta"], phone: "0487 000000", email: "", website: "", address: "Alpha, Kerala 680 001", established: "1900",
        families: 300, units: 10, masses: [{ time: "06:30", weekdays: [1, 2, 3, 4, 5, 6], note: "" }, { time: "07:00", weekdays: [0], note: "" }],
        feast: { date: "07-03", title: "St. Thomas the Apostle (Dukhrana)" }, source: "https://example.org/p/1",
        forane_church: true, filial: false, dummy: [],
      },
      {
        code: `DT${s}-2`, name: "Beta Parish", place: "Beta", forane: null, vicar: "", assistants: [], phone: "", email: "", website: "",
        address: "Beta, Kerala", established: "", families: null, units: null, masses: [], feast: null, source: "https://example.org/list",
        forane_church: false, filial: false, dummy: ["masses", "forane"],
      },
    ],
    important_days: [{ date: "07-28", title: "St. Alphonsa", description: "Feast." }],
  };
  const first = await seedDirectory(dir as any);
  assert.equal(first.parishes, 2);
  assert.equal(first.masses, 2);
  assert.equal(first.dummy, 1);

  // A parish edit survives a reload; nothing is duplicated.
  await pool.query("UPDATE tenants SET phone='0487 999999' WHERE code=$1", [`DT${s}-1`]);
  const second = await seedDirectory(dir as any);
  assert.equal(second.masses, 0);
  assert.equal(second.dummy, 0);

  await officeScoped({ role: "platform_admin" }, async (db) => {
    const a = (await db.query("SELECT * FROM archdioceses WHERE code=$1", [`DT${s}`])).rows[0];
    assert.equal(a.kind, "eparchy");
    const t1 = (await db.query("SELECT * FROM tenants WHERE code=$1", [`DT${s}-1`])).rows[0];
    const t2 = (await db.query("SELECT * FROM tenants WHERE code=$1", [`DT${s}-2`])).rows[0];
    assert.equal(t1.archdiocese_id, a.id);
    assert.equal(t1.phone, "0487 999999");
    assert.equal(t1.settings.directory.families, 300);
    assert.equal(t1.settings.tradition, "Syro-Malabar Catholic");
    assert.match(t2.settings.directory.hint, /Mass|masses/);
    assert.equal(t2.forane_id, null);
    const f = (await db.query("SELECT * FROM foranes WHERE archdiocese_id=$1", [a.id])).rows[0];
    assert.equal(f.head_parish_id, t1.id);
    assert.equal(f.vicar_name, "Rev. Fr. Joseph Alpha");
    const reg = (await db.query("SELECT * FROM clergy_registry WHERE archdiocese_id=$1 ORDER BY name", [a.id])).rows;
    assert.deepEqual(reg.map((r) => r.name), ["John Beta", "Joseph Alpha"]);
    await db.query("SELECT set_config('app.tenant_id',$1,true)", [t1.id]);
    const clergy = (await db.query("SELECT name,role,registry_id,assignment_id FROM parish_clergy WHERE tenant_id=$1 ORDER BY role DESC", [t1.id])).rows;
    assert.deepEqual(clergy.map((c) => [c.name, c.role]), [["Joseph Alpha", "parish_priest"], ["John Beta", "assistant_vicar"]]);
    assert.ok(clergy.every((c) => c.registry_id && c.assignment_id));
    const events = (await db.query("SELECT kind,title,recurrence,weekdays,start_time FROM parish_calendar_events WHERE tenant_id=$1 ORDER BY kind,start_time", [t1.id])).rows;
    assert.deepEqual(events.map((e) => e.kind), ["feast", "important_day", "mass", "mass"]);
    assert.deepEqual(events.find((e) => e.start_time === "06:30:00").weekdays, [1, 2, 3, 4, 5, 6]);
    assert.equal(events[0].recurrence, "yearly");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM register_schemas WHERE tenant_id=$1", [t1.id])).rows[0].n > 0, true);
    await db.query("SELECT set_config('app.tenant_id',$1,true)", [t2.id]);
    const dummy = (await db.query("SELECT title FROM parish_calendar_events WHERE tenant_id=$1 AND kind='mass'", [t2.id])).rows;
    assert.equal(dummy.length, 1);
    assert.ok(dummy[0].title.startsWith(DUMMY_PREFIX));
  });

  // Central statistics come from one scoped query: an archdiocese office sees only its own parishes.
  const aid = (await pool.query("SELECT id FROM archdioceses WHERE code=$1", [`DT${s}`])).rows[0].id;
  const own = await officeScoped({ role: "archdiocese_admin", archdiocese_id: aid } as any, async (db) => (await db.query("SELECT * FROM parish_statistics(NULL,NULL)")).rows);
  assert.equal(own.length, 2);
  assert.ok(own.every((r) => r.members === 0 && r.units === 0));
  const none = await officeScoped({ role: "admin" } as any, async (db) => (await db.query("SELECT * FROM parish_statistics(NULL,NULL)")).rows);
  assert.equal(none.length, 0);
  const all = await officeScoped({ role: "overseer" } as any, async (db) => (await db.query("SELECT count(*)::int AS n FROM parish_statistics(NULL,NULL)")).rows[0].n);
  assert.ok(all >= 2);

  // Placeholders can be cleared in one step once the parishes confirm their timings.
  assert.equal(await removeDummy(`DT${s}`), 1);
  assert.equal(await removeDummy(`DT${s}`), 0);
});
