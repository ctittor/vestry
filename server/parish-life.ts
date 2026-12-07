import { Router, type Request } from "express";
import { z } from "zod";
import { scoped, audit, type DB } from "./db.js";
import { allowed } from "./security.js";
import { photoUpload, processPhoto } from "./photo.js";

// Parish clergy directory, parish calendar (feasts, Mass timings, celebrations) and unit summaries.
const router = Router();
const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const optionalDate = z
  .union([isoDate, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => v || null);
const short = (max = 300) => z.string().trim().max(max).default("");
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
function need(req: Request, permission: string) {
  if (!req.user.tenant_id)
    fail(403, "Select an authorised parish before accessing its records.");
  if (!allowed(req.user, permission))
    fail(403, "Your role does not permit this action.");
  return req.user.tenant_id;
}
const log = (
  db: DB,
  req: Request,
  action: string,
  resource: string,
  id: string | null,
  detail: object = {},
) => audit(db, req.user, action, resource, id, req.requestId, detail);

export const clergyRoles = [
  "parish_priest",
  "priest_in_charge",
  "vicar",
  "assistant_vicar",
  "resident_priest",
  "visiting_priest",
  "deacon",
  "bishop",
  "chaplain",
  "religious_sister",
  "religious_brother",
  "other",
] as const;
const clergySchema = z.object({
  name: z.string().trim().min(1).max(200),
  title: short(60).default("Rev. Fr."),
  role: z.enum(clergyRoles),
  congregation: short(),
  home_parish: short(),
  languages: short(),
  ordination_date: optionalDate,
  birth_date: optionalDate,
  feast_day: short(120),
  phone: short(60),
  email: z.union([z.email(), z.literal("")]).default(""),
  address: short(1000),
  start_date: optionalDate,
  end_date: optionalDate,
  status: z.enum(["current", "former"]).default("current"),
  notes: short(4000),
});

router.get("/clergy", async (req, res) => {
  const tenant = need(req, "clergy.view");
  const status = z
    .enum(["current", "former", "all"])
    .default("all")
    .parse(req.query.status || "all");
  res.json(
    await scoped(tenant, async (db) => {
      const counts = allowed(req.user, "registers.view");
      const items = (
        await db.query(
          `SELECT c.*,${counts ? "(SELECT count(*)::int FROM entries e WHERE e.officiant_id=c.id)" : "NULL"} AS ceremonies
           FROM parish_clergy c WHERE ($1='all' OR c.status=$1)
           ORDER BY c.status, array_position($2::text[], c.role), c.start_date DESC NULLS LAST, c.name`,
          [status, clergyRoles],
        )
      ).rows;
      await log(db, req, "clergy.list", "clergy", null);
      return { items };
    }),
  );
});
async function saveClergy(req: Request, id?: string) {
  const tenant = need(req, "clergy.manage");
  const v = clergySchema.parse(req.body);
  if (v.status === "former" && !v.end_date)
    v.end_date = new Date().toISOString().slice(0, 10);
  if (v.end_date && v.start_date && v.end_date < v.start_date)
    fail(400, "The end of service must be after it began.");
  return scoped(tenant, async (db) => {
    // A newly appointed parish priest moves the previous one to former service.
    if (v.role === "parish_priest" && v.status === "current")
      await db.query(
        "UPDATE parish_clergy SET status='former',end_date=coalesce(end_date,greatest(current_date,start_date)),updated_at=now() WHERE role='parish_priest' AND status='current' AND id IS DISTINCT FROM $1",
        [id || null],
      );
    const cols = Object.keys(v) as (keyof typeof v)[];
    const values = cols.map((k) => v[k]);
    const row = id
      ? (
          await db.query(
            `UPDATE parish_clergy SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1 RETURNING *`,
            [id, ...values],
          )
        ).rows[0]
      : (
          await db.query(
            `INSERT INTO parish_clergy(tenant_id,${cols.join(",")}) VALUES($1,${cols.map((_, i) => "$" + (i + 2)).join(",")}) RETURNING *`,
            [tenant, ...values],
          )
        ).rows[0];
    if (!row) fail(404, "Clergy record not found.");
    await log(db, req, id ? "clergy.update" : "clergy.create", "clergy", row.id, {
      role: row.role,
      status: row.status,
    });
    return row;
  });
}
router.post("/clergy", async (req, res) =>
  res.status(201).json(await saveClergy(req)),
);
router.patch("/clergy/:id", async (req, res) =>
  res.json(await saveClergy(req, uuid.parse(req.params.id))),
);

// Photos for clergy, catechism students and teachers share one private, tenant-scoped table.
export function photoRoutes(
  r: Router,
  path: string,
  kind: "clergy" | "student" | "teacher" | "team",
  table: string,
  view: string,
  manage: string,
  canAccess?: (db: DB, req: Request, id: string) => Promise<void>,
) {
  r.post(
    `/${path}/:id/photo`,
    (req, _res, next) => {
      need(req, manage);
      next();
    },
    photoUpload.single("file"),
    async (req, res) => {
      const id = uuid.parse(req.params.id);
      const tenant = req.user.tenant_id;
      await scoped(tenant, async (db) => {
        if (!(await db.query(`SELECT 1 FROM ${table} WHERE id=$1`, [id])).rowCount)
          fail(404, "Profile not found.");
        if (canAccess) await canAccess(db, req, id);
      });
      const image = await processPhoto(req.file?.buffer);
      res.json(
        await scoped(tenant, async (db) => {
          await db.query(
            "INSERT INTO profile_photos(tenant_id,kind,entity_id,image) VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,kind,entity_id) DO UPDATE SET image=EXCLUDED.image,updated_at=now()",
            [tenant, kind, id, image],
          );
          const row = (
            await db.query(
              `UPDATE ${table} SET photo_version=photo_version+1 WHERE id=$1 RETURNING photo_version`,
              [id],
            )
          ).rows[0];
          await log(db, req, `${kind}.photo_upload`, kind, id);
          return row;
        }),
      );
    },
  );
  r.get(`/${path}/:id/photo`, async (req, res) => {
    const tenant = need(req, view);
    const id = uuid.parse(req.params.id);
    const image = await scoped(tenant, async (db) => {
      if (canAccess) await canAccess(db, req, id);
      const row = (
        await db.query(
          "SELECT image FROM profile_photos WHERE kind=$1 AND entity_id=$2",
          [kind, id],
        )
      ).rows[0];
      if (!row) fail(404, "Photo not found.");
      return row.image;
    });
    res
      .type("image/webp")
      .set("Cache-Control", "private, max-age=300")
      .set("Content-Disposition", "inline")
      .send(image);
  });
  r.delete(`/${path}/:id/photo`, async (req, res) => {
    const tenant = need(req, manage);
    const id = uuid.parse(req.params.id);
    res.json(
      await scoped(tenant, async (db) => {
        if (canAccess) await canAccess(db, req, id);
        await db.query("DELETE FROM profile_photos WHERE kind=$1 AND entity_id=$2", [
          kind,
          id,
        ]);
        await db.query(`UPDATE ${table} SET photo_version=0 WHERE id=$1`, [id]);
        await log(db, req, `${kind}.photo_remove`, kind, id);
        return { ok: true };
      }),
    );
  });
}
photoRoutes(router, "clergy", "clergy", "parish_clergy", "clergy.view", "clergy.manage");

// ---- Parish calendar ----
const time = z
  .union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/), z.literal("")])
  .nullable()
  .optional()
  .transform((v) => v || null);
