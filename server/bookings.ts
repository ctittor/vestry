import { Router, type Request } from "express";
import { z } from "zod";
import { pool, scoped, audit, type DB } from "./db.js";
import { officeScoped } from "./hierarchy.js";
import { allowed, centralRole } from "./security.js";
import { receiptPdf, type ReceiptData, type ReceiptProfile } from "./receipt-pdf.js";
import {
  bookingCategories,
  categoryLabels,
  defaultBookingTypes,
  detailFields,
  detailKeys,
  type DetailField,
  financialYear,
  paperKeys,
  paymentModes,
  printerScopes,
  stationKinds,
  type PaperFormat,
} from "../shared/bookings.js";

/*
 * Bookings & receipts (migration 022).
 *  - Parish office staff record a booking from the detail entry form: Holy Mass intentions, Nercha (vows),
 *    offerings, Oppees, baptism, marriage, funerals, blessings, novenas, hall / functions and anything else.
 *  - Payment is received manually (cash, UPI, cheque, bank transfer or card). Marking it paid issues the receipt
 *    number from the parish's financial-year series; the receipt shows PAID with the mode and date. Until then
 *    only a booking slip (PAYMENT DUE) can be printed.
 *  - Bookings are never deleted. Mistakes are cancelled with a reason; a receipted amount cannot be altered.
 *  - Sub-parishes, chapels and mission stations keep their own bookings within the parish.
 *  - The super administrator keeps receipt printer profiles and chooses the default printer for each
 *    archdiocese, forane, parish and sub-parish (the most specific applies).
 *  - Archdiocese and forane offices see collections and bookings of every parish they oversee.
 */
