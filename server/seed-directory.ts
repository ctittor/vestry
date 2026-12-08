/**
 * Real church directory: archdioceses, foranes, parishes, parish priests, Mass timings, parish feasts and the
 * Syro-Malabar liturgical year, loaded from data/directory/*.json (built by tools/build-directory.py from the
 * archdioceses' own public websites; see docs/REAL_DATA_SOURCES.md).
 *
 *   npm run db:seed:directory                     load or refresh every archdiocese in data/directory
 *   npm run db:seed:directory -- TCR              load one archdiocese by code
 *   npm run db:seed:directory -- --remove-dummy   delete every "[Dummy] …" placeholder
 *
 * Idempotent and non-destructive: archdioceses, foranes and parishes are matched by code; values a parish has
 * already edited (address, phone, e-mail, website, clergy, calendar) are never overwritten. Where the sources
 * publish nothing, a placeholder is added only for Mass timings, titled "[Dummy] …".
 *
 * Built for hosted databases far away (Neon): work is sent in a few large batches instead of one round trip
 * per row, so the 718 parishes load in seconds rather than minutes.
 */
import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pool, type DB } from "./db.js";
import { seedSchemas } from "./app.js";
import { officeScoped } from "./hierarchy.js";

type Mass = { time: string; weekdays: number[]; note: string };
type SpecialFeast = { rule: string; from: number; to: number; title: string; description: string; source: string };
export type DirectoryParish = {
  code: string; name: string; place: string; forane: string | null; vicar: string; assistants: string[];
  phone: string; email: string; website: string; address: string; established: string;
  families: number | null; units: number | null; masses: Mass[]; feast: { date: string; title: string } | null;
  source: string; forane_church: boolean; filial: boolean; dummy: string[]; special_feasts?: SpecialFeast[];
};
type Forane = { code: string; name: string; church: string; vicar: string; address?: string; head?: string };
export type Directory = {
  fetched: string;
  archdiocese: Record<string, string>;
  foranes: Forane[];
  parishes: DirectoryParish[];
  important_days: { date: string; title: string; description: string }[];
};

export const DUMMY_PREFIX = "[Dummy]";
export const CALENDAR_YEARS = [2026, 2027];
const BATCH = 25;

export function loadDirectories(dir = join(process.cwd(), "data", "directory")): Directory[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Directory);
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => iso(new Date(Date.parse(date + "T00:00:00Z") + n * 86400000));