const eventSchema = z.object({
  kind: z.enum(["feast", "mass", "important_day", "celebration", "function", "meeting", "other"]),
  title: z.string().trim().min(1).max(200),
  description: short(4000),
  starts_on: isoDate,
  ends_on: optionalDate,
  start_time: time,
  end_time: time,
  recurrence: z.enum(["none", "daily", "weekly", "monthly", "yearly"]).default("none"),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  repeat_until: optionalDate,
  location: short(300),
  language: short(80),
  officiant_id: uuid.nullable().optional().transform((v) => v || null),
  officiant_name: short(200),
});
router.get("/calendar", async (req, res) => {
  const tenant = need(req, "calendar.view");
  const today = new Date();
  const from = isoDate.parse(
    req.query.from ||
      new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10),
  );
  const to = isoDate.parse(
    req.query.to ||
      new Date(today.getFullYear(), today.getMonth() + 2, 0).toISOString().slice(0, 10),
  );
  if (to < from) fail(400, "The end of the range must follow its start.");
  res.json(
    await scoped(tenant, async (db) => {
      const items = (
        await db.query(
          `SELECT e.*,to_char(e.starts_on,'YYYY-MM-DD') AS starts_on,to_char(e.ends_on,'YYYY-MM-DD') AS ends_on,
             to_char(e.repeat_until,'YYYY-MM-DD') AS repeat_until,to_char(e.start_time,'HH24:MI') AS start_time,
             to_char(e.end_time,'HH24:MI') AS end_time,
             coalesce(nullif(e.officiant_name,''),nullif(btrim(c.title||' '||c.name),'')) AS officiant_display
           FROM parish_calendar_events e LEFT JOIN parish_clergy c ON c.id=e.officiant_id
           WHERE e.starts_on<=$2::date AND (
             coalesce(e.ends_on,e.starts_on)>=$1::date OR
             (e.recurrence<>'none' AND (e.repeat_until IS NULL OR e.repeat_until>=$1::date)))
           ORDER BY e.starts_on,e.start_time NULLS FIRST,e.title LIMIT 2000`,
          [from, to],
        )
      ).rows;
      const settings = (
        await db.query("SELECT settings FROM tenants WHERE id=$1", [tenant])
      ).rows[0]?.settings;
      return {
        items,
        from,
        to,
        general_calendar: settings?.general_calendar !== false,
        can_manage: allowed(req.user, "calendar.manage"),
      };
    }),
  );
});
async function saveEvent(req: Request, id?: string) {
  const tenant = need(req, "calendar.manage");
  const v = eventSchema.parse(req.body);
  if (v.recurrence === "weekly" && !v.weekdays.length)
    v.weekdays = [new Date(v.starts_on + "T00:00:00Z").getUTCDay()];
  if (v.recurrence !== "weekly") v.weekdays = [];
  if (v.ends_on && v.ends_on < v.starts_on) fail(400, "The event must end on or after its start date.");
  if (v.start_time && v.end_time && v.end_time < v.start_time && !v.ends_on)
    fail(400, "The end time must follow the start time.");
  return scoped(tenant, async (db) => {
    if (v.officiant_id &&
      !(await db.query("SELECT 1 FROM parish_clergy WHERE id=$1", [v.officiant_id])).rowCount)
      fail(404, "Officiant not found in the parish clergy list.");
    const cols = Object.keys(v) as (keyof typeof v)[];
    const values = cols.map((k) => v[k]);
    const row = id
      ? (
          await db.query(
            `UPDATE parish_calendar_events SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1 RETURNING id`,
            [id, ...values],
          )
        ).rows[0]
      : (
          await db.query(
            `INSERT INTO parish_calendar_events(tenant_id,created_by,${cols.join(",")}) VALUES($1,$2,${cols.map((_, i) => "$" + (i + 3)).join(",")}) RETURNING id`,
            [tenant, req.user.id, ...values],
          )
        ).rows[0];
    if (!row) fail(404, "Calendar item not found.");
    await log(db, req, id ? "calendar.update" : "calendar.create", "calendar_event", row.id, {
      kind: v.kind,
    });
    return row;
  });
}
router.post("/calendar", async (req, res) => res.status(201).json(await saveEvent(req)));
router.patch("/calendar/settings", async (req, res) => {
  const tenant = need(req, "calendar.manage");
  const v = z.object({ general_calendar: z.boolean() }).parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      await db.query(
        "UPDATE tenants SET settings=settings || $1::jsonb WHERE id=$2",
        [JSON.stringify(v), tenant],
      );
      await log(db, req, "calendar.settings", "calendar_event", null, v);
      return v;
    }),
  );
});
router.patch("/calendar/:id", async (req, res) =>
  res.json(await saveEvent(req, uuid.parse(req.params.id))),
);
router.delete("/calendar/:id", async (req, res) => {
  const tenant = need(req, "calendar.manage");
  const id = uuid.parse(req.params.id);
  res.json(
    await scoped(tenant, async (db) => {
      const row = (
        await db.query("DELETE FROM parish_calendar_events WHERE id=$1 RETURNING id,title,kind", [id])
      ).rows[0];
      if (!row) fail(404, "Calendar item not found.");
      await log(db, req, "calendar.delete", "calendar_event", id, { title: row.title, kind: row.kind });
      return { ok: true };
    }),
  );
});

