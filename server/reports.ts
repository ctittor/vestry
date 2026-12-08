import { Router, type Request } from "express";
import { z } from "zod";
import PDFDocument from "pdfkit";
import { pool, scoped, audit, type DB } from "./db.js";
import { officeScoped } from "./hierarchy.js";
import { allowed, centralRole, superRole } from "./security.js";
import { moduleEnabled, type Policy } from "../shared/access.js";
import { buildXlsx, type XlsxColumn } from "./xlsx.js";
import { financialYear, paymentModeLabels, categoryLabels, detailFields, type DetailField } from "../shared/bookings.js";
import { today as bookingToday, ensureTypes } from "./bookings.js";

/*
 * Report centre. Every report is defined once and can be viewed on screen or downloaded as Excel or PDF.
 *  - parish reports run inside the parish's RLS scope (a unit president automatically sees only their unit),
 *  - each report also requires its module to be switched on by the archdiocese,
 *  - reports with personal data (personal: true) need members.export and a purpose, which is audited,
 *  - central reports cover the parishes in the administrator's archdiocese / forane.
 */
const router = Router();
type Column = XlsxColumn & { align?: "left" | "right" };
type Param = { key: string; label: string; kind: "year" | "select"; options?: { value: string; label: string }[]; required?: boolean; empty?: string };
type Result = { columns?: Column[]; rows: Record<string, unknown>[]; summary?: { label: string; value: string | number }[]; note?: string };
type Report = {
  key: string;
  title: string;
  description: string;
  group: "Registers" | "Members" | "Certificates" | "Archive" | "Clergy & calendar" | "Trustees & staff" | "Bookings & receipts" | "Catechism" | "Oversight" | "Archdiocese";
  scope: "parish" | "central";
  module: string; // module switch that must be on (parish reports)
  needsReportsModule?: boolean;
  permission?: string;
  personal?: boolean;
  columns: Column[];
  params?: (db: DB) => Promise<Param[]>;
  run: (db: DB, req: Request, p: Record<string, string>) => Promise<Result>;
};
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
const yearParam = async (db: DB, sql: string): Promise<Param> => ({
  key: "year",
  label: "Year",
  kind: "year",
  options: (await db.query(sql)).rows.filter((r) => r.y).map((r) => ({ value: String(r.y), label: String(r.y) })),
});
const yearOf = (p: Record<string, string>) => (/^\d{4}$/.test(p.year || "") ? Number(p.year) : null);
const kindLabels = async (db: DB) =>
  Object.fromEntries(
    (await db.query("SELECT DISTINCT ON (kind) kind,label FROM register_schemas ORDER BY kind,version DESC")).rows.map((r) => [r.kind, r.label]),
  ) as Record<string, string>;
const statuses = ["draft", "submitted", "approved", "corrected", "rejected", "void"];
const title = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const total = (rows: Record<string, unknown>[], key: string) => rows.reduce((t, r) => t + Number(r[key] || 0), 0);