/** Gregorian Easter Sunday (anonymous algorithm). */
export function easter(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
/** n-th Sunday of a month (n = -1 for the last). */
export function nthSunday(year: number, month: number, n: number) {
  if (n < 0) {
    const last = new Date(Date.UTC(year, month, 0));
    return iso(new Date(last.getTime() - last.getUTCDay() * 86400000));
  }
  const first = new Date(Date.UTC(year, month - 1, 1));
  return iso(new Date(first.getTime() + (((7 - first.getUTCDay()) % 7) + (n - 1) * 7) * 86400000));
}

type CalendarRow = { kind: string; title: string; description: string; starts_on: string; ends_on?: string | null; time?: string | null; recurrence: string; weekdays?: number[] };

/** The Syro-Malabar liturgical year: fixed feasts (yearly) and the movable days of each year in CALENDAR_YEARS. */
export function liturgicalYear(): CalendarRow[] {
  const y0 = CALENDAR_YEARS[0];
  const rows: CalendarRow[] = [
    { kind: "feast", title: "Denha – Epiphany of the Lord", description: "Feast of the Baptism and manifestation of the Lord; the Denha season begins.", starts_on: `${y0}-01-06`, recurrence: "yearly" },
    { kind: "feast", title: "Assumption of Our Lady", description: "Solemnity of the Assumption (Ascension of Our Lady).", starts_on: `${y0}-08-15`, recurrence: "yearly" },
    { kind: "important_day", title: "Ettunombu – eight-day Lent of Our Lady", description: "Eight days of fasting and prayer before the Nativity of Our Lady (8 September).", starts_on: `${y0}-09-01`, ends_on: `${y0}-09-08`, recurrence: "yearly" },
    { kind: "important_day", title: "All Souls' Day", description: "Commemoration of all the faithful departed; prayers at the cemetery.", starts_on: `${y0}-11-02`, recurrence: "yearly" },
    { kind: "important_day", title: "Twenty-five-day Lent begins", description: "The Christmas fast (Irupathiyanchu Nombu) from 1 to 25 December.", starts_on: `${y0}-12-01`, ends_on: `${y0}-12-24`, recurrence: "yearly" },
    { kind: "feast", title: "Christmas – Nativity of the Lord", description: "Christmas Holy Qurbana at night and in the morning.", starts_on: `${y0}-12-25`, recurrence: "yearly" },
  ];
  for (const y of CALENDAR_YEARS) {
    const e = easter(y);
    rows.push(
      { kind: "important_day", title: `Great Lent begins – Ash Monday ${y}`, description: "Beginning of the fifty-day Great Lent (Valiya Nombu).", starts_on: addDays(e, -48), recurrence: "none" },
      { kind: "feast", title: `Oshana – Palm Sunday ${y}`, description: "Blessing of palms and procession.", starts_on: addDays(e, -7), recurrence: "none" },
      { kind: "important_day", title: `Pesaha Thursday ${y}`, description: "Washing of the feet and the Pesaha Qurbana; Pesaha appam in the families.", starts_on: addDays(e, -3), recurrence: "none" },
      { kind: "important_day", title: `Good Friday ${y}`, description: "Passion of the Lord; Way of the Cross.", starts_on: addDays(e, -2), recurrence: "none" },
      { kind: "feast", title: `Easter – Uyirppu Thirunal ${y}`, description: "Resurrection of the Lord.", starts_on: e, recurrence: "none" },
      { kind: "feast", title: `Pentecost ${y}`, description: "Descent of the Holy Spirit; the Season of the Apostles (Sleeha) begins.", starts_on: addDays(e, 49), recurrence: "none" },
    );
    // Subara (Annunciation) season: the liturgical year begins on the Sunday between 27 November and 3 December.
    const nov27 = new Date(Date.UTC(y, 10, 27));
    const subara = iso(new Date(nov27.getTime() + ((7 - nov27.getUTCDay()) % 7) * 86400000));
    rows.push({ kind: "important_day", title: `Subara (Annunciation) season begins ${y}`, description: "First Sunday of the Syro-Malabar liturgical year.", starts_on: subara, recurrence: "none" });
  }
  return rows;
}

export function parishCalendar(p: DirectoryParish, d: Directory): { base: CalendarRow[]; special: CalendarRow[] } {
  const base: CalendarRow[] = [];
  if (p.masses.length)
    for (const m of p.masses)
      base.push({ kind: "mass", title: "Holy Qurbana", description: [m.note, `Source: ${p.source}`].filter(Boolean).join(" · "), starts_on: `${CALENDAR_YEARS[0]}-01-01`, time: m.time, recurrence: "weekly", weekdays: m.weekdays });
  else
    base.push({
      kind: "mass", title: `${DUMMY_PREFIX} Sunday Holy Qurbana – timing to be confirmed`,
      description: "Placeholder (dummy content): the source does not publish this parish's Mass timings. Replace it with the real timings and delete this entry.",
      starts_on: `${CALENDAR_YEARS[0]}-01-01`, time: "07:00", recurrence: "weekly", weekdays: [0],
    });
  if (p.feast)
    base.push({ kind: "feast", title: `Titular feast – ${p.feast.title}`, description: "Liturgical day of the church's patron. Many parishes keep the festival on a nearby Sunday – confirm the local date.", starts_on: `${CALENDAR_YEARS[0]}-${p.feast.date}`, recurrence: "yearly" });
  for (const day of d.important_days) base.push({ kind: "important_day", title: day.title, description: day.description, starts_on: `${CALENDAR_YEARS[0]}-${day.date}`, recurrence: "yearly" });
  const special: CalendarRow[] = [];
  for (const f of p.special_feasts || []) {
    const description = `${f.description} Source: ${f.source}.`;
    if (/^\d\d-\d\d$/.test(f.rule)) {
      const main = `${CALENDAR_YEARS[0]}-${f.rule}`;
      special.push({ kind: "feast", title: f.title, description, starts_on: addDays(main, f.from), ends_on: f.to || f.from ? addDays(main, f.to) : null, recurrence: "yearly" });
    } else {
      const [, month, n] = f.rule.split(":").map(Number);
      for (const y of CALENDAR_YEARS) {
        const main = nthSunday(y, month, n);
        special.push({ kind: "feast", title: `${f.title} ${y}`, description: `${description} Main day: ${main}.`, starts_on: addDays(main, f.from), ends_on: addDays(main, f.to), recurrence: "none" });
      }
    }
  }
  return { base, special };
}

/** Stable register number for a priest named in the directory. */
const registryNo = (code: string, name: string) => `${code}-PR-${createHash("sha1").update(name.toLowerCase()).digest("hex").slice(0, 6).toUpperCase()}`;
const cleanName = (name: string) => name.replace(/^Dr\.\s*/, "").replace(/\s+/g, " ").trim();
/** "Jose Payyappilly (CMI)" → CMI; "(Jr.)" or an alias such as "(Joseph)" is not a congregation. */
export const congregationOf = (name: string) => {
  const m = /\(([^)]*)\)$/.exec(name)?.[1] || "";
  return /^[A-Z]{2,}( [A-Z][a-z]+)?$/.test(m) ? m : "";
};
/** Congregation or, for priests on loan from another diocese (listed as "(HOSUR)"), that diocese. */
const congregationLabel = (name: string) => {
  const c = congregationOf(name);
  return c === "HOSUR" ? "Diocese of Hosur" : c;
};
/** Name as shown: without "Dr." and without a congregation suffix (kept in its own field). */
const displayName = (name: string) => cleanName(congregationOf(name) ? name.replace(/\s*\([^)]*\)$/, "") : name);