// ---- Unit summary (unit president home, also usable by parish staff for any unit) ----
router.get("/unit-summary", async (req, res) => {
  const tenant = need(req, "members.view");
  const unitId = req.user.unit_id || (req.query.unit ? uuid.parse(req.query.unit) : null);
  if (!unitId) fail(400, "Choose a parish unit.");
  res.json(
    await scoped(tenant, async (db) => {
      const unit = (await db.query("SELECT id,name FROM parish_units WHERE id=$1", [unitId])).rows[0];
      if (!unit) fail(404, "Parish unit not found.");
      const households = (
        await db.query(
          "SELECT status,count(*)::int AS count FROM households WHERE unit_id=$1 GROUP BY status",
          [unitId],
        )
      ).rows;
      const members = (
        await db.query(
          `SELECT count(*)::int AS total,count(*) FILTER (WHERE p.gender='male')::int AS male,
             count(*) FILTER (WHERE p.gender='female')::int AS female,
             count(*) FILTER (WHERE p.status='active')::int AS active
           FROM persons p JOIN households h ON h.id=p.household_id WHERE h.unit_id=$1`,
          [unitId],
        )
      ).rows[0];
      const recent = (
        await db.query(
          `SELECT h.id,h.name,h.status,h.review_note,h.revision,h.created_at,(SELECT count(*)::int FROM persons p WHERE p.household_id=h.id) AS member_count
           FROM households h WHERE h.unit_id=$1 ORDER BY h.created_at DESC LIMIT 8`,
          [unitId],
        )
      ).rows;
      await log(db, req, "unit.summary", "parish_unit", unitId);
      return {
        unit,
        households: Object.fromEntries(households.map((r) => [r.status, r.count])),
        members,
        recent,
      };
    }),
  );
});
export default router;
