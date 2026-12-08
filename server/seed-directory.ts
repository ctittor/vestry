/**
 * Real church directory: archdioceses, foranes, parishes, parish priests, Mass timings, titular feasts and
 * Syro-Malabar important days, loaded from data/directory/*.json (built by tools/build-directory.py from
 * the archdioceses' own public websites; see docs/REAL_DATA_SOURCES.md).
 *
 *   npm run db:seed:directory            load or refresh every archdiocese in data/directory
 *   npm run db:seed:directory -- TCR     load one archdiocese by code
 *
 * Idempotent and non-destructive: an archdiocese / forane / parish is matched by its code; values a parish
 * has already edited (address, phone, e-mail, website, clergy, calendar) are never overwritten. Where the
 * sources publish nothing, a placeholder is added only for Mass timings and is titled "[Dummy] …" so it can
 * be found and removed later (see `npm run db:seed:directory -- --remove-dummy`).
 * Members, families and sacramental registers are NOT part of the directory: they stay empty for real
 * parishes (the demo parishes keep their synthetic records).
 */
import "dotenv/config";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pool, type DB } from "./db.js";
import { seedSchemas } from "./app.js";
import { officeScoped } from "./hierarchy.js";

type Mass = { time: string; weekdays: number[]; note: string };
type Parish = {
  code: string; name: string; place: string; forane: string | null; vicar: string; assistants: string[];
  phone: string; email: string; website: string; address: string; established: string;
  families: number | null; units: number | null; masses: Mass[]; feast: { date: string; title: string } | null;
  source: string; forane_church: boolean; filial: boolean; dummy: string[];
};
type Forane = { code: string; name: string; church: string; vicar: string; address?: string; head?: string };
type Directory = {
  fetched: string;
  archdiocese: Record<string, string>;
  foranes: Forane[];
  parishes: Parish[];
  important_days: { date: string; title: string; description: string }[];
};

export const DUMMY_PREFIX = "[Dummy]";
const CALENDAR_YEAR_START = "2026-01-01";

export function loadDirectories(dir = join(process.cwd(), "data", "directory")): Directory[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Directory);
}

const titleCase = (s: string) => s.replace(/\s+/g, " ").trim();

async function upsertArchdiocese(db: DB, d: Directory) {
  const a = d.archdiocese;
  const cols = ["name", "short_name", "kind", "rite", "province", "see_city", "cathedral", "head_title", "head_name", "auxiliaries", "established", "address", "phone", "email", "website", "notes", "source"];
  const values = cols.map((c) => a[c] || "");
  const existing = (await db.query("SELECT id FROM archdioceses WHERE code=$1", [a.code])).rows[0];
  if (existing) {
    // Profile facts are refreshed from the directory; status and anything not in the file stay as they are.
    await db.query(
      `UPDATE archdioceses SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1`,
      [existing.id, ...values],
    );
    return existing.id as string;
  }
  return (
    await db.query(
      `INSERT INTO archdioceses(code,${cols.join(",")},status) VALUES($1,${cols.map((_, i) => `$${i + 2}`).join(",")},'active') RETURNING id`,
      [a.code, ...values],
    )
  ).rows[0].id as string;
}