const router = Router();
const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const optDate = z
  .union([isoDate, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => v || null);
const optUuid = z
  .union([uuid, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => v || null);
const time = z
  .union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM"), z.literal("")])
  .nullable()
  .optional()
  .transform((v) => v || null);
const money = z.coerce.number().min(0, "Amount cannot be negative.").max(99999999).transform((n) => Math.round(n * 100) / 100);
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
function need(req: Request, permission: string) {
  if (!req.user.tenant_id) fail(403, "Select an authorised parish before accessing its records.");
  if (!allowed(req.user, permission)) fail(403, "Your role does not permit this action.");
  return req.user.tenant_id;
}
const zone = () => process.env.REPORT_TIMEZONE || "Asia/Kolkata";
/** Today's date in the parish time zone (India by default). */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: zone(), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// ---------------------------------------------------------------- setup helpers
export async function ensureTypes(db: DB, tenant: string) {
  if ((await db.query("SELECT 1 FROM booking_types LIMIT 1")).rowCount) return;
  let i = 0;
  for (const t of defaultBookingTypes)
    await db.query(
      `INSERT INTO booking_types(tenant_id,code,name,category,receipt_title,default_amount,needs_schedule,fields,required,sort_order)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (tenant_id,code) DO NOTHING`,
      [tenant, t.code, t.name, t.category, t.receipt_title, t.default_amount, t.needs_schedule, t.fields, t.required, (i += 10)],
    );
}
export async function nextNumber(db: DB, tenant: string, series: "BK" | "RC", on: string) {
  const fy = financialYear(on);
  const n = (
    await db.query(
      `INSERT INTO booking_counters(tenant_id,series,fy,last_no) VALUES($1,$2,$3,1)
       ON CONFLICT (tenant_id,series,fy) DO UPDATE SET last_no=booking_counters.last_no+1 RETURNING last_no`,
      [tenant, series, fy],
    )
  ).rows[0].last_no;
  return `${series}/${fy}/${String(n).padStart(5, "0")}`;
}
const fallbackProfile: ReceiptProfile & { id: null; device: string; auto_print: boolean; source: string } = {
  id: null,
  name: "Standard A5 receipt",
  device: "Any office printer",
  paper: "a5",
  copies: 1,
  auto_print: true,
  show_logo: true,
  header_note: "",
  footer_note: "",
  source: "System default",
};
const scopeLabel: Record<string, string> = { station: "Sub-parish printer", parish: "Parish printer", forane: "Forane printer", archdiocese: "Archdiocese printer" };
/** Receipt printer for a parish or one of its sub-parishes: sub-parish → parish → forane → archdiocese → default. */
export async function resolvePrinter(db: DB, tenant: string, station?: string | null) {
  const hit = (
    await db.query(
      `SELECT p.*,a.scope FROM printer_assignments a JOIN printer_profiles p ON p.id=a.profile_id JOIN tenants t ON t.id=$1
       WHERE (a.scope='station' AND a.station_id=$2) OR (a.scope='parish' AND a.tenant_id=$1)
          OR (a.scope='forane' AND a.forane_id=t.forane_id) OR (a.scope='archdiocese' AND a.archdiocese_id=t.archdiocese_id)
       ORDER BY array_position(ARRAY['station','parish','forane','archdiocese'],a.scope) LIMIT 1`,
      [tenant, station || null],
    )
  ).rows[0];
  if (hit) return { ...hit, source: scopeLabel[hit.scope] };
  const def = (await db.query("SELECT * FROM printer_profiles WHERE is_default LIMIT 1")).rows[0];
  return def ? { ...def, source: "System default" } : fallbackProfile;
}

// ---------------------------------------------------------------- validation
const detailsSchema = z.record(z.string(), z.string().trim().max(1000)).default({});
const bookingInput = z.object({
  type_id: uuid,
  station_id: optUuid,
  person_id: optUuid,
  devotee_name: z.string().trim().min(1, "Enter who is making the booking.").max(200),
  phone: z.string().trim().max(40).default(""),
  address: z.string().trim().max(500).default(""),
  details: detailsSchema,
  service_date: optDate,
  service_time: time,
  quantity: z.coerce.number().int().min(1).max(1000).default(1),
  amount: money.default(0),
  notes: z.string().trim().max(2000).default(""),
});
const paymentInput = z.object({
  payment_mode: z.enum(paymentModes),
  payment_ref: z.string().trim().max(120).default(""),
  paid_on: optDate,
  amount: money.optional(),
});
async function checkBooking(db: DB, v: z.infer<typeof bookingInput>, existing?: Record<string, any>) {
  const type = (await db.query("SELECT * FROM booking_types WHERE id=$1", [v.type_id])).rows[0];
  if (!type) fail(400, "Choose a booking type of this parish.");
  if (!type.active && type.id !== existing?.type_id) fail(400, `${type.name} is no longer offered. Choose another booking type.`);
  if (v.station_id) {
    const st = (await db.query("SELECT status,name FROM parish_stations WHERE id=$1", [v.station_id])).rows[0];
    if (!st) fail(400, "That sub-parish is not part of this parish.");
    if (st.status !== "active" && v.station_id !== existing?.station_id) fail(400, `${st.name} is inactive.`);
  }
  if (v.person_id && !(await db.query("SELECT 1 FROM persons WHERE id=$1", [v.person_id])).rowCount) fail(400, "That member is not in this parish.");
  const details: Record<string, string> = {};
  for (const [k, val] of Object.entries(v.details)) {
    if (!type.fields.includes(k)) continue; // ignore fields that do not belong to this booking type
    if (val) details[k] = val;
  }
  for (const k of type.required as string[])
    if (!details[k]) fail(400, `Enter ${detailFields[k as DetailField]?.label.toLowerCase() || k} for ${type.name}.`);
  if (type.needs_schedule && !v.service_date) fail(400, `Choose the date of the ${type.name.toLowerCase()}.`);
  if (v.service_time && !v.service_date) fail(400, "Choose the date as well as the time.");
  return { type, details };
}

// ---------------------------------------------------------------- queries
const listSql = `SELECT b.*,t.name AS type_name,t.category,t.receipt_title,t.fields,s.name AS station_name,p.membership_no
  FROM bookings b JOIN booking_types t ON t.id=b.type_id LEFT JOIN parish_stations s ON s.id=b.station_id LEFT JOIN persons p ON p.id=b.person_id`;
async function getBooking(db: DB, id: string, lock = false) {
  const row = (await db.query(`${listSql} WHERE b.id=$1${lock ? " FOR UPDATE OF b" : ""}`, [id])).rows[0];
  if (!row) fail(404, "Booking not found.");
  return row;
}
function filters(q: Request["query"]) {
  return z
    .object({
      status: z.enum(["all", "booked", "paid", "cancelled", "upcoming", "completed"]).default("all"),
      type_id: optUuid,
      category: z.union([z.enum(bookingCategories), z.literal("")]).optional().transform((v) => v || null),
      station: z.union([uuid, z.literal("main"), z.literal("")]).optional().transform((v) => v || null),
      basis: z.enum(["booked", "service", "paid"]).default("booked"),
      from: optDate,
      to: optDate,
      q: z.string().trim().max(120).default(""),
      page: z.coerce.number().int().min(1).max(10000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(25),
    })
    .parse(q);
}
type Filters = ReturnType<typeof filters>;
function where(f: Filters, params: unknown[], alias = "b") {
  const w: string[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    w.push(sql.replace(/\$\?/g, `$${params.length}`));
  };
  if (f.status === "upcoming") w.push(`${alias}.status<>'cancelled' AND ${alias}.completed_on IS NULL AND ${alias}.service_date >= (now() AT TIME ZONE '${zone()}')::date`);
  else if (f.status === "completed") w.push(`${alias}.completed_on IS NOT NULL`);
  else if (f.status !== "all") add(`${alias}.status=$?`, f.status);
  if (f.type_id) add(`${alias}.type_id=$?`, f.type_id);
  if (f.category) add(`t.category=$?`, f.category);
  if (f.station === "main") w.push(`${alias}.station_id IS NULL`);
  else if (f.station) add(`${alias}.station_id=$?`, f.station);
  const col = f.basis === "service" ? `${alias}.service_date` : f.basis === "paid" ? `${alias}.paid_on` : `(${alias}.created_at AT TIME ZONE '${zone()}')::date`;
  if (f.from) add(`${col} >= $?::date`, f.from);
  if (f.to) add(`${col} <= $?::date`, f.to);
  if (f.q)
    add(
      `(${alias}.devotee_name ILIKE $? OR ${alias}.booking_no ILIKE $? OR coalesce(${alias}.receipt_no,'') ILIKE $? OR ${alias}.phone ILIKE $? OR ${alias}.details::text ILIKE $?)`,
      `%${f.q.replace(/[%_\\]/g, (c) => "\\" + c)}%`,
    );
  return w.length ? `WHERE ${w.join(" AND ")}` : "";
}
const totalsSql = (w: string) => `SELECT count(*)::int AS count,
   coalesce(sum(b.amount) FILTER (WHERE b.receipt_no IS NOT NULL AND b.status<>'cancelled'),0)::float AS collected,
   count(*) FILTER (WHERE b.receipt_no IS NOT NULL AND b.status<>'cancelled')::int AS receipts,
   coalesce(sum(b.amount) FILTER (WHERE b.status='booked'),0)::float AS due,
   count(*) FILTER (WHERE b.status='booked')::int AS due_count,
   count(*) FILTER (WHERE b.status='cancelled')::int AS cancelled
  FROM bookings b JOIN booking_types t ON t.id=b.type_id ${w}`;

// ---------------------------------------------------------------- parish: setup, types, stations
router.get("/bookings/setup", async (req, res) => {
  const tenant = need(req, "bookings.view");
  res.json(
    await scoped(tenant, async (db) => {
      await ensureTypes(db, tenant);
      const types = (await db.query("SELECT * FROM booking_types ORDER BY active DESC,sort_order,name")).rows;
      const stations = (
        await db.query(
          "SELECT s.*,(SELECT count(*)::int FROM bookings b WHERE b.station_id=s.id) AS bookings FROM parish_stations s ORDER BY s.status,s.sort_order,s.name",
        )
      ).rows;
      const printer = await resolvePrinter(db, tenant);
      const stationPrinters: Record<string, unknown> = {};
      for (const s of stations) {
        const p = await resolvePrinter(db, tenant, s.id);
        stationPrinters[s.id] = { name: p.name, paper: p.paper, source: p.source };
      }
      return {
        types,
        stations,
        printer,
        station_printers: stationPrinters,
        today: today(),
        financial_year: financialYear(today()),
        can: {
          manage: allowed(req.user, "bookings.manage"),
          cancel: allowed(req.user, "bookings.cancel"),
          settings: allowed(req.user, "bookings.settings"),
        },
      };
    }),
  );
});
const typeInput = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.enum(bookingCategories),
  receipt_title: z.string().trim().min(1).max(120),
  default_amount: money.default(0),
  needs_schedule: z.boolean().default(true),
  fields: z.array(z.enum(detailKeys as [string, ...string[]])).max(16).default([]),
  required: z.array(z.enum(detailKeys as [string, ...string[]])).max(16).default([]),
  active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(0).max(9999).default(500),
});
async function saveType(req: Request, id?: string) {
  const tenant = need(req, "bookings.settings");
  const v = typeInput.parse(req.body);
  v.fields = [...new Set(v.fields)];
  v.required = [...new Set(v.required.filter((r) => v.fields.includes(r)))];
  return scoped(tenant, async (db) => {
    let row;
    if (id)
      row = (
        await db.query(
          `UPDATE booking_types SET name=$2,category=$3,receipt_title=$4,default_amount=$5,needs_schedule=$6,fields=$7,required=$8,active=$9,sort_order=$10,updated_at=now()
           WHERE id=$1 RETURNING *`,
          [id, v.name, v.category, v.receipt_title, v.default_amount, v.needs_schedule, v.fields, v.required, v.active, v.sort_order],
        )
      ).rows[0];
    else {
      const base = v.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "type";
      let code = base.length >= 2 ? base : `type_${base}`;
      for (let i = 2; (await db.query("SELECT 1 FROM booking_types WHERE code=$1", [code])).rowCount; i++) code = `${base.slice(0, 30)}_${i}`;
      row = (
        await db.query(
          `INSERT INTO booking_types(tenant_id,code,name,category,receipt_title,default_amount,needs_schedule,fields,required,active,sort_order)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
          [tenant, code, v.name, v.category, v.receipt_title, v.default_amount, v.needs_schedule, v.fields, v.required, v.active, v.sort_order],
        )
      ).rows[0];
    }
    if (!row) fail(404, "Booking type not found.");
    await audit(db, req.user, id ? "booking_type.update" : "booking_type.create", "booking_type", row.id, req.requestId, { name: row.name, active: row.active });
    return row;
  });
}
router.post("/bookings/types", async (req, res) => res.status(201).json(await saveType(req)));
router.patch("/bookings/types/:id", async (req, res) => res.json(await saveType(req, uuid.parse(req.params.id))));

const stationInput = z.object({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(stationKinds).default("sub_parish"),
  place: z.string().trim().max(300).default(""),
  contact: z.string().trim().max(200).default(""),
  status: z.enum(["active", "inactive"]).default("active"),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
});
async function saveStation(req: Request, id?: string) {
  const tenant = need(req, "bookings.settings");
  const v = stationInput.parse(req.body);
  return scoped(tenant, async (db) => {
    const dup = (await db.query("SELECT id FROM parish_stations WHERE lower(btrim(name))=lower(btrim($1)) AND id IS DISTINCT FROM $2", [v.name, id || null])).rows[0];
    if (dup) fail(409, `${v.name} is already listed.`);
    const row = id
      ? (
          await db.query(
            "UPDATE parish_stations SET name=$2,kind=$3,place=$4,contact=$5,status=$6,sort_order=$7,updated_by=$8,updated_at=now() WHERE id=$1 RETURNING *",
            [id, v.name, v.kind, v.place, v.contact, v.status, v.sort_order, req.user.id],
          )
        ).rows[0]
      : (
          await db.query(
            "INSERT INTO parish_stations(tenant_id,name,kind,place,contact,status,sort_order,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *",
            [tenant, v.name, v.kind, v.place, v.contact, v.status, v.sort_order, req.user.id],
          )
        ).rows[0];
    if (!row) fail(404, "Sub-parish not found.");
    await audit(db, req.user, id ? "parish_station.update" : "parish_station.create", "parish_station", row.id, req.requestId, { name: row.name, status: row.status });
    return row;
  });
}
router.get("/stations", async (req, res) => {
  const tenant = need(req, "bookings.view");
  res.json({ items: await scoped(tenant, async (db) => (await db.query("SELECT * FROM parish_stations ORDER BY status,sort_order,name")).rows) });
});
router.post("/stations", async (req, res) => res.status(201).json(await saveStation(req)));
router.patch("/stations/:id", async (req, res) => res.json(await saveStation(req, uuid.parse(req.params.id))));

// ---------------------------------------------------------------- parish: bookings
router.get("/bookings", async (req, res) => {
  const tenant = need(req, "bookings.view");
  const f = filters(req.query);
  res.json(
    await scoped(tenant, async (db) => {
      const params: unknown[] = [];
      const w = where(f, params);
      const totals = (await db.query(totalsSql(w), params)).rows[0];
      const order =
        f.status === "upcoming" || f.basis === "service"
          ? "ORDER BY b.service_date NULLS LAST,b.service_time NULLS LAST,b.created_at"
          : f.basis === "paid"
            ? "ORDER BY b.paid_on DESC NULLS LAST,b.paid_at DESC NULLS LAST"
            : "ORDER BY b.created_at DESC";
      const items = (
        await db.query(`${listSql} ${w} ${order} LIMIT ${f.limit} OFFSET ${(f.page - 1) * f.limit}`, params)
      ).rows;
      return { items, total: totals.count, limit: f.limit, page: f.page, pages: Math.max(1, Math.ceil(totals.count / f.limit)), totals };
    }),
  );
});
/** Parish dashboard: collections today, this month and this financial year; dues; upcoming services. */
router.get("/bookings/summary", async (req, res) => {
  const tenant = need(req, "bookings.view");
  const station = z.union([uuid, z.literal("main"), z.literal("")]).optional().parse(req.query.station) || null;
  const d = today();
  const fyStart = `${financialYear(d).slice(0, 4)}-04-01`;
  const monthStart = `${d.slice(0, 7)}-01`;
  res.json(
    await scoped(tenant, async (db) => {
      await ensureTypes(db, tenant);
      // $4 is the sub-parish filter: null = everything, "main" = the parish church itself, else a sub-parish id.
      const sw = "AND ($4::text IS NULL OR ($4::text='main' AND b.station_id IS NULL) OR b.station_id::text=$4::text)";
      const args: unknown[] = [d, monthStart, fyStart, station];
      const live = "b.receipt_no IS NOT NULL AND b.status<>'cancelled'";
      const totals = (
        await db.query(
          `SELECT coalesce(sum(b.amount) FILTER (WHERE ${live} AND b.paid_on=$1),0)::float AS today,
             count(*) FILTER (WHERE ${live} AND b.paid_on=$1)::int AS today_receipts,
             coalesce(sum(b.amount) FILTER (WHERE ${live} AND b.paid_on>=$2),0)::float AS month,
             count(*) FILTER (WHERE ${live} AND b.paid_on>=$2)::int AS month_receipts,
             coalesce(sum(b.amount) FILTER (WHERE ${live} AND b.paid_on>=$3),0)::float AS year,
             count(*) FILTER (WHERE ${live} AND b.paid_on>=$3)::int AS year_receipts,
             count(*) FILTER (WHERE b.status='booked')::int AS due_count,
             coalesce(sum(b.amount) FILTER (WHERE b.status='booked'),0)::float AS due,
             count(*) FILTER (WHERE (b.created_at AT TIME ZONE '${zone()}')::date=$1)::int AS booked_today,
             count(*)::int AS all_time
           FROM bookings b WHERE $2::date IS NOT NULL AND $3::date IS NOT NULL ${sw}`,
          args,
        )
      ).rows[0];
      const upcoming = (
        await db.query(
          `${listSql} WHERE b.status<>'cancelled' AND b.completed_on IS NULL AND b.service_date BETWEEN $1::date AND $1::date+7
             AND $2::date IS NOT NULL AND $3::date IS NOT NULL ${sw}
           ORDER BY b.service_date,b.service_time NULLS LAST,b.created_at LIMIT 8`,
          args,
        )
      ).rows;
      const recent = (
        await db.query(`${listSql} WHERE $1::date IS NOT NULL AND $2::date IS NOT NULL AND $3::date IS NOT NULL ${sw} ORDER BY b.created_at DESC LIMIT 8`, args)
      ).rows;
      const byType = (
        await db.query(
          `SELECT t.id,t.name,t.category,count(*)::int AS count,coalesce(sum(b.amount) FILTER (WHERE ${live}),0)::float AS collected
           FROM bookings b JOIN booking_types t ON t.id=b.type_id
           WHERE b.status<>'cancelled' AND (b.created_at AT TIME ZONE '${zone()}')::date >= $3 AND $1::date IS NOT NULL AND $2::date IS NOT NULL ${sw}
           GROUP BY t.id,t.name,t.category ORDER BY collected DESC,count DESC LIMIT 12`,
          args,
        )
      ).rows;
      const byStation = (
        await db.query(
          `SELECT s.id,coalesce(s.name,'Parish church') AS name,s.kind,count(b.id)::int AS bookings,
             coalesce(sum(b.amount) FILTER (WHERE ${live} AND b.paid_on>=$1),0)::float AS collected,
             count(b.id) FILTER (WHERE b.status='booked')::int AS due_count
           FROM (SELECT NULL::uuid AS id,NULL::text AS name,NULL::text AS kind,-1 AS sort_order UNION ALL SELECT id,name,kind,sort_order FROM parish_stations WHERE status='active') s
           LEFT JOIN bookings b ON b.station_id IS NOT DISTINCT FROM s.id
           GROUP BY s.id,s.name,s.kind,s.sort_order ORDER BY s.sort_order,s.name`,
          [fyStart],
        )
      ).rows;
      const trend = (
        await db.query(
          `SELECT to_char(m,'YYYY-MM') AS month,coalesce(sum(b.amount),0)::float AS collected,count(b.id)::int AS receipts
           FROM generate_series(date_trunc('month',$1::date)-interval '5 months',date_trunc('month',$1::date),interval '1 month') m
           LEFT JOIN bookings b ON b.receipt_no IS NOT NULL AND b.status<>'cancelled' AND date_trunc('month',b.paid_on)=m ${sw}
           WHERE $2::date IS NOT NULL AND $3::date IS NOT NULL
           GROUP BY m ORDER BY m`,
          args,
        )
      ).rows;
      return { totals, upcoming, recent, by_type: byType, by_station: byStation, trend, today: d, financial_year: financialYear(d) };
    }),
  );
});
/** Other bookings for the same service (several intentions can be offered in one Mass). */
router.get("/bookings/check", async (req, res) => {
  const tenant = need(req, "bookings.view");
  const q = z.object({ type_id: uuid, service_date: isoDate, service_time: time, station_id: optUuid, exclude: optUuid }).parse(req.query);
  res.json(
    await scoped(tenant, async (db) => {
      const rows = (
        await db.query(
          `SELECT b.booking_no,b.devotee_name,b.service_time FROM bookings b JOIN booking_types t ON t.id=b.type_id
           WHERE b.status<>'cancelled' AND b.service_date=$1 AND b.station_id IS NOT DISTINCT FROM $2 AND b.id IS DISTINCT FROM $5
             AND t.category=(SELECT category FROM booking_types WHERE id=$3) AND ($4::text IS NULL OR b.service_time IS NULL OR b.service_time=$4)
           ORDER BY b.service_time NULLS LAST LIMIT 20`,
          [q.service_date, q.station_id, q.type_id, q.service_time, q.exclude],
        )
      ).rows;
      return { count: rows.length, items: rows };
    }),
  );
});
router.get("/bookings/:id", async (req, res) => {
  const tenant = need(req, "bookings.view");
  const id = uuid.parse(req.params.id);
  res.json(
    await scoped(tenant, async (db) => {
      const row = await getBooking(db, id);
      const history = (
        await db.query(
          "SELECT a.action,a.created_at,a.detail,u.name AS actor FROM audit_events a LEFT JOIN users u ON u.id=a.actor_id WHERE a.resource='booking' AND a.resource_id=$1 ORDER BY a.created_at",
          [id],
        )
      ).rows;
      return { ...row, history, printer: await resolvePrinter(db, tenant, row.station_id) };
    }),
  );
});
router.post("/bookings", async (req, res) => {
  const tenant = need(req, "bookings.manage");
  const v = bookingInput.parse(req.body);
  const pay = req.body?.pay_now ? paymentInput.parse(req.body.pay_now) : null;
  res.status(201).json(
    await scoped(tenant, async (db) => {
      const { type, details } = await checkBooking(db, v);
      const d = today();
      if (pay) {
        if (pay.amount !== undefined) v.amount = pay.amount;
        if (!(v.amount > 0)) fail(400, "Enter the amount received before issuing a receipt.");
        if (pay.paid_on && pay.paid_on > d) fail(400, "The payment date cannot be in the future.");
      }
      const bookingNo = await nextNumber(db, tenant, "BK", d);
      let row = (
        await db.query(
          `INSERT INTO bookings(tenant_id,booking_no,type_id,station_id,person_id,devotee_name,phone,address,details,service_date,service_time,quantity,amount,notes,created_by,updated_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15) RETURNING *`,
          [tenant, bookingNo, type.id, v.station_id, v.person_id, v.devotee_name, v.phone, v.address, JSON.stringify(details), v.service_date, v.service_time, v.quantity, v.amount, v.notes, req.user.id],
        )
      ).rows[0];
      await audit(db, req.user, "booking.create", "booking", row.id, req.requestId, { booking_no: bookingNo, type: type.name, amount: v.amount });
      if (pay) row = await receive(db, req, tenant, row, pay);
      return getBooking(db, row.id);
    }),
  );
});
async function receive(db: DB, req: Request, tenant: string, row: Record<string, any>, pay: z.infer<typeof paymentInput>) {
  const paidOn = pay.paid_on || today();
  if (paidOn > today()) fail(400, "The payment date cannot be in the future.");
  const amount = pay.amount !== undefined ? pay.amount : Number(row.amount);
  if (!(amount > 0)) fail(400, "Enter the amount received before issuing a receipt.");
  if (["cheque", "bank_transfer", "upi", "card"].includes(pay.payment_mode) && !pay.payment_ref)
    fail(400, pay.payment_mode === "cheque" ? "Enter the cheque / DD number." : "Enter the transaction reference.");
  const receiptNo = await nextNumber(db, tenant, "RC", paidOn);
  const out = (
    await db.query(
      `UPDATE bookings SET status='paid',receipt_no=$2,amount=$3,payment_mode=$4,payment_ref=$5,paid_on=$6,paid_at=now(),received_by=$7,received_by_name=$8,updated_by=$7,updated_at=now()
       WHERE id=$1 AND status='booked' RETURNING *`,
      [row.id, receiptNo, amount, pay.payment_mode, pay.payment_ref, paidOn, req.user.id, req.user.name || req.user.email],
    )
  ).rows[0];
  if (!out) fail(409, "This booking is no longer awaiting payment.");
  await audit(db, req.user, "booking.paid", "booking", row.id, req.requestId, { receipt_no: receiptNo, amount, mode: pay.payment_mode });
  return out;
}
router.post("/bookings/:id/pay", async (req, res) => {
  const tenant = need(req, "bookings.manage");
  const pay = paymentInput.parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const row = await getBooking(db, uuid.parse(req.params.id), true);
      if (row.status !== "booked") fail(409, row.status === "paid" ? "This booking is already paid." : "A cancelled booking cannot be paid.");
      await receive(db, req, tenant, row, pay);
      return getBooking(db, row.id);
    }),
  );
});
router.patch("/bookings/:id", async (req, res) => {
  const tenant = need(req, "bookings.manage");
  const v = bookingInput.parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const row = await getBooking(db, uuid.parse(req.params.id), true);
      if (row.status === "cancelled") fail(409, "A cancelled booking cannot be changed.");
      if (row.receipt_no && (v.type_id !== row.type_id || Math.abs(v.amount - Number(row.amount)) > 0.001))
        fail(409, "The receipt has been issued: the amount and booking type cannot be changed. Cancel and book again if they were wrong.");
      const { details } = await checkBooking(db, v, row);
      await db.query(
        `UPDATE bookings SET type_id=$2,station_id=$3,person_id=$4,devotee_name=$5,phone=$6,address=$7,details=$8,service_date=$9,service_time=$10,quantity=$11,amount=$12,notes=$13,updated_by=$14,updated_at=now() WHERE id=$1`,
        [row.id, v.type_id, v.station_id, v.person_id, v.devotee_name, v.phone, v.address, JSON.stringify(details), v.service_date, v.service_time, v.quantity, row.receipt_no ? row.amount : v.amount, v.notes, req.user.id],
      );
      const changed = (["devotee_name", "service_date", "service_time", "amount", "station_id", "type_id"] as const).filter((k) => String(row[k] ?? "") !== String((v as any)[k] ?? ""));
      await audit(db, req.user, "booking.update", "booking", row.id, req.requestId, { changed });
      return getBooking(db, row.id);
    }),
  );
});
router.post("/bookings/:id/cancel", async (req, res) => {
  const tenant = need(req, "bookings.cancel");
  const { reason } = z.object({ reason: z.string().trim().min(3, "Give the reason for cancelling (at least 3 characters).").max(500) }).parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const row = await getBooking(db, uuid.parse(req.params.id), true);
      if (row.status === "cancelled") fail(409, "This booking is already cancelled.");
      await db.query("UPDATE bookings SET status='cancelled',cancel_reason=$2,cancelled_at=now(),cancelled_by=$3,updated_by=$3,updated_at=now() WHERE id=$1", [row.id, reason, req.user.id]);
      await audit(db, req.user, "booking.cancel", "booking", row.id, req.requestId, { reason, receipt_no: row.receipt_no, amount: row.amount });
      return getBooking(db, row.id);
    }),
  );
});
router.post("/bookings/:id/complete", async (req, res) => {
  const tenant = need(req, "bookings.manage");
  const { completed_on } = z.object({ completed_on: optDate }).parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const row = await getBooking(db, uuid.parse(req.params.id), true);
      if (row.status === "cancelled") fail(409, "A cancelled booking cannot be marked as offered.");
      if (completed_on && completed_on > today()) fail(400, "That date is in the future.");
      await db.query("UPDATE bookings SET completed_on=$2,updated_by=$3,updated_at=now() WHERE id=$1", [row.id, completed_on, req.user.id]);
      await audit(db, req.user, "booking.update", "booking", row.id, req.requestId, { completed_on });
      return getBooking(db, row.id);
    }),
  );
});

async function letterhead(tenant: string) {
  const t = (
    await pool.query(
      "SELECT t.name,t.address,t.phone,t.email,a.name AS archdiocese,f.name AS forane FROM tenants t LEFT JOIN archdioceses a ON a.id=t.archdiocese_id LEFT JOIN foranes f ON f.id=t.forane_id WHERE t.id=$1",
      [tenant],
    )
  ).rows[0];
  return { name: t?.name || "Parish", address: t?.address || "", phone: t?.phone || "", email: t?.email || "", org: [t?.archdiocese, t?.forane ? `${t.forane} Forane` : ""].filter(Boolean).join(" · ") };
}
const profileOf = (p: Record<string, any>): ReceiptProfile => ({
  name: p.name,
  paper: (paperKeys.includes(p.paper) ? p.paper : "a5") as PaperFormat,
  copies: Number(p.copies) || 1,
  show_logo: p.show_logo !== false,
  header_note: p.header_note || "",
  footer_note: p.footer_note || "",
});
/** Receipt (paid) or booking slip (unpaid) in the printer's format. ?print=1 records a printed copy. */
router.get("/bookings/:id/pdf", async (req, res) => {
  const tenant = need(req, "bookings.view");
  const id = uuid.parse(req.params.id);
  const printing = req.query.print === "1" && allowed(req.user, "bookings.manage");
  const { row, printer, count } = await scoped(tenant, async (db) => {
    const row = await getBooking(db, id, printing);
    let count = row.print_count;
    if (printing) {
      count = (await db.query("UPDATE bookings SET print_count=print_count+1,last_printed_at=now() WHERE id=$1 RETURNING print_count", [id])).rows[0].print_count;
      await audit(db, req.user, "booking.print", "booking", id, req.requestId, { copy: count, receipt_no: row.receipt_no });
    }
    return { row, printer: await resolvePrinter(db, tenant, row.station_id), count };
  });
  const data: ReceiptData = {
    parish: await letterhead(tenant),
    station: row.station_name,
    type_name: row.type_name,
    receipt_title: row.receipt_title,
    booking_no: row.booking_no,
    receipt_no: row.receipt_no,
    booked_on: row.created_at,
    devotee_name: row.devotee_name,
    membership_no: row.membership_no,
    phone: row.phone,
    address: row.address,
    details: row.details || {},
    fields: row.fields || [],
    service_date: row.service_date,
    service_time: row.service_time,
    quantity: row.quantity,
    amount: Number(row.amount),
    status: row.status,
    payment_mode: row.payment_mode,
    payment_ref: row.payment_ref,
    paid_on: row.paid_on,
    received_by_name: row.received_by_name,
    cancel_reason: row.cancel_reason,
    completed_on: row.completed_on,
    duplicate: printing ? count > 1 : row.print_count > 0,
    print_no: printing ? count : row.print_count + 1,
    printed_by: req.user.name || req.user.email,
  };
  const doc = receiptPdf(data, profileOf(printer));
  const file = (row.receipt_no || row.booking_no).replace(/[^A-Za-z0-9-]+/g, "-");
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", `${req.query.download === "1" ? "attachment" : "inline"}; filename="${file}.pdf"`);
  doc.pipe(res);
  doc.end();
});

// ---------------------------------------------------------------- archdiocese and forane offices
function central(req: Request) {
  if (!centralRole(req.user.role) || req.user.tenant_id) fail(403, "Only the archdiocese and forane offices can see bookings across parishes.");
  if (!allowed(req.user, "bookings.view")) fail(403, "Your role does not permit this action.");
}
const centralFilters = (q: Request["query"]) =>
  z
    .object({
      archdiocese_id: optUuid,
      forane_id: optUuid,
      parish_id: optUuid,
      from: optDate,
      to: optDate,
      status: z.enum(["all", "booked", "paid", "cancelled"]).default("all"),
      category: z.union([z.enum(bookingCategories), z.literal("")]).optional().transform((v) => v || null),
      q: z.string().trim().max(120).default(""),
      page: z.coerce.number().int().min(1).max(10000).default(1),
    })
    .parse(q);
function centralWhere(f: ReturnType<typeof centralFilters>, req: Request, params: unknown[]) {
  const w: string[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    w.push(sql.replace(/\$\?/g, `$${params.length}`));
  };
  if (req.user.archdiocese_id) add("t.archdiocese_id=$?", req.user.archdiocese_id);
  else if (f.archdiocese_id) add("t.archdiocese_id=$?", f.archdiocese_id);
  if (req.user.forane_id) add("t.forane_id=$?", req.user.forane_id);
  else if (f.forane_id) add("t.forane_id=$?", f.forane_id);
  if (f.parish_id) add("b.tenant_id=$?", f.parish_id);
  if (f.category) add("bt.category=$?", f.category);
  if (f.status !== "all") add("b.status=$?", f.status);
  if (f.from) add(`(b.created_at AT TIME ZONE '${zone()}')::date >= $?::date`, f.from);
  if (f.to) add(`(b.created_at AT TIME ZONE '${zone()}')::date <= $?::date`, f.to);
  if (f.q) add("(b.devotee_name ILIKE $? OR b.booking_no ILIKE $? OR coalesce(b.receipt_no,'') ILIKE $? OR t.name ILIKE $?)", `%${f.q.replace(/[%_\\]/g, (c) => "\\" + c)}%`);
  return w.length ? `WHERE ${w.join(" AND ")}` : "";
}
const centralFrom = `FROM bookings b JOIN tenants t ON t.id=b.tenant_id JOIN booking_types bt ON bt.id=b.type_id
  LEFT JOIN foranes f ON f.id=t.forane_id LEFT JOIN parish_stations s ON s.id=b.station_id`;
const liveSql = "b.receipt_no IS NOT NULL AND b.status<>'cancelled'";
router.get("/central/bookings", async (req, res) => {
  central(req);
  const f = centralFilters(req.query);
  res.json(
    await officeScoped(req.user, async (db) => {
      const params: unknown[] = [];
      const w = centralWhere(f, req, params);
      const totals = (
        await db.query(
          `SELECT count(*)::int AS count,count(*) FILTER (WHERE ${liveSql})::int AS receipts,coalesce(sum(b.amount) FILTER (WHERE ${liveSql}),0)::float AS collected,
             count(*) FILTER (WHERE b.status='booked')::int AS due_count,coalesce(sum(b.amount) FILTER (WHERE b.status='booked'),0)::float AS due,
             count(*) FILTER (WHERE b.status='cancelled')::int AS cancelled,count(DISTINCT b.tenant_id)::int AS parishes
           ${centralFrom} ${w}`,
          params,
        )
      ).rows[0];
      const byParish = (
        await db.query(
          `SELECT t.id,t.name,t.code,f.name AS forane,count(*)::int AS bookings,count(*) FILTER (WHERE ${liveSql})::int AS receipts,
             coalesce(sum(b.amount) FILTER (WHERE ${liveSql}),0)::float AS collected,
             count(*) FILTER (WHERE b.status='booked')::int AS due_count,coalesce(sum(b.amount) FILTER (WHERE b.status='booked'),0)::float AS due,
             max(b.created_at) AS last_booking
           ${centralFrom} ${w} GROUP BY t.id,t.name,t.code,f.name ORDER BY collected DESC,t.name LIMIT 500`,
          params,
        )
      ).rows;
      const byStation = (
        await db.query(
          `SELECT b.tenant_id AS parish_id,s.id,coalesce(s.name,'Parish church') AS name,s.kind,count(*)::int AS bookings,
             coalesce(sum(b.amount) FILTER (WHERE ${liveSql}),0)::float AS collected,count(*) FILTER (WHERE b.status='booked')::int AS due_count
           ${centralFrom} ${w} GROUP BY b.tenant_id,s.id,s.name,s.kind ORDER BY s.name NULLS FIRST`,
          params,
        )
      ).rows;
      const byCategory = (
        await db.query(
          `SELECT bt.category,count(*)::int AS bookings,coalesce(sum(b.amount) FILTER (WHERE ${liveSql}),0)::float AS collected
           ${centralFrom} ${w} GROUP BY bt.category ORDER BY collected DESC,bookings DESC`,
          params,
        )
      ).rows.map((r) => ({ ...r, label: categoryLabels[r.category as keyof typeof categoryLabels] || r.category }));
      const recent = (
        await db.query(
          `SELECT b.id,b.booking_no,b.receipt_no,b.devotee_name,b.amount::float AS amount,b.status,b.created_at,b.paid_on,b.service_date,b.payment_mode,
             bt.name AS type_name,bt.category,t.id AS parish_id,t.name AS parish,f.name AS forane,s.name AS station
           ${centralFrom} ${w} ORDER BY b.created_at DESC LIMIT 25 OFFSET ${(f.page - 1) * 25}`,
          params,
        )
      ).rows;
      return { totals, by_parish: byParish, by_station: byStation, by_category: byCategory, recent, page: f.page, pages: Math.max(1, Math.ceil(totals.count / 25)), today: today() };
    }),
  );
});

// ---------------------------------------------------------------- receipt printers (super administrator)
function superAdmin(req: Request) {
  // The Overseer may look at printer settings; only the super administrator changes them.
  if (req.method === "GET" && req.user.role === "overseer" && !req.user.tenant_id) return;
  if (req.user.role !== "platform_admin" || req.user.tenant_id || !allowed(req.user, "printers.manage"))
    fail(403, "Only the super administrator chooses receipt printers.");
}
const profileInput = z.object({
  name: z.string().trim().min(1).max(120),
  device: z.string().trim().max(200).default(""),
  paper: z.enum(paperKeys as [PaperFormat, ...PaperFormat[]]),
  copies: z.coerce.number().int().min(1).max(3).default(1),
  auto_print: z.boolean().default(true),
  show_logo: z.boolean().default(true),
  header_note: z.string().trim().max(200).default(""),
  footer_note: z.string().trim().max(300).default(""),
  is_default: z.boolean().default(false),
  notes: z.string().trim().max(1000).default(""),
});
async function logCentral(req: Request, action: string, id: string) {
  await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [req.user.id, `${action}:${id}`, req.requestId]);
}
router.get("/printers", async (req, res) => {
  superAdmin(req);
  res.json(
    await officeScoped(req.user, async (db) => {
      const profiles = (
        await db.query("SELECT p.*,(SELECT count(*)::int FROM printer_assignments a WHERE a.profile_id=p.id) AS assigned FROM printer_profiles p ORDER BY p.is_default DESC,p.name")
      ).rows;
      const assignments = (
        await db.query(
          `SELECT a.id,a.scope,a.profile_id,a.assigned_at,p.name AS profile,
             coalesce(ar.name,f.name,t.name,s.name) AS target,a.archdiocese_id,a.forane_id,coalesce(a.tenant_id,s.tenant_id) AS parish_id,a.station_id,
             st.name AS station_parish
           FROM printer_assignments a JOIN printer_profiles p ON p.id=a.profile_id
           LEFT JOIN archdioceses ar ON ar.id=a.archdiocese_id LEFT JOIN foranes f ON f.id=a.forane_id
           LEFT JOIN tenants t ON t.id=a.tenant_id LEFT JOIN parish_stations s ON s.id=a.station_id LEFT JOIN tenants st ON st.id=s.tenant_id
           ORDER BY array_position(ARRAY['archdiocese','forane','parish','station'],a.scope),target`,
        )
      ).rows;
      const archdioceses = (await db.query("SELECT id,name FROM archdioceses ORDER BY name")).rows;
      const foranes = (await db.query("SELECT id,name,archdiocese_id FROM foranes WHERE status='active' ORDER BY name")).rows;
      return { profiles, assignments, archdioceses, foranes };
    }),
  );
});
/** Parishes and their sub-parishes, each with the printer that currently applies. */
router.get("/printers/parishes", async (req, res) => {
  superAdmin(req);
  const q = z.object({ q: z.string().trim().max(120).default(""), forane_id: optUuid, archdiocese_id: optUuid }).parse(req.query);
  res.json(
    await officeScoped(req.user, async (db) => {
      const parishes = (
        await db.query(
          `SELECT t.id,t.name,t.code,t.forane_id,t.archdiocese_id,f.name AS forane FROM tenants t LEFT JOIN foranes f ON f.id=t.forane_id
           WHERE t.status<>'archived' AND ($1='' OR t.name ILIKE $2 OR t.code ILIKE $2) AND ($3::uuid IS NULL OR t.forane_id=$3) AND ($4::uuid IS NULL OR t.archdiocese_id=$4)
           ORDER BY t.name LIMIT 40`,
          [q.q, `%${q.q.replace(/[%_\\]/g, (c) => "\\" + c)}%`, q.forane_id, q.archdiocese_id],
        )
      ).rows;
      const ids = parishes.map((p) => p.id);
      const stations = ids.length
        ? (await db.query("SELECT id,tenant_id,name,kind,status FROM parish_stations WHERE tenant_id=ANY($1) ORDER BY sort_order,name", [ids])).rows
        : [];
      const out = [];
      for (const p of parishes) {
        const printer = await resolvePrinter(db, p.id);
        const own = stations.filter((s) => s.tenant_id === p.id);
        const st = [];
        for (const s of own) {
          const sp = await resolvePrinter(db, p.id, s.id);
          st.push({ ...s, printer: { id: sp.id, name: sp.name, paper: sp.paper, source: sp.source } });
        }
        out.push({ ...p, printer: { id: printer.id, name: printer.name, paper: printer.paper, source: printer.source }, stations: st });
      }
      return { items: out };
    }),
  );
});
async function saveProfile(req: Request, id?: string) {
  superAdmin(req);
  const v = profileInput.parse(req.body);
  return officeScoped(req.user, async (db) => {
    if (v.is_default) await db.query("UPDATE printer_profiles SET is_default=false WHERE is_default AND id IS DISTINCT FROM $1", [id || null]);
    const cols = Object.keys(v) as (keyof typeof v)[];
    const vals = cols.map((k) => v[k]);
    const row = id
      ? (await db.query(`UPDATE printer_profiles SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1 RETURNING *`, [id, ...vals])).rows[0]
      : (await db.query(`INSERT INTO printer_profiles(${cols.join(",")}) VALUES(${cols.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`, vals)).rows[0];
    if (!row) fail(404, "Printer not found.");
    if (!v.is_default && !(await db.query("SELECT 1 FROM printer_profiles WHERE is_default")).rowCount)
      await db.query("UPDATE printer_profiles SET is_default=true WHERE id=$1", [row.id]);
    await logCentral(req, id ? "printer.update" : "printer.create", row.id);
    return row;
  });
}
router.post("/printers", async (req, res) => res.status(201).json(await saveProfile(req)));
router.patch("/printers/:id", async (req, res) => res.json(await saveProfile(req, uuid.parse(req.params.id))));
router.delete("/printers/:id", async (req, res) => {
  superAdmin(req);
  const id = uuid.parse(req.params.id);
  res.json(
    await officeScoped(req.user, async (db) => {
      const row = (await db.query("SELECT * FROM printer_profiles WHERE id=$1", [id])).rows[0];
      if (!row) fail(404, "Printer not found.");
      if (row.is_default) fail(409, "This is the system default printer. Make another printer the default first.");
      await db.query("DELETE FROM printer_profiles WHERE id=$1", [id]);
      await logCentral(req, "printer.delete", id);
      return { ok: true };
    }),
  );
});
router.put("/printers/assignments", async (req, res) => {
  superAdmin(req);
  const v = z.object({ scope: z.enum(printerScopes), target_id: uuid, profile_id: optUuid }).parse(req.body);
  res.json(
    await officeScoped(req.user, async (db) => {
      const target = {
        archdiocese: "SELECT 1 FROM archdioceses WHERE id=$1",
        forane: "SELECT 1 FROM foranes WHERE id=$1",
        parish: "SELECT 1 FROM tenants WHERE id=$1",
        station: "SELECT 1 FROM parish_stations WHERE id=$1",
      }[v.scope];
      if (!(await db.query(target, [v.target_id])).rowCount) fail(404, "That place was not found.");
      const col = { archdiocese: "archdiocese_id", forane: "forane_id", parish: "tenant_id", station: "station_id" }[v.scope];
      await db.query(`DELETE FROM printer_assignments WHERE scope=$1 AND ${col}=$2`, [v.scope, v.target_id]);
      if (v.profile_id) {
        if (!(await db.query("SELECT 1 FROM printer_profiles WHERE id=$1", [v.profile_id])).rowCount) fail(404, "Printer not found.");
        await db.query(`INSERT INTO printer_assignments(scope,${col},profile_id,assigned_by) VALUES($1,$2,$3,$4)`, [v.scope, v.target_id, v.profile_id, req.user.id]);
      }
      await logCentral(req, v.profile_id ? "printer.assign" : "printer.unassign", v.target_id);
      return { ok: true };
    }),
  );
});
/** Sample receipt for checking a printer's paper size and alignment. */
router.get("/printers/:id/sample", async (req, res) => {
  superAdmin(req);
  const id = uuid.parse(req.params.id);
  const p = await officeScoped(req.user, async (db) => (await db.query("SELECT * FROM printer_profiles WHERE id=$1", [id])).rows[0]);
  if (!p) fail(404, "Printer not found.");
  const paid = req.query.kind !== "slip";
  const d = today();
  const doc = receiptPdf(
    {
      parish: { name: "Our Lady of Lourdes Metropolitan Cathedral (sample receipt)", address: "East Fort, Thrissur, Kerala 680 005", phone: "0487 2333995", org: "Archeparchy of Thrissur · Thrissur Cathedral Forane" },
      station: req.query.station === "1" ? "Underground Shrine (Crypt)" : null,
      type_name: "Holy Mass intention",
      receipt_title: "Holy Mass Intention",
      booking_no: `BK/${financialYear(d)}/00042`,
      receipt_no: paid ? `RC/${financialYear(d)}/00037` : null,
      booked_on: d,
      devotee_name: "Thomas Varghese Kalathil",
      membership_no: "LC-1024",
      phone: "98470 00000",
      address: "Kalathil House, Ward 4",
      details: { intention: "Thanksgiving for the family and in memory of late Mariamma Thomas", occasion: "Wedding anniversary", celebrant: "" },
      fields: ["intention", "occasion", "celebrant"],
      service_date: d,
      service_time: "06:30",
      quantity: 1,
      amount: 1500,
      status: paid ? "paid" : "booked",
      payment_mode: paid ? "upi" : null,
      payment_ref: paid ? "UPI 412345678901" : "",
      paid_on: paid ? d : null,
      received_by_name: "Parish office",
      duplicate: false,
      print_no: 1,
      printed_by: req.user.name || "Super administrator",
    },
    profileOf(p),
  );
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", 'inline; filename="sample-receipt.pdf"');
  doc.pipe(res);
  doc.end();
});

export default router;