// ---- Bookings & receipts helpers
const zone = () => process.env.REPORT_TIMEZONE || "Asia/Kolkata";
const rupees = (n: number) => "Rs. " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function monthParam(): Param {
  const d = bookingToday();
  let y = Number(d.slice(0, 4)),
    m = Number(d.slice(5, 7));
  const options = [];
  for (let i = 0; i < 24; i++) {
    options.push({ value: `${y}-${String(m).padStart(2, "0")}`, label: `${monthNames[m - 1]} ${y}` });
    if (--m === 0) {
      m = 12;
      y--;
    }
  }
  return { key: "month", label: "Month", kind: "select", empty: "This month", options: options.slice(1) };
}
function monthRange(month?: string) {
  const v = /^\d{4}-\d{2}$/.test(month || "") ? month! : bookingToday().slice(0, 7);
  const [y, m] = v.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${v}-01`, `${v}-${String(last).padStart(2, "0")}`];
}
function fyOptions(current: string): Param {
  const start = Number(current.slice(0, 4));
  const options = [];
  for (let y = start - 1; y >= start - 6; y--) options.push({ value: `${y}-${String((y + 1) % 100).padStart(2, "0")}`, label: `${y}-${String((y + 1) % 100).padStart(2, "0")}` });
  return { key: "year", label: "Financial year", kind: "select", empty: `This year (${current})`, options };
}
async function fyParam(_db: DB) {
  return fyOptions(financialYear(bookingToday()));
}
function fyRange(fy?: string) {
  const v = /^\d{4}-\d{2}$/.test(fy || "") ? fy! : financialYear(bookingToday());
  const y = Number(v.slice(0, 4));
  return [`${y}-04-01`, `${y + 1}-03-31`];
}
async function stationParam(db: DB): Promise<Param> {
  const stations = (await db.query("SELECT id,name FROM parish_stations ORDER BY sort_order,name")).rows;
  return { key: "station", label: "Church", kind: "select", empty: "Whole parish", options: [{ value: "main", label: "Parish church" }, ...stations.map((s) => ({ value: s.id, label: s.name }))] };
}
const stationOk = (p: Record<string, string>) => p.station === "main" || /^[0-9a-f-]{36}$/i.test(p.station || "");
const stationSql = (p: Record<string, string>, n: number) => (!stationOk(p) ? "" : p.station === "main" ? "AND b.station_id IS NULL" : `AND b.station_id=$${n}::uuid`);
const stationArgs = (p: Record<string, string>, args: unknown[]) => (stationOk(p) && p.station !== "main" ? [...args, p.station] : args);
function detailText(details: Record<string, string> | null, fields: string[]) {
  return (fields || [])
    .filter((k) => details?.[k])
    .map((k) => `${detailFields[k as DetailField]?.label || k}: ${details![k]}`)
    .join("; ");
}
function timeText(t?: string | null) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const reports: Report[] = [
  {
    key: "register-coverage",
    title: "Register coverage by status",
    description: "How many entries each register holds, by workflow status.",
    group: "Registers",
    scope: "parish",
    module: "registers",
    needsReportsModule: true,
    permission: "reports.view",
    columns: [],
    async run(db) {
      const rows = (
        await db.query(
          `SELECT s.kind,${statuses.map((st) => `count(*) FILTER (WHERE e.status='${st}')::int AS ${st}`).join(",")},count(*)::int AS total
           FROM entries e JOIN register_schemas s ON s.id=e.schema_id GROUP BY s.kind ORDER BY s.kind`,
        )
      ).rows;
      const labels = await kindLabels(db);
      const out = rows.map((r) => ({ ...r, register: labels[r.kind] || title(r.kind) }));
      return {
        columns: [{ key: "register", label: "Register" }, ...statuses.map((s) => ({ key: s, label: title(s), type: "number" as const })), { key: "total", label: "Total", type: "number" as const }],
        rows: out,
        summary: [
          { label: "Total entries", value: total(out, "total") },
          { label: "Awaiting approval", value: total(out, "submitted") },
        ],
      };
    },
  },
  {
    key: "sacraments-by-year",
    title: "Sacraments and ceremonies by year",
    description: "Annual statistics of baptisms, confirmations, First Holy Communions, marriages, deaths and burials (approved entries).",
    group: "Registers",
    scope: "parish",
    module: "registers",
    needsReportsModule: true,
    permission: "reports.view",
    columns: [],
    async run(db) {
      const labels = await kindLabels(db);
      const kinds = Object.keys(labels);
      const rows = (
        await db.query(
          `SELECT e.event_year AS year,${kinds.map((k, i) => `count(*) FILTER (WHERE s.kind=$${i + 1})::int AS k${i}`).join(",") || "0 AS none"},count(*)::int AS total
           FROM entries e JOIN register_schemas s ON s.id=e.schema_id
           WHERE e.status IN ('approved','corrected') AND e.event_year IS NOT NULL GROUP BY e.event_year ORDER BY e.event_year DESC`,
          kinds,
        )
      ).rows;
      return {
        columns: [{ key: "year", label: "Year" }, ...kinds.map((k, i) => ({ key: `k${i}`, label: labels[k], type: "number" as const })), { key: "total", label: "Total", type: "number" as const }],
        rows,
        summary: [{ label: "Years covered", value: rows.length }, { label: "Approved entries", value: total(rows, "total") }],
      };
    },
  },
  {
    key: "register-entries",
    title: "Register entries list",
    description: "Entries of one register for a year — for annual returns and checking against the books.",
    group: "Registers",
    scope: "parish",
    module: "registers",
    needsReportsModule: true,
    permission: "reports.view",
    columns: [
      { key: "entry_no", label: "Entry no." },
      { key: "subject_name", label: "Name" },
      { key: "event_date", label: "Date", type: "date" },
      { key: "officiant", label: "Officiant" },
      { key: "place", label: "Place" },
      { key: "book", label: "Book · page · row" },
      { key: "status", label: "Status" },
    ],
    async params(db) {
      const labels = await kindLabels(db);
      return [
        { key: "kind", label: "Register", kind: "select", required: true, options: Object.entries(labels).map(([value, label]) => ({ value, label })) },
        await yearParam(db, "SELECT DISTINCT event_year AS y FROM entries ORDER BY 1 DESC"),
      ];
    },
    async run(db, _req, p) {
      if (!p.kind) fail(400, "Choose a register.");
      const rows = (
        await db.query(
          `SELECT e.entry_no,e.subject_name,e.event_date,coalesce(c.title||' '||c.name,e.minister) AS officiant,e.place,
             concat_ws(' · ',v.title,e.source_page,e.source_row) AS book,initcap(e.status) AS status
           FROM entries e JOIN register_schemas s ON s.id=e.schema_id LEFT JOIN parish_clergy c ON c.id=e.officiant_id
           LEFT JOIN assets a ON a.id=e.source_id LEFT JOIN volumes v ON v.id=a.volume_id
           WHERE s.kind=$1 AND ($2::text IS NULL OR e.event_year=$2) ORDER BY e.event_date NULLS LAST,e.entry_no LIMIT 5000`,
          [p.kind, yearOf(p) ? String(yearOf(p)) : null],
        )
      ).rows;
      return { rows, summary: [{ label: "Entries", value: rows.length }] };
    },
  },
  {
    key: "households-by-unit",
    title: "Households and members by unit",
    description: "Family units with households, members and pending reviews. Unit presidents see their own unit.",
    group: "Members",
    scope: "parish",
    module: "members",
    permission: "members.view",
    columns: [
      { key: "unit", label: "Unit" },
      { key: "households", label: "Households", type: "number" },
      { key: "members", label: "Members", type: "number" },
      { key: "active", label: "Active", type: "number" },
      { key: "male", label: "Male", type: "number" },
      { key: "female", label: "Female", type: "number" },
      { key: "deceased", label: "Deceased", type: "number" },
      { key: "pending", label: "Households pending review", type: "number" },
    ],
    async run(db) {
      const rows = (
        await db.query(
          `SELECT coalesce(u.name,'No unit assigned') AS unit,count(DISTINCT h.id)::int AS households,count(p.id)::int AS members,
             count(p.id) FILTER (WHERE p.status='active')::int AS active,count(p.id) FILTER (WHERE p.gender='male')::int AS male,
             count(p.id) FILTER (WHERE p.gender='female')::int AS female,count(p.id) FILTER (WHERE p.status='deceased')::int AS deceased,
             count(DISTINCT h.id) FILTER (WHERE h.status IN ('submitted','pending','draft'))::int AS pending
           FROM households h LEFT JOIN parish_units u ON u.id=h.unit_id LEFT JOIN persons p ON p.household_id=h.id
           GROUP BY u.name ORDER BY u.name NULLS LAST`,
        )
      ).rows;
      return {
        rows,
        summary: [
          { label: "Households", value: total(rows, "households") },
          { label: "Members", value: total(rows, "members") },
        ],
      };
    },
  },
  {
    key: "member-directory",
    title: "Member directory",
    description: "Every member with household, unit and contact details. Contains personal data — a purpose is required and recorded.",
    group: "Members",
    scope: "parish",
    module: "members",
    permission: "members.export",
    personal: true,
    columns: [
      { key: "membership_no", label: "Membership no." },
      { key: "name", label: "Name" },
      { key: "gender", label: "Gender" },
      { key: "birth_date", label: "Date of birth", type: "date" },
      { key: "relation", label: "Relation to head" },
      { key: "household", label: "Household" },
      { key: "unit", label: "Unit" },
      { key: "phone", label: "Phone" },
      { key: "status", label: "Status" },
    ],
    async run(db) {
      const rows = (
        await db.query(
          `SELECT p.membership_no,p.name,initcap(p.gender) AS gender,CASE WHEN p.date_precision='exact' THEN p.birth_date ELSE NULL END AS birth_date,
             initcap(p.relation_to_head) AS relation,h.name AS household,u.name AS unit,p.phone,initcap(p.status) AS status
           FROM persons p LEFT JOIN households h ON h.id=p.household_id LEFT JOIN parish_units u ON u.id=h.unit_id
           WHERE p.merged_into IS NULL ORDER BY u.name NULLS LAST,h.name NULLS LAST,p.name LIMIT 20000`,
        )
      ).rows;
      return { rows, summary: [{ label: "Members", value: rows.length }] };
    },
  },
  {
    key: "membership-movements",
    title: "Membership movements",
    description: "Members who joined, transferred in or out, became inactive or died.",
    group: "Members",
    scope: "parish",
    module: "members",
    needsReportsModule: true,
    permission: "reports.view",
    columns: [
      { key: "effective_date", label: "Date", type: "date" },
      { key: "name", label: "Member" },
      { key: "event", label: "Event" },
      { key: "previous_parish", label: "From parish" },
      { key: "next_parish", label: "To parish" },
      { key: "reason", label: "Reason" },
    ],
    params: async (db) => [await yearParam(db, "SELECT DISTINCT extract(year FROM coalesce(effective_date::date,created_at))::int AS y FROM membership_history ORDER BY 1 DESC")],
    async run(db, _req, p) {
      const rows = (
        await db.query(
          `SELECT coalesce(m.effective_date::text,m.created_at::date::text) AS effective_date,p.name,initcap(replace(m.event,'_',' ')) AS event,
             m.previous_parish,m.next_parish,m.reason
           FROM membership_history m JOIN persons p ON p.id=m.person_id
           WHERE ($1::int IS NULL OR extract(year FROM coalesce(m.effective_date::date,m.created_at))=$1) ORDER BY 1 DESC LIMIT 5000`,
          [yearOf(p)],
        )
      ).rows;
      return { rows, summary: [{ label: "Movements", value: rows.length }] };
    },
  },
  {
    key: "certificates-issued",
    title: "Certificates issued",
    description: "Every certificate issued with reference, purpose, signatory, corrections and revocations.",
    group: "Certificates",
    scope: "parish",
    module: "certificates",
    needsReportsModule: true,
    permission: "reports.view",
    columns: [
      { key: "reference", label: "Reference" },
      { key: "certificate", label: "Certificate" },
      { key: "name", label: "Name" },
      { key: "issued_on", label: "Issued on", type: "date" },
      { key: "purpose", label: "Purpose" },
      { key: "signatory", label: "Signed by" },
      { key: "issued_by", label: "Prepared by" },
      { key: "corrected", label: "Corrected" },
      { key: "state", label: "Status" },
    ],
    params: async (db) => [await yearParam(db, "SELECT DISTINCT extract(year FROM created_at)::int AS y FROM certificate_issues ORDER BY 1 DESC")],
    async run(db, _req, p) {
      const rows = (
        await db.query(
          `SELECT c.reference,initcap(replace(coalesce(c.kind,s.kind),'_',' ')) AS certificate,e.subject_name AS name,c.created_at::date::text AS issued_on,
             c.purpose,c.signatory,u.name AS issued_by,CASE WHEN c.corrected THEN 'Yes' ELSE 'No' END AS corrected,
             CASE WHEN c.revoked_at IS NOT NULL THEN 'Revoked' ELSE 'Valid' END AS state
           FROM certificate_issues c JOIN entries e ON e.id=c.entry_id JOIN register_schemas s ON s.id=e.schema_id LEFT JOIN users u ON u.id=c.issued_by
           WHERE ($1::int IS NULL OR extract(year FROM c.created_at)=$1) ORDER BY c.created_at DESC LIMIT 5000`,
          [yearOf(p)],
        )
      ).rows;
      return {
        rows,
        summary: [
          { label: "Certificates", value: rows.length },
          { label: "Revoked", value: rows.filter((r) => r.state === "Revoked").length },
          { label: "Issued with corrections", value: rows.filter((r) => r.corrected === "Yes").length },
        ],
      };
    },
  },
  {
    key: "archive-preservation",
    title: "Archive preservation",
    description: "Register books and volumes with condition, files preserved and storage used.",
    group: "Archive",
    scope: "parish",
    module: "archive",
    needsReportsModule: true,
    permission: "reports.view",
    columns: [
      { key: "title", label: "Volume" },
      { key: "kind", label: "Kind" },
      { key: "date_range", label: "Date range" },
      { key: "condition", label: "Condition" },
      { key: "custodian", label: "Custodian" },
      { key: "files", label: "Files", type: "number" },
      { key: "mb", label: "Size (MB)", type: "number" },
    ],
    async run(db) {
      const rows = (
        await db.query(
          `SELECT v.title,initcap(v.kind) AS kind,v.date_range,initcap(v.condition) AS condition,v.custodian,count(a.id)::int AS files,
             round(coalesce(sum(a.size_bytes),0)/1048576.0,2)::float AS mb
           FROM volumes v LEFT JOIN assets a ON a.volume_id=v.id GROUP BY v.id ORDER BY v.title`,
        )
      ).rows;
      return { rows, summary: [{ label: "Volumes", value: rows.length }, { label: "Files preserved", value: total(rows, "files") }] };
    },
  },
  {
    key: "digitisation-progress",
    title: "Digitisation progress",
    description: "Transcription (OCR) jobs by stage and register.",
    group: "Archive",
    scope: "parish",
    module: "digitisation",
    needsReportsModule: true,
    permission: "reports.view",
    columns: [
      { key: "register", label: "Register" },
      { key: "queued", label: "Waiting", type: "number" },
      { key: "review", label: "In review", type: "number" },
      { key: "imported", label: "Imported", type: "number" },
      { key: "failed", label: "Failed", type: "number" },
      { key: "total", label: "Total", type: "number" },
    ],
    async run(db) {
      const labels = await kindLabels(db);
      const rows = (
        await db.query(
          `SELECT s.kind,count(*) FILTER (WHERE j.status IN ('manual','queued','processing'))::int AS queued,
             count(*) FILTER (WHERE j.status IN ('review','reviewed'))::int AS review,count(*) FILTER (WHERE j.status='imported')::int AS imported,
             count(*) FILTER (WHERE j.status='failed')::int AS failed,count(*)::int AS total
           FROM ocr_jobs j JOIN register_schemas s ON s.id=j.schema_id GROUP BY s.kind ORDER BY s.kind`,
        )
      ).rows.map((r) => ({ ...r, register: labels[r.kind] || title(r.kind) }));
      const done = total(rows, "imported"), all = total(rows, "total");
      return { rows, summary: [{ label: "Jobs", value: all }, { label: "Completed", value: all ? `${Math.round((done / all) * 100)}%` : "—" }] };
    },
  },
  {
    key: "clergy-directory",
    title: "Parish clergy",
    description: "Priests and deacons who serve or have served the parish.",
    group: "Clergy & calendar",
    scope: "parish",
    module: "clergy",
    permission: "clergy.view",
    columns: [
      { key: "name", label: "Name" },
      { key: "role", label: "Role" },
      { key: "congregation", label: "Diocese / congregation" },
      { key: "phone", label: "Phone" },
      { key: "email", label: "Email" },
      { key: "start_date", label: "From", type: "date" },
      { key: "end_date", label: "Until", type: "date" },
      { key: "status", label: "Status" },
    ],
    async run(db) {
      const rows = (
        await db.query(
          `SELECT concat_ws(' ',title,name) AS name,initcap(replace(role,'_',' ')) AS role,congregation,phone,email,start_date,end_date,initcap(status) AS status
           FROM parish_clergy ORDER BY (status='current') DESC,(role='parish_priest') DESC,start_date DESC NULLS LAST,name`,
        )
      ).rows;
      return { rows, summary: [{ label: "Clergy listed", value: rows.length }] };
    },
  },
  {
    key: "parish-team",
    title: "Trustees, council and office staff",
    description: "Everyone serving the parish now: trustees, administrators, office staff, parish council and committees, with terms and contacts.",
    group: "Trustees & staff",
    scope: "parish",
    module: "team",
    permission: "team.view",
    columns: [
      { key: "group", label: "Group" },
      { key: "position", label: "Position" },
      { key: "name", label: "Name" },
      { key: "phone", label: "Phone" },
      { key: "email", label: "Email" },
      { key: "term_start", label: "Term from", type: "date" },
      { key: "term_end", label: "Term until", type: "date" },
    ],
    params: async () => [
      {
        key: "kind",
        label: "Status",
        kind: "select",
        empty: "Serving now",
        options: [
          { value: "former", label: "Former members" },
          { value: "all", label: "Current and former" },
        ],
      },
    ],
    async run(db, _req, p) {
      const status = p.kind === "former" || p.kind === "all" ? p.kind : "current";
      const rows = (
        await db.query(
          `SELECT CASE category WHEN 'trustee' THEN 'Trustees' WHEN 'administrator' THEN 'Administrators' WHEN 'office_staff' THEN 'Parish office staff'
             WHEN 'council' THEN 'Parish council' WHEN 'committee' THEN 'Committees & associations' ELSE 'Other' END AS "group",
             position,name,phone,email,term_start,term_end,status
           FROM parish_team WHERE ($1='all' OR status=$1)
           ORDER BY status,array_position(ARRAY['trustee','administrator','office_staff','council','committee','other'],category),sort_order,name`,
          [status],
        )
      ).rows;
      return {
        rows,
        summary: [
          { label: status === "current" ? "Serving now" : "People", value: rows.length },
          { label: "Trustees", value: rows.filter((r) => r.group === "Trustees").length },
        ],
      };
    },
  },
  // ---------------- Bookings & receipts (migration 022)
  {
    key: "collections-day-book",
    title: "Collections day book",
    description: "Every receipt issued in a month with the payment mode and reference, for the parish accounts (cancelled receipts are listed but not totalled).",
    group: "Bookings & receipts",
    scope: "parish",
    module: "bookings",
    permission: "bookings.view",
    columns: [
      { key: "paid_on", label: "Date", type: "date" },
      { key: "receipt_no", label: "Receipt no." },
      { key: "devotee_name", label: "Received from" },
      { key: "type_name", label: "Towards" },
      { key: "station", label: "Church / sub-parish" },
      { key: "mode", label: "Mode" },
      { key: "payment_ref", label: "Reference" },
      { key: "amount", label: "Amount (Rs.)", type: "number", align: "right" },
      { key: "status", label: "Status" },
    ],
    params: async (db) => [monthParam(), await stationParam(db)],
    async run(db, _req, p) {
      const [from, to] = monthRange(p.month);
      const rows = (
        await db.query(
          `SELECT b.paid_on,b.receipt_no,b.devotee_name,t.name AS type_name,coalesce(s.name,'Parish church') AS station,b.payment_mode,b.payment_ref,b.amount::float AS amount,
             CASE WHEN b.status='cancelled' THEN 'Cancelled' ELSE 'Paid' END AS status
           FROM bookings b JOIN booking_types t ON t.id=b.type_id LEFT JOIN parish_stations s ON s.id=b.station_id
           WHERE b.receipt_no IS NOT NULL AND b.paid_on BETWEEN $1 AND $2 ${stationSql(p, 3)}
           ORDER BY b.paid_on,b.receipt_no`,
          stationArgs(p, [from, to]),
        )
      ).rows.map((r) => ({ ...r, mode: paymentModeLabels[r.payment_mode as keyof typeof paymentModeLabels] || r.payment_mode }));
      const live = rows.filter((r) => r.status === "Paid");
      const byMode = Object.entries(paymentModeLabels)
        .map(([k, label]) => ({ label, value: rupees(live.filter((r) => r.payment_mode === k).reduce((t, r) => t + r.amount, 0)) }))
        .filter((m) => m.value !== "Rs. 0.00");
      return {
        rows,
        summary: [{ label: "Receipts", value: live.length }, { label: "Total collected", value: rupees(live.reduce((t, r) => t + r.amount, 0)) }, ...byMode],
      };
    },
  },
  {
    key: "booking-register",
    title: "Booking register",
    description: "All bookings made in a month: Mass intentions, Nercha, offerings, Oppees, sacraments and functions, with payment status.",
    group: "Bookings & receipts",
    scope: "parish",
    module: "bookings",
    permission: "bookings.view",
    columns: [
      { key: "booked_on", label: "Booked", type: "date" },
      { key: "booking_no", label: "Booking no." },
      { key: "devotee_name", label: "Devotee" },
      { key: "type_name", label: "Booking" },
      { key: "details", label: "Details" },
      { key: "service_date", label: "Service date", type: "date" },
      { key: "station", label: "Church / sub-parish" },
      { key: "amount", label: "Amount (Rs.)", type: "number", align: "right" },
      { key: "status", label: "Status" },
      { key: "receipt_no", label: "Receipt no." },
    ],
    params: async (db) => [monthParam(), await stationParam(db)],
    async run(db, _req, p) {
      const [from, to] = monthRange(p.month);
      const rows = (
        await db.query(
          `SELECT (b.created_at AT TIME ZONE '${zone()}')::date AS booked_on,b.booking_no,b.devotee_name,t.name AS type_name,b.details,t.fields,b.service_date,
             coalesce(s.name,'Parish church') AS station,b.amount::float AS amount,b.status,b.receipt_no
           FROM bookings b JOIN booking_types t ON t.id=b.type_id LEFT JOIN parish_stations s ON s.id=b.station_id
           WHERE (b.created_at AT TIME ZONE '${zone()}')::date BETWEEN $1 AND $2 ${stationSql(p, 3)}
           ORDER BY b.created_at`,
          stationArgs(p, [from, to]),
        )
      ).rows.map((r) => ({ ...r, details: detailText(r.details, r.fields), status: r.status === "booked" ? "Payment due" : title(r.status) }));
      return {
        rows,
        summary: [
          { label: "Bookings", value: rows.length },
          { label: "Payment due", value: rows.filter((r) => r.status === "Payment due").length },
          { label: "Cancelled", value: rows.filter((r) => r.status === "Cancelled").length },
        ],
      };
    },
  },
  {
    key: "mass-intentions-schedule",
    title: "Mass intentions and Oppees schedule",
    description: "Masses, Oppees and other services booked from today onwards, by date and time, for the celebrant and the sacristy.",
    group: "Bookings & receipts",
    scope: "parish",
    module: "bookings",
    permission: "bookings.view",
    columns: [
      { key: "service_date", label: "Date", type: "date" },
      { key: "time", label: "Time" },
      { key: "station", label: "Church / sub-parish" },
      { key: "type_name", label: "Service" },
      { key: "details", label: "Intention / details" },
      { key: "devotee_name", label: "Requested by" },
      { key: "quantity", label: "No.", type: "number" },
      { key: "status", label: "Payment" },
    ],
    params: async (db) => [
      {
        key: "kind",
        label: "Services",
        kind: "select",
        empty: "Masses and Oppees",
        options: [{ value: "all", label: "Every dated booking" }],
      },
      await stationParam(db),
    ],
    async run(db, _req, p) {
      const rows = (
        await db.query(
          `SELECT b.service_date,b.service_time,coalesce(s.name,'Parish church') AS station,t.name AS type_name,b.details,t.fields,b.devotee_name,b.quantity,b.status
           FROM bookings b JOIN booking_types t ON t.id=b.type_id LEFT JOIN parish_stations s ON s.id=b.station_id
           WHERE b.status<>'cancelled' AND b.completed_on IS NULL AND b.service_date >= $1::date AND ($2='all' OR t.category IN ('mass','oppees','novena')) ${stationSql(p, 3)}
           ORDER BY b.service_date,b.service_time NULLS LAST,s.name NULLS FIRST,b.created_at LIMIT 2000`,
          stationArgs(p, [bookingToday(), p.kind === "all" ? "all" : "mass"]),
        )
      ).rows.map((r) => ({ ...r, time: timeText(r.service_time), details: detailText(r.details, r.fields), status: r.status === "paid" ? "Paid" : "Due" }));
      return { rows, summary: [{ label: "Services", value: rows.length }, { label: "Days", value: new Set(rows.map((r) => String(r.service_date))).size }] };
    },
  },
  {
    key: "collections-by-type",
    title: "Collections by booking type",
    description: "Bookings, receipts, collections and dues for each booking type in a financial year (April to March).",
    group: "Bookings & receipts",
    scope: "parish",
    module: "bookings",
    permission: "bookings.view",
    columns: [
      { key: "category", label: "Kind" },
      { key: "name", label: "Booking type" },
      { key: "bookings", label: "Bookings", type: "number" },
      { key: "receipts", label: "Receipts", type: "number" },
      { key: "collected", label: "Collected (Rs.)", type: "number", align: "right" },
      { key: "due_count", label: "Due", type: "number" },
      { key: "due", label: "Due (Rs.)", type: "number", align: "right" },
    ],
    params: async (db) => [await fyParam(db), await stationParam(db)],
    async run(db, req, p) {
      await ensureTypes(db, req.user.tenant_id!);
      const [from, to] = fyRange(p.year);
      const rows = (
        await db.query(
          `SELECT t.category,t.name,count(b.id) FILTER (WHERE b.status<>'cancelled')::int AS bookings,
             count(b.id) FILTER (WHERE b.receipt_no IS NOT NULL AND b.status<>'cancelled')::int AS receipts,
             coalesce(sum(b.amount) FILTER (WHERE b.receipt_no IS NOT NULL AND b.status<>'cancelled'),0)::float AS collected,
             count(b.id) FILTER (WHERE b.status='booked')::int AS due_count,coalesce(sum(b.amount) FILTER (WHERE b.status='booked'),0)::float AS due
           FROM booking_types t LEFT JOIN bookings b ON b.type_id=t.id AND coalesce(b.paid_on,(b.created_at AT TIME ZONE '${zone()}')::date) BETWEEN $1 AND $2 ${stationSql(p, 3)}
           GROUP BY t.id,t.category,t.name,t.sort_order HAVING count(b.id)>0 OR t.active ORDER BY collected DESC,t.sort_order`,
          stationArgs(p, [from, to]),
        )
      ).rows.map((r) => ({ ...r, category: categoryLabels[r.category as keyof typeof categoryLabels] || r.category }));
      return {
        rows,
        summary: [
          { label: "Financial year", value: p.year || financialYear(bookingToday()) },
          { label: "Collected", value: rupees(total(rows, "collected")) },
          { label: "Due", value: rupees(total(rows, "due")) },
        ],
      };
    },
  },
  {
    key: "calendar-events",
    title: "Parish calendar and Mass timings",
    description: "Mass timings, feasts, celebrations and events recorded in the parish calendar.",
    group: "Clergy & calendar",
    scope: "parish",
    module: "calendar",
    permission: "calendar.view",
    columns: [
      { key: "starts_on", label: "Date", type: "date" },
      { key: "time", label: "Time" },
      { key: "kind", label: "Type" },
      { key: "title", label: "Title" },
      { key: "repeats", label: "Repeats" },
      { key: "location", label: "Location" },
      { key: "language", label: "Language / rite" },
      { key: "officiant", label: "Celebrant" },
    ],
    params: async (db) => [await yearParam(db, "SELECT DISTINCT extract(year FROM starts_on::date)::int AS y FROM parish_calendar_events ORDER BY 1 DESC")],
    async run(db, _req, p) {
      const rows = (
        await db.query(
          `SELECT e.starts_on,concat_ws('–',to_char(e.start_time,'HH24:MI'),to_char(e.end_time,'HH24:MI')) AS time,initcap(replace(e.kind,'_',' ')) AS kind,e.title,
             CASE WHEN e.recurrence='none' OR e.recurrence IS NULL THEN '' ELSE initcap(e.recurrence) END AS repeats,e.location,e.language,
             coalesce(c.title||' '||c.name,e.officiant_name) AS officiant
           FROM parish_calendar_events e LEFT JOIN parish_clergy c ON c.id=e.officiant_id
           WHERE ($1::int IS NULL OR extract(year FROM e.starts_on::date)=$1 OR (e.recurrence IS NOT NULL AND e.recurrence<>'none' AND extract(year FROM e.starts_on::date)<=$1))
           ORDER BY e.kind='mass' DESC,e.starts_on,e.start_time LIMIT 5000`,
          [yearOf(p)],
        )
      ).rows;
      return { rows, summary: [{ label: "Calendar items", value: rows.length }] };
    },
  },
  {
    key: "audit-activity",
    title: "Activity and audit summary",
    description: "Who did what in the last 90 days, grouped by person and action.",
    group: "Oversight",
    scope: "parish",
    module: "reports",
    needsReportsModule: true,
    permission: "audit.view",
    columns: [
      { key: "person", label: "Person" },
      { key: "role", label: "Role" },
      { key: "action", label: "Action" },
      { key: "count", label: "Times", type: "number" },
      { key: "last", label: "Last on", type: "date" },
    ],
    async run(db) {
      const rows = (
        await db.query(
          `SELECT coalesce(u.name,'System') AS person,initcap(replace(coalesce(a.detail->>'actor_role',u.role,''),'_',' ')) AS role,a.action,count(*)::int AS count,max(a.created_at)::date::text AS last
           FROM audit_events a LEFT JOIN users u ON u.id=a.actor_id WHERE a.created_at>now()-interval '90 days'
           GROUP BY 1,2,3 ORDER BY 1,count DESC LIMIT 5000`,
        )
      ).rows;
      return { rows, summary: [{ label: "Recorded actions", value: total(rows, "count") }] };
    },
  },
  // ---- Catechism ----
  {
    key: "catechism-classes",
    title: "Catechism classes",
    description: "Classes of the academic year with class teacher, strength and textbooks issued.",
    group: "Catechism",
    scope: "parish",
    module: "catechism",
    permission: "catechism.view",
    columns: [
      { key: "class", label: "Class" },
      { key: "teacher", label: "Class teacher" },
      { key: "room", label: "Room" },
      { key: "schedule", label: "Schedule" },
      { key: "students", label: "Students", type: "number" },
      { key: "boys", label: "Boys", type: "number" },
      { key: "girls", label: "Girls", type: "number" },
      { key: "textbooks", label: "Textbooks issued", type: "number" },
    ],
    params: async (db) => [
      { key: "year", label: "Academic year", kind: "select", options: (await db.query("SELECT id,label FROM catechism_years ORDER BY label DESC")).rows.map((r) => ({ value: r.id, label: r.label })) },
    ],
    async run(db, _req, p) {
      const year = await catechismYear(db, p.year);
      if (!year) return { rows: [], note: "No academic year has been created yet." };
      const rows = (
        await db.query(
          `SELECT concat_ws(' ','Std '||c.standard,c.division) AS class,
             (SELECT t.name FROM catechism_class_teachers a JOIN catechism_teachers t ON t.id=a.teacher_id WHERE a.class_id=c.id AND a.role='class_teacher' AND a.end_date IS NULL LIMIT 1) AS teacher,
             c.room,c.schedule,count(e.id)::int AS students,count(e.id) FILTER (WHERE s.gender='male')::int AS boys,count(e.id) FILTER (WHERE s.gender='female')::int AS girls,
             count(e.id) FILTER (WHERE e.textbook_issued)::int AS textbooks
           FROM catechism_classes c LEFT JOIN catechism_enrollments e ON e.class_id=c.id LEFT JOIN catechism_students s ON s.id=e.student_id
           WHERE c.year_id=$1 GROUP BY c.id ORDER BY c.standard,c.division`,
          [year.id],
        )
      ).rows;
      return { rows, summary: [{ label: "Academic year", value: year.label }, { label: "Classes", value: rows.length }, { label: "Students", value: total(rows, "students") }] };
    },
  },
  {
    key: "catechism-students",
    title: "Catechism students",
    description: "Students enrolled in the academic year with class, roll number and guardian.",
    group: "Catechism",
    scope: "parish",
    module: "catechism",
    permission: "catechism.view",
    columns: [
      { key: "class", label: "Class" },
      { key: "roll_no", label: "Roll no." },
      { key: "admission_no", label: "Admission no." },
      { key: "name", label: "Student" },
      { key: "gender", label: "Gender" },
      { key: "guardian", label: "Parent / guardian" },
      { key: "contact_phone", label: "Phone" },
      { key: "textbook", label: "Textbook" },
      { key: "status", label: "Status" },
    ],
    params: async (db) => [
      { key: "year", label: "Academic year", kind: "select", options: (await db.query("SELECT id,label FROM catechism_years ORDER BY label DESC")).rows.map((r) => ({ value: r.id, label: r.label })) },
    ],
    async run(db, _req, p) {
      const year = await catechismYear(db, p.year);
      if (!year) return { rows: [], note: "No academic year has been created yet." };
      const rows = (
        await db.query(
          `SELECT concat_ws(' ','Std '||c.standard,c.division) AS class,e.roll_no,s.admission_no,s.name,initcap(s.gender) AS gender,
             concat_ws(' · ',s.guardian_name,s.guardian_relation) AS guardian,s.contact_phone,CASE WHEN e.textbook_issued THEN 'Issued' ELSE 'Pending' END AS textbook,
             initcap(e.status) AS status
           FROM catechism_enrollments e JOIN catechism_students s ON s.id=e.student_id JOIN catechism_classes c ON c.id=e.class_id
           WHERE e.year_id=$1 ORDER BY c.standard,c.division,e.roll_no NULLS LAST,s.name`,
          [year.id],
        )
      ).rows;
      return { rows, summary: [{ label: "Academic year", value: year.label }, { label: "Students", value: rows.length }] };
    },
  },
  {
    key: "catechism-exam-results",
    title: "Catechism exam results",
    description: "Marks of every student in an exam with result and class-wise pass rate.",
    group: "Catechism",
    scope: "parish",
    module: "catechism",
    permission: "catechism.view",
    columns: [
      { key: "class", label: "Class" },
      { key: "roll_no", label: "Roll no." },
      { key: "name", label: "Student" },
      { key: "score", label: "Marks", type: "number" },
      { key: "max_marks", label: "Out of", type: "number" },
      { key: "percent", label: "%", type: "percent" },
      { key: "result", label: "Result" },
      { key: "remarks", label: "Remarks" },
    ],
    params: async (db) => [
      {
        key: "exam",
        label: "Exam",
        kind: "select",
        required: true,
        options: (await db.query("SELECT x.id,x.name,y.label FROM catechism_exams x JOIN catechism_years y ON y.id=x.year_id ORDER BY y.label DESC,x.exam_date DESC NULLS LAST,x.name")).rows.map((r) => ({
          value: r.id,
          label: `${r.name} (${r.label})`,
        })),
      },
    ],
    async run(db, _req, p) {
      if (!z.string().uuid().safeParse(p.exam).success) fail(400, "Choose an exam.");
      const exam = (await db.query("SELECT name,max_marks,pass_marks FROM catechism_exams WHERE id=$1", [p.exam])).rows[0];
      if (!exam) fail(404, "Exam not found.");
      const rows = (
        await db.query(
          `SELECT concat_ws(' ','Std '||c.standard,c.division) AS class,e.roll_no,s.name,CASE WHEN m.absent THEN NULL ELSE m.score END AS score,x.max_marks,
             CASE WHEN m.absent OR m.score IS NULL OR x.max_marks=0 THEN NULL ELSE round(m.score*100.0/x.max_marks,1) END::float AS percent,
             CASE WHEN m.absent THEN 'Absent' WHEN m.score IS NULL THEN 'Not entered' WHEN m.score>=x.pass_marks THEN 'Pass' ELSE 'Fail' END AS result,m.remarks
           FROM catechism_exams x JOIN catechism_enrollments e ON e.year_id=x.year_id AND (x.standard IS NULL OR EXISTS(SELECT 1 FROM catechism_classes k WHERE k.id=e.class_id AND k.standard=x.standard))
           JOIN catechism_students s ON s.id=e.student_id JOIN catechism_classes c ON c.id=e.class_id
           LEFT JOIN catechism_marks m ON m.exam_id=x.id AND m.enrollment_id=e.id
           WHERE x.id=$1 ORDER BY c.standard,c.division,e.roll_no NULLS LAST,s.name`,
          [p.exam],
        )
      ).rows;
      const written = rows.filter((r) => r.result === "Pass" || r.result === "Fail");
      const passed = rows.filter((r) => r.result === "Pass").length;
      return {
        rows,
        summary: [
          { label: "Exam", value: `${exam.name} (pass mark ${exam.pass_marks} of ${exam.max_marks})` },
          { label: "Wrote the exam", value: written.length },
          { label: "Passed", value: passed },
          { label: "Pass rate", value: written.length ? `${Math.round((passed / written.length) * 100)}%` : "—" },
        ],
      };
    },
  },
  {
    key: "catechism-attendance",
    title: "Catechism attendance",
    description: "Attendance of each student across the sessions recorded in the academic year.",
    group: "Catechism",
    scope: "parish",
    module: "catechism",
    permission: "catechism.view",
    columns: [
      { key: "class", label: "Class" },
      { key: "roll_no", label: "Roll no." },
      { key: "name", label: "Student" },
      { key: "sessions", label: "Sessions", type: "number" },
      { key: "present", label: "Present", type: "number" },
      { key: "percent", label: "Attendance", type: "percent" },
    ],
    params: async (db) => [
      { key: "year", label: "Academic year", kind: "select", options: (await db.query("SELECT id,label FROM catechism_years ORDER BY label DESC")).rows.map((r) => ({ value: r.id, label: r.label })) },
    ],
    async run(db, _req, p) {
      const year = await catechismYear(db, p.year);
      if (!year) return { rows: [], note: "No academic year has been created yet." };
      const rows = (
        await db.query(
          `SELECT concat_ws(' ','Std '||c.standard,c.division) AS class,e.roll_no,s.name,count(a.*)::int AS sessions,count(a.*) FILTER (WHERE a.present)::int AS present,
             CASE WHEN count(a.*)=0 THEN NULL ELSE round(count(a.*) FILTER (WHERE a.present)*100.0/count(a.*),1) END::float AS percent
           FROM catechism_enrollments e JOIN catechism_students s ON s.id=e.student_id JOIN catechism_classes c ON c.id=e.class_id
           LEFT JOIN catechism_attendance a ON a.enrollment_id=e.id WHERE e.year_id=$1
           GROUP BY e.id,c.standard,c.division,s.name ORDER BY c.standard,c.division,e.roll_no NULLS LAST,s.name`,
          [year.id],
        )
      ).rows;
      const s = total(rows, "sessions"), pr = total(rows, "present");
      return { rows, summary: [{ label: "Academic year", value: year.label }, { label: "Overall attendance", value: s ? `${Math.round((pr / s) * 100)}%` : "—" }] };
    },
  },
  // ---- Central offices ----
  {
    key: "parish-statistics",
    title: "Parish statistics",
    description: "Units, households, members, register entries, certificates and staff for every parish in your jurisdiction.",
    group: "Archdiocese",
    scope: "central",
    module: "reports",
    columns: [
      { key: "forane", label: "Forane" },
      { key: "name", label: "Parish" },
      { key: "code", label: "Code" },
      { key: "units", label: "Units", type: "number" },
      { key: "households", label: "Households", type: "number" },
      { key: "members", label: "Members", type: "number" },
      { key: "entries", label: "Register entries", type: "number" },
      { key: "certificates", label: "Certificates", type: "number" },
      { key: "staff", label: "Staff accounts", type: "number" },
    ],
    async run(_db, req) {
      const parishes = (
        await pool.query(
          `SELECT t.id,t.name,t.code,f.name AS forane FROM tenants t LEFT JOIN foranes f ON f.id=t.forane_id
           WHERE ($1::uuid IS NULL OR t.archdiocese_id=$1) AND ($2::uuid IS NULL OR t.forane_id=$2) AND t.status<>'archived' ORDER BY f.name NULLS LAST,t.name LIMIT 5000`,
          [req.user.archdiocese_id || null, req.user.forane_id || null],
        )
      ).rows;
      // One query for every parish in scope (migration 024) instead of one transaction per parish.
      const stats = new Map(
        (await _db.query("SELECT * FROM parish_statistics($1,$2)", [req.user.archdiocese_id || null, req.user.forane_id || null])).rows.map(
          (r: Record<string, any>) => [r.tenant_id as string, r],
        ),
      );
      const rows = parishes
        .filter((p) => stats.has(p.id))
        .map((p) => {
          const { tenant_id: _id, ...counts } = stats.get(p.id)!;
          return { forane: p.forane, name: p.name, code: p.code, ...counts };
        });
      return {
        rows,
        summary: [
          { label: "Parishes", value: rows.length },
          { label: "Households", value: total(rows, "households") },
          { label: "Members", value: total(rows, "members") },
          { label: "Register entries", value: total(rows, "entries") },
        ],
      };
    },
  },
  {
    key: "catechism-overview",
    title: "Catechism across parishes",
    description: "Current academic year, students, teachers and classes in every parish.",
    group: "Archdiocese",
    scope: "central",
    module: "catechism",
    columns: [
      { key: "forane", label: "Forane" },
      { key: "name", label: "Parish" },
      { key: "year", label: "Academic year" },
      { key: "classes", label: "Classes", type: "number" },
      { key: "students", label: "Students", type: "number" },
      { key: "teachers", label: "Teachers", type: "number" },
    ],
    async run(_db, req) {
      const parishes = (
        await pool.query(
          `SELECT t.id,t.name,f.name AS forane FROM tenants t LEFT JOIN foranes f ON f.id=t.forane_id
           WHERE ($1::uuid IS NULL OR t.archdiocese_id=$1) AND ($2::uuid IS NULL OR t.forane_id=$2) AND t.status<>'archived' ORDER BY f.name NULLS LAST,t.name LIMIT 5000`,
          [req.user.archdiocese_id || null, req.user.forane_id || null],
        )
      ).rows;
      // Each parish is read in its own RLS scope; the reads run concurrently (the pool limits parallelism).
      const rows = await Promise.all(
        parishes.map((p) =>
          scoped(p.id, async (db) => ({
            forane: p.forane,
            name: p.name,
            ...(
              await db.query(`SELECT (SELECT label FROM catechism_years WHERE is_current LIMIT 1) AS year,
                (SELECT count(*)::int FROM catechism_classes c JOIN catechism_years y ON y.id=c.year_id AND y.is_current) AS classes,
                (SELECT count(*)::int FROM catechism_students WHERE status='active') AS students,
                (SELECT count(*)::int FROM catechism_teachers WHERE status='active') AS teachers`)
            ).rows[0],
          })),
        ),
      );
      return { rows, summary: [{ label: "Parishes", value: rows.length }, { label: "Students", value: total(rows, "students") }, { label: "Teachers", value: total(rows, "teachers") }] };
    },
  },
  {
    key: "collections-across-parishes",
    title: "Bookings and collections across parishes",
    description: "Receipts, collections and dues of every parish and sub-parish in your jurisdiction for a financial year.",
    group: "Archdiocese",
    scope: "central",
    module: "reports",
    permission: "bookings.view",
    columns: [
      { key: "forane", label: "Forane" },
      { key: "parish", label: "Parish" },
      { key: "station", label: "Church / sub-parish" },
      { key: "bookings", label: "Bookings", type: "number" },
      { key: "receipts", label: "Receipts", type: "number" },
      { key: "collected", label: "Collected (Rs.)", type: "number", align: "right" },
      { key: "due_count", label: "Due", type: "number" },
      { key: "due", label: "Due (Rs.)", type: "number", align: "right" },
    ],
    params: async () => [fyOptions(financialYear(bookingToday()))],
    async run(db, req, p) {
      const [from, to] = fyRange(p.year);
      const rows = (
        await db.query(
          `SELECT f.name AS forane,t.name AS parish,coalesce(s.name,'Parish church') AS station,count(*) FILTER (WHERE b.status<>'cancelled')::int AS bookings,
             count(*) FILTER (WHERE b.receipt_no IS NOT NULL AND b.status<>'cancelled')::int AS receipts,
             coalesce(sum(b.amount) FILTER (WHERE b.receipt_no IS NOT NULL AND b.status<>'cancelled'),0)::float AS collected,
             count(*) FILTER (WHERE b.status='booked')::int AS due_count,coalesce(sum(b.amount) FILTER (WHERE b.status='booked'),0)::float AS due
           FROM bookings b JOIN tenants t ON t.id=b.tenant_id LEFT JOIN foranes f ON f.id=t.forane_id LEFT JOIN parish_stations s ON s.id=b.station_id
           WHERE coalesce(b.paid_on,(b.created_at AT TIME ZONE '${zone()}')::date) BETWEEN $1 AND $2
             AND ($3::uuid IS NULL OR t.archdiocese_id=$3) AND ($4::uuid IS NULL OR t.forane_id=$4)
           GROUP BY f.name,t.name,s.name ORDER BY f.name NULLS LAST,t.name,s.name NULLS FIRST`,
          [from, to, req.user.archdiocese_id || null, req.user.forane_id || null],
        )
      ).rows;
      return {
        rows,
        summary: [
          { label: "Parishes", value: new Set(rows.map((r) => r.parish)).size },
          { label: "Collected", value: rupees(total(rows, "collected")) },
          { label: "Due", value: rupees(total(rows, "due")) },
        ],
      };
    },
  },
  {
    key: "trustees-across-parishes",
    title: "Trustees and staff across parishes",
    description: "The current trustees, administrators, office staff, council and committee members of every parish in your jurisdiction.",
    group: "Archdiocese",
    scope: "central",
    module: "reports",
    permission: "team.view",
    columns: [
      { key: "forane", label: "Forane" },
      { key: "parish", label: "Parish" },
      { key: "group", label: "Group" },
      { key: "position", label: "Position" },
      { key: "name", label: "Name" },
      { key: "phone", label: "Phone" },
      { key: "term_end", label: "Term until", type: "date" },
    ],
    params: async () => [
      {
        key: "kind",
        label: "Group",
        kind: "select",
        empty: "All groups",
        options: [
          { value: "trustee", label: "Trustees" },
          { value: "administrator", label: "Administrators" },
          { value: "office_staff", label: "Parish office staff" },
          { value: "council", label: "Parish council" },
          { value: "committee", label: "Committees & associations" },
        ],
      },
    ],
    async run(_db, req, p) {
      const parishes = (
        await pool.query(
          `SELECT t.id,t.name,f.name AS forane FROM tenants t LEFT JOIN foranes f ON f.id=t.forane_id
           WHERE ($1::uuid IS NULL OR t.archdiocese_id=$1) AND ($2::uuid IS NULL OR t.forane_id=$2) AND t.status<>'archived' ORDER BY f.name NULLS LAST,t.name LIMIT 5000`,
          [req.user.archdiocese_id || null, req.user.forane_id || null],
        )
      ).rows;
      const labels: Record<string, string> = { trustee: "Trustees", administrator: "Administrators", office_staff: "Parish office staff", council: "Parish council", committee: "Committees & associations", other: "Other" };
      const perParish = await Promise.all(
        parishes.map((parish) =>
          scoped(parish.id, async (db) =>
            (
              await db.query(
              "SELECT category,position,name,phone,term_end FROM parish_team WHERE status='current' AND ($1::text IS NULL OR category=$1) ORDER BY array_position(ARRAY['trustee','administrator','office_staff','council','committee','other'],category),sort_order,name",
              [p.kind || null],
            )
            ).rows.map((r) => ({ forane: parish.forane, parish: parish.name, group: labels[r.category], position: r.position, name: r.name, phone: r.phone, term_end: r.term_end })),
          ),
        ),
      );
      const rows: Record<string, unknown>[] = perParish.flat();
      return {
        rows,
        summary: [
          { label: "Parishes", value: parishes.length },
          { label: "People", value: rows.length },
          { label: "Parishes with no team recorded", value: parishes.filter((x) => !rows.some((r) => r.parish === x.name)).length },
        ],
      };
    },
  },
  {
    key: "clergy-register",
    title: "Priests and religious register",
    description: "Every priest, deacon and religious sister or brother of the archdiocese with current posting and status.",
    group: "Archdiocese",
    scope: "central",
    module: "reports",
    permission: "clergy_registry.view",
    columns: [
      { key: "registry_no", label: "Register no." },
      { key: "name", label: "Name" },
      { key: "kind", label: "Kind" },
      { key: "congregation", label: "Congregation / diocese" },
      { key: "ordination_date", label: "Ordination / profession", type: "date" },
      { key: "posting", label: "Current posting" },
      { key: "since", label: "Since", type: "date" },
      { key: "status", label: "Status" },
    ],
    params: async () => [
      {
        key: "kind",
        label: "Kind",
        kind: "select",
        empty: "Everyone",
        options: [
          ["priest", "Priests"],
          ["deacon", "Deacons"],
          ["bishop", "Bishops"],
          ["religious_sister", "Religious sisters"],
          ["religious_brother", "Religious brothers"],
        ].map(([value, label]) => ({ value, label })),
      },
    ],
    async run(db, req, p) {
      const rows = (
        await db.query(
          `SELECT r.registry_no,concat_ws(' ',nullif(r.title,''),r.name) AS name,initcap(replace(r.kind,'_',' ')) AS kind,r.congregation,
             coalesce(r.ordination_date,r.profession_date) AS ordination_date,
             (SELECT string_agg(initcap(replace(a.role,'_',' '))||', '||coalesce(t.name,a.place),'; ' ORDER BY a.start_date) FROM clergy_assignments a LEFT JOIN tenants t ON t.id=a.tenant_id WHERE a.clergy_id=r.id AND a.status='current') AS posting,
             (SELECT min(a.start_date) FROM clergy_assignments a WHERE a.clergy_id=r.id AND a.status='current') AS since,
             initcap(replace(r.status,'_',' ')) AS status
           FROM clergy_registry r WHERE ($1::uuid IS NULL OR r.archdiocese_id=$1) AND ($2::text IS NULL OR r.kind=$2) ORDER BY r.kind,r.name LIMIT 20000`,
          [req.user.archdiocese_id || null, p.kind || null],
        )
      ).rows;
      return {
        rows,
        summary: [
          { label: "People", value: rows.length },
          { label: "Without a posting", value: rows.filter((r) => !r.posting && r.status === "Active").length },
        ],
      };
    },
  },
  {
    key: "clergy-transfers",
    title: "Transfers and appointments",
    description: "Transfer orders with the posting that ended and the one that began.",
    group: "Archdiocese",
    scope: "central",
    module: "reports",
    permission: "clergy_registry.view",
    columns: [
      { key: "effective_date", label: "Effective", type: "date" },
      { key: "name", label: "Name" },
      { key: "from_place", label: "From" },
      { key: "to_place", label: "To" },
      { key: "to_role", label: "New role" },
      { key: "order_no", label: "Order no." },
      { key: "order_date", label: "Order date", type: "date" },
      { key: "reason", label: "Reason" },
    ],
    params: async (db) => [await yearParam(db, "SELECT DISTINCT extract(year FROM effective_date)::int AS y FROM clergy_transfers ORDER BY 1 DESC")],
    async run(db, req, p) {
      const rows = (
        await db.query(
          `SELECT x.effective_date,concat_ws(' ',nullif(r.title,''),r.name) AS name,coalesce(ft.name,fa.place) AS from_place,coalesce(tt.name,ta.place) AS to_place,
             initcap(replace(ta.role,'_',' ')) AS to_role,x.order_no,x.order_date,x.reason
           FROM clergy_transfers x JOIN clergy_registry r ON r.id=x.clergy_id
           LEFT JOIN clergy_assignments fa ON fa.id=x.from_assignment_id LEFT JOIN tenants ft ON ft.id=fa.tenant_id
           LEFT JOIN clergy_assignments ta ON ta.id=x.to_assignment_id LEFT JOIN tenants tt ON tt.id=ta.tenant_id
           WHERE ($1::uuid IS NULL OR x.archdiocese_id=$1) AND ($2::int IS NULL OR extract(year FROM x.effective_date)=$2) ORDER BY x.effective_date DESC LIMIT 5000`,
          [req.user.archdiocese_id || null, yearOf(p)],
        )
      ).rows;
      return { rows, summary: [{ label: "Transfers", value: rows.length }] };
    },
  },
];

async function catechismYear(db: DB, id?: string) {
  if (id && z.string().uuid().safeParse(id).success) return (await db.query("SELECT id,label FROM catechism_years WHERE id=$1", [id])).rows[0] || null;
  return (await db.query("SELECT id,label FROM catechism_years ORDER BY is_current DESC,label DESC LIMIT 1")).rows[0] || null;
}

// ---- Access ----
function moduleState(req: Request): { policy: Policy; parishModules: Record<string, boolean> } {
  return (req as any).moduleState || { policy: {}, parishModules: {} };
}
function available(req: Request, r: Report) {
  if (r.scope === "central") return centralRole(req.user.role) && !req.user.tenant_id && (!r.permission || allowed(req.user, r.permission));
  if (!req.user.tenant_id) return false;
  const { policy, parishModules } = moduleState(req);
  if (!moduleEnabled(r.module, policy, parishModules)) return false;
  if (r.needsReportsModule && !moduleEnabled("reports", policy, parishModules)) return false;
  return !r.permission || allowed(req.user, r.permission);
}
function find(req: Request) {
  const r = reports.find((x) => x.key === req.params.key);
  if (!r) fail(404, "Report not found.");
  if (!available(req, r)) fail(403, "This report is not available to your role or is switched off for this parish.");
  return r;
}
function paramsOf(req: Request) {
  const out: Record<string, string> = {};
  for (const k of ["year", "kind", "exam", "month", "station"]) if (typeof req.query[k] === "string") out[k] = String(req.query[k]).slice(0, 80);
  return out;
}
async function execute(req: Request, r: Report, action: string) {
  const p = paramsOf(req);
  const purpose = String(req.query.purpose || "").trim();
  if (r.personal && purpose.length < 5) fail(400, "Enter the purpose of this report (at least 5 characters). It is recorded in the audit trail.");
  const run = async (db: DB) => {
    const params = r.params ? await r.params(db) : [];
    const missing = params.find((x) => x.required && !p[x.key]);
    if (missing && action !== "report.view") fail(400, `Choose ${missing.label.toLowerCase()} first.`);
    const result: Result = missing
      ? { rows: [], note: missing.options?.length ? `Choose ${missing.label.toLowerCase()} to see this report.` : `There is nothing to choose yet — no ${missing.label.toLowerCase()} has been recorded.` }
      : await r.run(db, req, p);
    return { result, params };
  };
  const { result, params } = r.scope === "central" ? await officeScoped(req.user, run) : await scoped(req.user.tenant_id!, run);
  if (r.scope === "parish")
    await scoped(req.user.tenant_id!, (db) => audit(db, req.user, action, "report", null, req.requestId, { report: r.key, params: p, ...(purpose ? { purpose } : {}) }));
  const columns = result.columns || r.columns;
  const filters = params
    .filter((x) => p[x.key])
    .map((x) => `${x.label}: ${x.options?.find((o) => o.value === p[x.key])?.label || p[x.key]}`);
  return { ...result, columns, params, filters, purpose };
}
async function letterhead(req: Request) {
  if (req.user.tenant_id) {
    const t = (
      await pool.query(
        "SELECT t.name,t.address,t.phone,t.email,a.name AS archdiocese,f.name AS forane FROM tenants t LEFT JOIN archdioceses a ON a.id=t.archdiocese_id LEFT JOIN foranes f ON f.id=t.forane_id WHERE t.id=$1",
        [req.user.tenant_id],
      )
    ).rows[0];
    return { name: t?.name || "Parish", lines: [t?.address, [t?.phone, t?.email].filter(Boolean).join(" · ")].filter(Boolean) as string[], org: [t?.archdiocese, t?.forane].filter(Boolean).join(" · ") };
  }
  const a = req.user.archdiocese_id ? (await pool.query("SELECT name FROM archdioceses WHERE id=$1", [req.user.archdiocese_id])).rows[0] : null;
  const f = req.user.forane_id ? (await pool.query("SELECT name FROM foranes WHERE id=$1", [req.user.forane_id])).rows[0] : null;
  return { name: f?.name || a?.name || "All archdioceses", lines: [] as string[], org: f ? a?.name || "" : superRole(req.user.role) ? (req.user.role === "overseer" ? "Overseer (view only)" : "Super administrator") : "" };
}

router.get("/reports/catalog", (req, res) => {
  const items = reports
    .filter((r) => available(req, r))
    .map((r) => ({ key: r.key, title: r.title, description: r.description, group: r.group, personal: !!r.personal, scope: r.scope }));
  res.json({ items });
});
router.get("/reports/run/:key", async (req, res) => {
  const r = find(req);
  if (r.personal && String(req.query.purpose || "").trim().length < 5)
    return res.json({ key: r.key, title: r.title, description: r.description, personal: true, needs_purpose: true, columns: r.columns, rows: [], total_rows: 0, truncated: false, summary: [], note: null, params: [], filters: [] });
  const out = await execute(req, r, "report.view");
  const limit = 500;
  res.json({
    key: r.key,
    title: r.title,
    description: r.description,
    personal: !!r.personal,
    columns: out.columns,
    rows: out.rows.slice(0, limit),
    total_rows: out.rows.length,
    truncated: out.rows.length > limit,
    summary: out.summary || [],
    note: out.note || null,
    params: out.params,
    filters: out.filters,
  });
});
router.get("/reports/export/:key", async (req, res) => {
  const r = find(req);
  const format = z.enum(["xlsx", "pdf"]).parse(req.query.format);
  const out = await execute(req, r, `report.export.${format}`);
  const head = await letterhead(req);
  const generated = new Date();
  const stamp = generated.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: process.env.REPORT_TIMEZONE || "Asia/Kolkata" });
  const meta = [
    [head.org].filter(Boolean).join(""),
    `Generated ${stamp} by ${req.user.name || req.user.email}`,
    out.filters.length ? `Filters — ${out.filters.join(" · ")}` : "",
    out.purpose ? `Purpose — ${out.purpose}` : "",
    r.personal ? "Confidential: contains personal data. Store securely and share only for the stated purpose." : "",
  ].filter(Boolean);
  const file = `${r.key}-${generated.toISOString().slice(0, 10)}`;
  res.setHeader("Cache-Control", "no-store");
  if (format === "xlsx") {
    const buf = buildXlsx({ title: r.title, subtitle: head.name, meta, columns: out.columns, rows: out.rows, summary: out.summary, author: req.user.name });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${file}.xlsx"`);
    return res.end(buf);
  }
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${file}.pdf"`);
  const doc = pdfTable({ title: r.title, description: r.description, head, meta, columns: out.columns, rows: out.rows, summary: out.summary || [], note: out.note });
  doc.pipe(res);
  doc.end();
});