/** Load one directory. Returns counts for the console report. */
export async function seedDirectory(d: Directory) {
  const counts = { foranes: 0, parishes: 0, clergy: 0, masses: 0, feasts: 0, dummy: 0 };
  return officeScoped({ role: "platform_admin" }, async (db) => {
    const aid = await upsertArchdiocese(db, d);
    const foraneIds = new Map<string, string>();
    for (const f of d.foranes) {
      const row = (
        await db.query(
          `INSERT INTO foranes(archdiocese_id,name,code,vicar_name,address) VALUES($1,$2,$3,$4,$5)
           ON CONFLICT(archdiocese_id,code) DO UPDATE SET name=excluded.name,
             vicar_name=coalesce(nullif(foranes.vicar_name,''),excluded.vicar_name),
             address=coalesce(nullif(foranes.address,''),excluded.address)
           RETURNING id`,
          [aid, f.name, f.code, f.vicar ? `Rev. Fr. ${f.vicar}` : "", [f.church, f.address].filter(Boolean).join(", ")],
        )
      ).rows[0];
      foraneIds.set(f.code, row.id);
      counts.foranes++;
    }

    // Archdiocese register of priests: one record per priest named in the directory.
    const priests = new Map<string, any>();
    const names = [...new Set([...d.parishes.flatMap((p) => [p.vicar, ...p.assistants]), ...d.foranes.map((f) => f.vicar)].filter(Boolean))].sort();
    for (const [i, name] of names.entries()) {
      const no = `${d.archdiocese.code}-PR-${String(i + 1).padStart(4, "0")}`;
      const clean = titleCase(name.replace(/^Dr\.\s*/, ""));
      const title = /^Dr\./.test(name) ? "Rev. Dr." : "Rev. Fr.";
      let row = (await db.query("SELECT * FROM clergy_registry WHERE archdiocese_id=$1 AND (registry_no=$2 OR (name=$3 AND notes LIKE 'Source:%'))", [aid, no, clean])).rows[0];
      if (!row)
        row = (
          await db.query(
            `INSERT INTO clergy_registry(archdiocese_id,registry_no,kind,title,name,incardination,languages,status,notes)
             VALUES($1,$2,'priest',$3,$4,'diocesan','Malayalam, English','active',$5) RETURNING *`,
            [aid, no, title, clean, `Source: ${d.archdiocese.source}. Birth, ordination and contact details are not published by the source.`],
          )
        ).rows[0];
      priests.set(name, row);
      counts.clergy++;
    }

    for (const p of d.parishes) {
      const foraneId = p.forane ? foraneIds.get(p.forane) || null : null;
      const directory = {
        source: p.source, fetched: d.fetched, established: p.established, families: p.families, units: p.units,
        forane_church: p.forane_church, filial: p.filial, dummy: p.dummy,
        hint: p.dummy.length
          ? `Not published by the source: ${p.dummy.join(", ")}. Placeholder values are marked ${DUMMY_PREFIX}.`
          : "",
      };
      const t = (
        await db.query(
          `INSERT INTO tenants(name,code,status,archdiocese_id,forane_id,state,place,address,phone,email,website,settings)
           VALUES($1,$2,'active',$3,$4,'Kerala',$5,$6,$7,$8,$9,
             '{"timezone":"Asia/Kolkata","locale":"en-IN","tradition":"Syro-Malabar Catholic","maker_checker":true,"ai_enabled":false,"storage_quota_mb":5120,"user_quota":20}'::jsonb || jsonb_build_object('directory',$10::jsonb))
           ON CONFLICT(code) DO UPDATE SET
             forane_id=coalesce(tenants.forane_id,excluded.forane_id),
             place=coalesce(nullif(tenants.place,''),excluded.place),
             address=coalesce(nullif(tenants.address,''),excluded.address),
             phone=coalesce(nullif(tenants.phone,''),excluded.phone),
             email=coalesce(nullif(tenants.email,''),excluded.email),
             website=coalesce(nullif(tenants.website,''),excluded.website),
             settings=tenants.settings || jsonb_build_object('directory',$10::jsonb)
           WHERE tenants.archdiocese_id=excluded.archdiocese_id
           RETURNING id,(xmax=0) AS inserted`,
          [p.name, p.code, aid, foraneId, p.place, p.address, p.phone, p.email, p.website, JSON.stringify(directory)],
        )
      ).rows[0];
      if (!t) throw new Error(`Parish code ${p.code} already belongs to another archdiocese.`);
      counts.parishes++;
      if (p.forane_church && foraneId)
        await db.query("UPDATE foranes SET head_parish_id=coalesce(head_parish_id,$1) WHERE id=$2", [t.id, foraneId]);

      await db.query("SELECT set_config('app.tenant_id',$1,true)", [t.id]);
      if (!(await db.query("SELECT 1 FROM register_schemas WHERE tenant_id=$1 LIMIT 1", [t.id])).rowCount) await seedSchemas(db, t.id);

      // Clergy serving the parish, linked to the archdiocese register as current appointments.
      const serving: [string, string][] = [
        ...(p.vicar ? [[p.vicar, "parish_priest"] as [string, string]] : []),
        ...p.assistants.map((a) => [a, "assistant_vicar"] as [string, string]),
      ];
      for (const [name, role] of serving) {
        const reg = priests.get(name);
        const clean = titleCase(name.replace(/^Dr\.\s*/, ""));
        if ((await db.query("SELECT 1 FROM parish_clergy WHERE tenant_id=$1 AND name=$2", [t.id, clean])).rowCount) continue;
        if (role === "parish_priest" && (await db.query("SELECT 1 FROM parish_clergy WHERE tenant_id=$1 AND role='parish_priest' AND status='current'", [t.id])).rowCount) continue;
        const a = (
          await db.query(
            `INSERT INTO clergy_assignments(archdiocese_id,clergy_id,tenant_id,role,start_date,status,remarks)
             SELECT $1,$2,$3,$4,$5,'current','From the archdiocese directory; appointment date not published.'
             WHERE NOT EXISTS(SELECT 1 FROM clergy_assignments WHERE tenant_id=$3 AND clergy_id=$2 AND status='current')
               AND ($4<>'parish_priest' OR NOT EXISTS(SELECT 1 FROM clergy_assignments WHERE tenant_id=$3 AND role IN ('parish_priest','priest_in_charge') AND status='current'))
             RETURNING id`,
            [aid, reg.id, t.id, role, d.fetched],
          )
        ).rows[0];
        const pc = (
          await db.query(
            `INSERT INTO parish_clergy(tenant_id,name,title,role,languages,status,notes,registry_id,assignment_id)
             VALUES($1,$2,$3,$4,'Malayalam, English','current',$5,$6,$7) RETURNING id`,
            [t.id, clean, reg.title, role, `Source: ${p.source}`, reg.id, a?.id || null],
          )
        ).rows[0];
        if (a) await db.query("UPDATE clergy_assignments SET parish_clergy_id=$2 WHERE id=$1", [a.id, pc.id]);
      }

      // Calendar: weekly Mass timings, the titular feast and the Church's important days. Added once only.
      if (!(await db.query("SELECT 1 FROM parish_calendar_events WHERE tenant_id=$1 LIMIT 1", [t.id])).rowCount) {
        const ins = (kind: string, title: string, description: string, start: string, time: string | null, recurrence: string, weekdays: number[]) =>
          db.query(
            `INSERT INTO parish_calendar_events(tenant_id,kind,title,description,starts_on,start_time,recurrence,weekdays,language)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,'Malayalam')`,
            [t.id, kind, title, description, start, time, recurrence, weekdays],
          );
        if (p.masses.length)
          for (const m of p.masses) {
            await ins("mass", "Holy Qurbana", [m.note, `Source: ${p.source}`].filter(Boolean).join(" · "), CALENDAR_YEAR_START, m.time, "weekly", m.weekdays);
            counts.masses++;
          }
        else {
          await ins(
            "mass",
            `${DUMMY_PREFIX} Sunday Holy Qurbana – timing to be confirmed`,
            "Placeholder (dummy content): the source does not publish this parish's Mass timings. Replace it with the real timings and delete this entry.",
            CALENDAR_YEAR_START, "07:00", "weekly", [0],
          );
          counts.dummy++;
        }
        if (p.feast) {
          await ins(
            "feast",
            `Titular feast – ${p.feast.title}`,
            "Liturgical day of the church's patron. Many parishes keep the festival on a nearby Sunday – confirm the local date.",
            `2026-${p.feast.date}`, null, "yearly", [],
          );
          counts.feasts++;
        }
        for (const day of d.important_days)
          await ins("important_day", day.title, day.description, `2026-${day.date}`, null, "yearly", []);
      }
      await db.query("SELECT set_config('app.tenant_id','',true)");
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