async function upsertArchdiocese(db: DB, d: Directory) {
  const a = d.archdiocese;
  const cols = ["name", "short_name", "kind", "rite", "province", "see_city", "cathedral", "head_title", "head_name", "auxiliaries", "established", "address", "phone", "email", "website", "notes", "source"];
  const values = cols.map((c) => a[c] || "");
  const existing = (await db.query("SELECT id FROM archdioceses WHERE code=$1", [a.code])).rows[0];
  if (existing) {
    await db.query(`UPDATE archdioceses SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1`, [existing.id, ...values]);
    return existing.id as string;
  }
  return (
    await db.query(`INSERT INTO archdioceses(code,${cols.join(",")},status) VALUES($1,${cols.map((_, i) => `$${i + 2}`).join(",")},'active') RETURNING id`, [a.code, ...values])
  ).rows[0].id as string;
}

/** Register-form rows seedSchemas would insert, captured once and replayed for every parish. */
async function schemaTemplate() {
  const rows: unknown[][] = [];
  const recorder = { query: async (_sql: string, params: unknown[]) => (rows.push(params), { rows: [], rowCount: 0 }) };
  await seedSchemas(recorder as unknown as DB, "00000000-0000-0000-0000-000000000000");
  return rows.map(([, kind, label, fields]) => ({ kind: String(kind), label: String(label), fields: String(fields) }));
}