// ---- PDF ----
const pdfSafe = (v: unknown) =>
  String(v ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF·]/g, "?");
function cellText(v: unknown, c: Column) {
  if (v === null || v === undefined || v === "") return "";
  if (c.type === "date") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    if (m) return `${m[3]} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m[2] - 1]} ${m[1]}`;
  }
  if (c.type === "percent") return `${v}%`;
  if (c.type === "number") return Number(v).toLocaleString("en-IN");
  return pdfSafe(v);
}
function pdfTable(o: {
  title: string;
  description: string;
  head: { name: string; lines: string[]; org: string };
  meta: string[];
  columns: Column[];
  rows: Record<string, unknown>[];
  summary: { label: string; value: string | number }[];
  note?: string;
}) {
  const landscape = o.columns.length > 6;
  const doc = new PDFDocument({ size: "A4", layout: landscape ? "landscape" : "portrait", margin: 36, bufferPages: true, info: { Title: o.title, Author: "Vestry" } });
  const pine = "#173a30", gold = "#b08a3e", ink = "#22281f", muted = "#5f6b63", line = "#ddd8c8";
  const L = doc.page.margins.left, W = doc.page.width - L - doc.page.margins.right, bottom = doc.page.height - 48;
  // Letterhead
  doc.rect(0, 0, doc.page.width, 6).fill(pine);
  let y = 26;
  if (o.head.org) {
    doc.font("Helvetica").fontSize(8).fillColor(gold).text(pdfSafe(o.head.org).toUpperCase(), L, y, { width: W, characterSpacing: 1 });
    y = doc.y + 2;
  }
  doc.font("Times-Bold").fontSize(17).fillColor(pine).text(pdfSafe(o.head.name), L, y, { width: W });
  y = doc.y;
  if (o.head.lines.length) {
    doc.font("Helvetica").fontSize(8.5).fillColor(muted).text(pdfSafe(o.head.lines.join("  ·  ")), L, y + 1, { width: W });
    y = doc.y;
  }
  doc.moveTo(L, y + 8).lineTo(L + W, y + 8).lineWidth(0.8).strokeColor(gold).stroke();
  y += 18;
  doc.font("Helvetica-Bold").fontSize(14).fillColor(ink).text(pdfSafe(o.title), L, y, { width: W });
  doc.font("Helvetica").fontSize(9).fillColor(muted).text(pdfSafe(o.description), L, doc.y + 2, { width: W });
  for (const m of o.meta.slice(1)) doc.font("Helvetica-Oblique").fontSize(8).fillColor(muted).text(pdfSafe(m), L, doc.y + 2, { width: W });
  y = doc.y + 10;
  // Summary chips
  if (o.summary.length) {
    let x = L;
    for (const s of o.summary) {
      const label = pdfSafe(s.label).toUpperCase(), value = pdfSafe(typeof s.value === "number" ? s.value.toLocaleString("en-IN") : s.value);
      doc.font("Helvetica-Bold").fontSize(11);
      const w = Math.min(W, Math.max(doc.widthOfString(value), doc.font("Helvetica").fontSize(6.5).widthOfString(label)) + 20);
      if (x + w > L + W) {
        x = L;
        y += 40;
      }
      doc.roundedRect(x, y, w, 34, 5).fill("#f6efe0");
      doc.font("Helvetica").fontSize(6.5).fillColor(gold).text(label, x + 10, y + 6, { width: w - 20, lineBreak: false });
      doc.font("Helvetica-Bold").fontSize(11).fillColor(pine).text(value, x + 10, y + 16, { width: w - 20, lineBreak: false, ellipsis: true });
      x += w + 8;
    }
    y += 46;
  }
  // Column widths from content
  const fs = o.columns.length > 8 ? 7.5 : 8.5;
  doc.font("Helvetica").fontSize(fs);
  const natural = o.columns.map((c) => {
    const sample = o.rows.slice(0, 200).map((r) => doc.widthOfString(cellText(r[c.key], c)));
    const header = doc.font("Helvetica-Bold").widthOfString(pdfSafe(c.label)) + 2;
    doc.font("Helvetica");
    return Math.min(180, Math.max(header, ...sample, 30) + 10);
  });
  const sum = natural.reduce((a, b) => a + b, 0);
  const widths = natural.map((w) => (w / sum) * W);
  const drawHeader = () => {
    const h = 20;
    doc.rect(L, y, W, h).fill(pine);
    let x = L;
    o.columns.forEach((c, i) => {
      const right = c.type === "number" || c.type === "percent";
      doc.font("Helvetica-Bold").fontSize(fs).fillColor("#ffffff").text(pdfSafe(c.label), x + 5, y + 6, { width: widths[i] - 10, align: right ? "right" : "left", lineBreak: false, ellipsis: true });
      x += widths[i];
    });
    y += h;
  };
  if (!o.rows.length) {
    doc.font("Helvetica-Oblique").fontSize(10).fillColor(muted).text(pdfSafe(o.note || "No records match this report."), L, y + 6, { width: W });
  } else {
    drawHeader();
    o.rows.forEach((r, ri) => {
      doc.font("Helvetica").fontSize(fs);
      const texts = o.columns.map((c) => cellText(r[c.key], c));
      const h = Math.max(16, ...texts.map((t, i) => doc.heightOfString(t || " ", { width: widths[i] - 10 }) + 7));
      if (y + h > bottom) {
        doc.addPage();
        y = 36;
        drawHeader();
      }
      if (ri % 2 === 1) doc.rect(L, y, W, h).fill("#faf8f2");
      let x = L;
      texts.forEach((t, i) => {
        const c = o.columns[i];
        const right = c.type === "number" || c.type === "percent";
        doc.font(i === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(fs).fillColor(ink).text(t, x + 5, y + 4, { width: widths[i] - 10, align: right ? "right" : "left" });
        x += widths[i];
      });
      doc.moveTo(L, y + h).lineTo(L + W, y + h).lineWidth(0.4).strokeColor(line).stroke();
      y += h;
    });
  }
  // Footer on every page
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const fy = doc.page.height - 30;
    doc.font("Helvetica").fontSize(7.5).fillColor(muted);
    doc.text(pdfSafe(`${o.head.name} - ${o.title}`), L, fy, { width: W / 2, lineBreak: false, ellipsis: true });
    doc.text(`Page ${i + 1} of ${range.count}`, L + W / 2, fy, { width: W / 2, align: "right", lineBreak: false });
  }
  return doc;
}

export default router;