/** Load one directory. Returns counts for the console report. */
export async function seedDirectory(d: Directory) {
  const counts = { foranes: 0, parishes: 0, clergy: 0, masses: 0, feasts: 0, dummy: 0 };
  const schemas = await schemaTemplate();
  return officeScoped({ role: "platform_admin" }, async (db) => {
    const L = (v: unknown) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : db.escapeLiteral(String(v)));
    const aid = await upsertArchdiocese(db, d);

    const foraneRows = (
      await db.query(
        `INSERT INTO foranes(archdiocese_id,name,code,vicar_name,address)
         SELECT $1,x.name,x.code,x.vicar_name,x.address FROM jsonb_to_recordset($2::jsonb) AS x(name text,code text,vicar_name text,address text)
         ON CONFLICT(archdiocese_id,code) DO UPDATE SET name=excluded.name,
           vicar_name=coalesce(nullif(foranes.vicar_name,''),excluded.vicar_name),
           address=coalesce(nullif(foranes.address,''),excluded.address)
         RETURNING id,code`,
        [aid, JSON.stringify(d.foranes.map((f) => ({ name: f.name, code: f.code, vicar_name: f.vicar ? `Rev. Fr. ${f.vicar}` : "", address: [f.church, f.address].filter(Boolean).join(", ") })))],
      )
    ).rows;
    const foraneIds = new Map<string, string>(foraneRows.map((r) => [r.code, r.id]));
    counts.foranes = foraneRows.length;

    // Archdiocese register of priests: one record per priest named in the directory.
    const names = [...new Set([...d.parishes.flatMap((p) => [p.vicar, ...p.assistants]), ...d.foranes.map((f) => f.vicar)].filter(Boolean))];
    const source = `Source: ${d.archdiocese.source}. Birth, ordination and contact details are not published by the source.`;
    await db.query(
      `INSERT INTO clergy_registry(archdiocese_id,registry_no,kind,title,name,incardination,congregation,languages,status,notes)
       SELECT $1,x.no,'priest',x.title,x.name,CASE WHEN x.congregation='' THEN 'diocesan' WHEN x.congregation LIKE 'Diocese of %' THEN 'other_diocese' ELSE 'religious' END,x.congregation,'Malayalam, English','active',$3
       FROM jsonb_to_recordset($2::jsonb) AS x(no text,title text,name text,congregation text)
       WHERE NOT EXISTS(SELECT 1 FROM clergy_registry c WHERE c.archdiocese_id=$1 AND c.name=x.name AND c.notes LIKE 'Source:%')
       ON CONFLICT(archdiocese_id,registry_no) DO NOTHING`,
      [
        aid,
        JSON.stringify(
          names.map((n) => ({ no: registryNo(d.archdiocese.code, n), title: /^Dr\./.test(n) ? "Rev. Dr." : "Rev. Fr.", name: displayName(n), congregation: congregationLabel(n) })),
        ),
        source,
      ],
    );
    const registry = new Map<string, { id: string; title: string; name: string }>();
    for (const r of (await db.query("SELECT id,title,name,registry_no FROM clergy_registry WHERE archdiocese_id=$1", [aid])).rows) registry.set(r.registry_no, r);
    counts.clergy = names.length;

    // Parishes (one statement).
    const parishRows = (
      await db.query(
        `INSERT INTO tenants(name,code,status,archdiocese_id,forane_id,state,place,address,phone,email,website,settings)
         SELECT x.name,x.code,'active',$1,x.forane_id,'Kerala',x.place,x.address,x.phone,x.email,x.website,
           '{"timezone":"Asia/Kolkata","locale":"en-IN","tradition":"Syro-Malabar Catholic","maker_checker":true,"ai_enabled":false,"storage_quota_mb":5120,"user_quota":20}'::jsonb || jsonb_build_object('directory',x.directory)
         FROM jsonb_to_recordset($2::jsonb) AS x(name text,code text,forane_id uuid,place text,address text,phone text,email text,website text,directory jsonb)
         ON CONFLICT(code) DO UPDATE SET
           forane_id=coalesce(tenants.forane_id,excluded.forane_id),
           place=coalesce(nullif(tenants.place,''),excluded.place),
           address=coalesce(nullif(tenants.address,''),excluded.address),
           phone=coalesce(nullif(tenants.phone,''),excluded.phone),
           email=coalesce(nullif(tenants.email,''),excluded.email),
           website=coalesce(nullif(tenants.website,''),excluded.website),
           settings=tenants.settings || jsonb_build_object('directory',(excluded.settings->'directory') || jsonb_strip_nulls(jsonb_build_object('sample',tenants.settings->'directory'->'sample')))
         WHERE tenants.archdiocese_id=excluded.archdiocese_id
         RETURNING id,code`,
        [
          aid,
          JSON.stringify(
            d.parishes.map((p) => ({
              name: p.name, code: p.code, forane_id: p.forane ? foraneIds.get(p.forane) || null : null, place: p.place, address: p.address,
              phone: p.phone, email: p.email, website: p.website,
              directory: {
                source: p.source, fetched: d.fetched, established: p.established, families: p.families, units: p.units,
                forane_church: p.forane_church, filial: p.filial, dummy: p.dummy,
                hint: p.dummy.length ? `Not published by the source: ${p.dummy.join(", ")}. Placeholder values are marked ${DUMMY_PREFIX}.` : "",
              },
            })),
          ),
        ],
      )
    ).rows;
    const tenantIds = new Map<string, string>(parishRows.map((r) => [r.code, r.id]));
    const missing = d.parishes.filter((p) => !tenantIds.has(p.code));
    if (missing.length) throw new Error(`Parish code ${missing[0].code} already belongs to another archdiocese.`);
    counts.parishes = parishRows.length;
    await db.query(
      `UPDATE foranes f SET head_parish_id=coalesce(f.head_parish_id,x.tenant_id)
       FROM jsonb_to_recordset($1::jsonb) AS x(forane_id uuid,tenant_id uuid)
       WHERE f.id=x.forane_id AND EXISTS(SELECT 1 FROM tenants t WHERE t.id=x.tenant_id AND t.forane_id=x.forane_id)`,
      [JSON.stringify(d.parishes.filter((p) => p.forane_church && p.forane).map((p) => ({ forane_id: foraneIds.get(p.forane!), tenant_id: tenantIds.get(p.code) })))],
    );

    // Per-parish work (tenant-isolated tables), sent as multi-statement batches.
    for (let start = 0; start < d.parishes.length; start += BATCH) {
      const sql: string[] = [];
      for (const p of d.parishes.slice(start, start + BATCH)) {
        const t = tenantIds.get(p.code)!;
        sql.push(`SELECT set_config('app.tenant_id',${L(t)},true);`);
        sql.push(
          `INSERT INTO register_schemas(tenant_id,kind,label,fields) SELECT ${L(t)},v.kind,v.label,v.fields::jsonb FROM (VALUES ${schemas
            .map((s) => `(${L(s.kind)},${L(s.label)},${L(s.fields)})`)
            .join(",")}) AS v(kind,label,fields) WHERE NOT EXISTS(SELECT 1 FROM register_schemas WHERE tenant_id=${L(t)}) ON CONFLICT DO NOTHING;`,
        );
        const serving: [string, string][] = [...(p.vicar ? [[p.vicar, "parish_priest"] as [string, string]] : []), ...p.assistants.map((a) => [a, "assistant_vicar"] as [string, string])];
        for (const [raw, role] of serving) {
          const reg = registry.get(registryNo(d.archdiocese.code, raw));
          if (!reg) continue;
          const a = randomUUID(), pc = randomUUID();
          sql.push(
            `INSERT INTO clergy_assignments(id,archdiocese_id,clergy_id,tenant_id,role,start_date,status,remarks,parish_clergy_id)
             SELECT ${L(a)},${L(aid)},${L(reg.id)},${L(t)},${L(role)},${L(d.fetched)},'current','From the archdiocese directory; appointment date not published.',${L(pc)}
             WHERE NOT EXISTS(SELECT 1 FROM parish_clergy WHERE tenant_id=${L(t)} AND name=${L(reg.name)})
               AND NOT EXISTS(SELECT 1 FROM clergy_assignments WHERE tenant_id=${L(t)} AND clergy_id=${L(reg.id)} AND status='current')
               AND (${L(role)}<>'parish_priest' OR (NOT EXISTS(SELECT 1 FROM clergy_assignments WHERE tenant_id=${L(t)} AND role IN ('parish_priest','priest_in_charge') AND status='current')
                 AND NOT EXISTS(SELECT 1 FROM parish_clergy WHERE tenant_id=${L(t)} AND role='parish_priest' AND status='current')));`,
            `INSERT INTO parish_clergy(id,tenant_id,name,title,role,congregation,languages,status,notes,registry_id,assignment_id)
             SELECT ${L(pc)},${L(t)},${L(reg.name)},${L(reg.title)},${L(role)},${L(congregationLabel(raw))},'Malayalam, English','current',${L(`Source: ${p.source}`)},${L(reg.id)},${L(a)}
             WHERE EXISTS(SELECT 1 FROM clergy_assignments WHERE id=${L(a)});`,
          );
        }
        const { base, special } = parishCalendar(p, d);
        const values = (rows: CalendarRow[]) =>
          rows
            .map(
              (r) =>
                `(${L(t)}::uuid,${L(r.kind)},${L(r.title)},${L(r.description)},${L(r.starts_on)}::date,${L(r.ends_on ?? null)}::date,${L(r.time ?? null)}::time,${L(r.recurrence)},${L(`{${(r.weekdays || []).join(",")}}`)}::smallint[],'Malayalam')`,
            )
            .join(",");
        const cols = "tenant_id,kind,title,description,starts_on,ends_on,start_time,recurrence,weekdays,language";
        // Base calendar once per parish; the liturgical year once (sentinel: Easter of the first year).
        sql.push(
          `INSERT INTO parish_calendar_events(${cols}) SELECT * FROM (VALUES ${values(base)}) AS v(${cols})
           WHERE NOT EXISTS(SELECT 1 FROM parish_calendar_events WHERE tenant_id=${L(t)});`,
          `INSERT INTO parish_calendar_events(${cols}) SELECT * FROM (VALUES ${values(liturgicalYear())}) AS v(${cols})
           WHERE NOT EXISTS(SELECT 1 FROM parish_calendar_events WHERE tenant_id=${L(t)} AND title=${L(`Easter – Uyirppu Thirunal ${CALENDAR_YEARS[0]}`)});`,
        );
        if (special.length)
          sql.push(
            `INSERT INTO parish_calendar_events(${cols}) SELECT * FROM (VALUES ${values(special)}) AS v(${cols})
             WHERE NOT EXISTS(SELECT 1 FROM parish_calendar_events WHERE tenant_id=${L(t)} AND title=${L(special[0].title)});`,
          );
        counts.masses += p.masses.length;
        counts.dummy += p.masses.length ? 0 : 1;
        counts.feasts += (p.feast ? 1 : 0) + special.length;
      }
      sql.push("SELECT set_config('app.tenant_id','',true);");
      await db.query(sql.join("\n"));
    }
    return counts;
  });
}

/** Remove every placeholder ("[Dummy] …") calendar entry added by this loader. */
export async function removeDummy(archdioceseCode?: string) {
  return officeScoped({ role: "platform_admin" }, async (db) => {
    // Calendar rows are tenant-isolated, so visit each parish of the archdiocese in its own scope.
    const ids = (
      await db.query(
        "SELECT t.id AS tenant_id FROM tenants t JOIN archdioceses a ON a.id=t.archdiocese_id WHERE ($1::text IS NULL OR a.code=$1) AND t.settings ? 'directory'",
        [archdioceseCode || null],
      )
    ).rows;
    let n = 0;
    for (const { tenant_id } of ids) {
      await db.query("SELECT set_config('app.tenant_id',$1,true)", [tenant_id]);
      n += (await db.query("DELETE FROM parish_calendar_events WHERE tenant_id=$1 AND title LIKE $2", [tenant_id, `${DUMMY_PREFIX}%`])).rowCount || 0;
    }
    return n;
  });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("seed-directory.ts")) {
  if (process.env.NODE_ENV === "production" && !process.env.ALLOW_DIRECTORY_SEED)
    throw new Error("Set ALLOW_DIRECTORY_SEED=1 to load the church directory into a production database.");
  const args = process.argv.slice(2);
  if (args.includes("--remove-dummy")) {
    const code = args.find((a) => !a.startsWith("--"));
    console.log(`Removed ${await removeDummy(code)} placeholder calendar entries.`);
  } else {
    for (const d of loadDirectories()) {
      if (args.length && !args.includes(d.archdiocese.code)) continue;
      const started = Date.now();
      const c = await seedDirectory(d);
      console.log(
        `${d.archdiocese.name}: ${c.foranes} foranes, ${c.parishes} parishes, ${c.clergy} priests, ${c.masses} Mass timings, ${c.feasts} feasts, ${c.dummy} placeholder timings (${Date.now() - started} ms)`,
      );
    }
  }
  await pool.end();
}
