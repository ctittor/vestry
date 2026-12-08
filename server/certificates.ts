import { Router, type Request } from "express";
import { z } from "zod";
import { pool, scoped, audit, type DB } from "./db.js";
import { allowed, token, superRole } from "./security.js";
import { officeScoped } from "./hierarchy.js";
import {
  certificateModules,
  certificateDesigns,
  certificateTemplates,
  moduleOf,
  designOf,
  templateOf,
  prettyDate,
  type CertField,
} from "../shared/certificates.js";
import type { CertificateSnapshot } from "./certificate-pdf.js";

/*
 * Archdiocese certificate templates. The archdiocese / super administrator selects one of ten designs for each
 * certificate module; every parish of that archdiocese issues certificates in that design with its own
 * letterhead (name, address, phone, email, website). Values are taken from the approved register entry; the
 * issuer completes manual fields, chooses optional fields, purpose and signatory, and any correction of a
 * register value requires a reason and is flagged on the issued certificate record.
 */
const router = Router();
const uuid = z.string().uuid();
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
const canDesign = (req: Request) => ["platform_admin", "archdiocese_admin"].includes(req.user.role);
function designerArchdiocese(req: Request, requested?: unknown) {
  if (superRole(req.user.role)) {
    const id = requested || req.user.archdiocese_id;
    if (!id) fail(400, "Choose an archdiocese.");
    return uuid.parse(id);
  }
  if (req.user.role === "archdiocese_admin" && req.user.archdiocese_id) return req.user.archdiocese_id;
  fail(403, "Only the archdiocese or super administrator chooses certificate templates.");
}
async function archdioceseOf(req: Request) {
  if (req.user.tenant_id)
    return (await pool.query("SELECT archdiocese_id FROM tenants WHERE id=$1", [req.user.tenant_id])).rows[0]?.archdiocese_id as string;
  return req.user.archdiocese_id || null;
}
async function selections(req: Request, aid: string | null) {
  if (!aid) return [];
  return officeScoped(req.user, async (db) =>
    (await db.query("SELECT a.*,u.name AS updated_by_name FROM archdiocese_certificate_templates a LEFT JOIN users u ON u.id=a.updated_by WHERE a.archdiocese_id=$1", [aid])).rows,
  );
}

router.get("/certificates/catalog", async (req, res) => {
  const aid = superRole(req.user.role) && req.query.archdiocese_id ? uuid.parse(req.query.archdiocese_id) : await archdioceseOf(req);
  res.json({
    modules: certificateModules,
    designs: certificateDesigns,
    templates: certificateTemplates,
    archdiocese_id: aid,
    selections: await selections(req, aid),
    can_design: canDesign(req),
  });
});

router.put("/certificates/selection/:kind", async (req, res) => {
  const mod = moduleOf(String(req.params.kind));
  if (!mod) fail(404, "Unknown certificate module.");
  const v = z
    .object({
      archdiocese_id: uuid.optional(),
      template_key: z.string(),
      title: z.string().trim().max(120).default(""),
      wording: z.string().trim().max(1200).default(""),
      signatory_title: z.string().trim().max(120).default("Parish Priest"),
      hidden_fields: z.array(z.string()).max(30).default([]),
    })
    .parse(req.body);
  const aid = designerArchdiocese(req, v.archdiocese_id);
  const t = templateOf(v.template_key);
  if (!t || t.kind !== mod.kind) fail(400, "Choose a template of this certificate module.");
  for (const key of v.hidden_fields) {
    const field = mod.fields.find((f) => f.key === key);
    if (!field) fail(400, `Unknown field: ${key}`);
    if (field.required) fail(400, `${field.label} is required on every ${mod.title.toLowerCase()}.`);
  }
  res.json(
    await officeScoped(req.user, async (db) => {
      const row = (
        await db.query(
          `INSERT INTO archdiocese_certificate_templates(archdiocese_id,kind,template_key,title,wording,signatory_title,hidden_fields,updated_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT(archdiocese_id,kind) DO UPDATE SET template_key=EXCLUDED.template_key,title=EXCLUDED.title,wording=EXCLUDED.wording,
             signatory_title=EXCLUDED.signatory_title,hidden_fields=EXCLUDED.hidden_fields,updated_by=EXCLUDED.updated_by,updated_at=now()
           RETURNING *`,
          [aid, mod.kind, v.template_key, v.title, v.wording, v.signatory_title || "Parish Priest", v.hidden_fields, req.user.id],
        )
      ).rows[0];
      await db.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [
        req.user.id,
        `certificate.template_selected:${mod.kind}:${v.template_key}:${aid}`,
        req.requestId,
      ]);
      return row;
    }),
  );
});

// ---- Parish letterhead ----
router.get("/certificates/letterhead", async (req, res) => {
  if (!req.user.tenant_id) fail(403, "Select a parish first.");
  res.json(await letterhead(req.user.tenant_id));
});
router.patch("/certificates/letterhead", async (req, res) => {
  if (!req.user.tenant_id || !allowed(req.user, "tenant.manage")) fail(403, "Your role does not permit this action.");
  const v = z
    .object({
      address: z.string().trim().max(400).default(""),
      phone: z.string().trim().max(80).default(""),
      email: z.union([z.email(), z.literal("")]).default(""),
      website: z.string().trim().max(200).default(""),
    })
    .parse(req.body);
  await pool.query("UPDATE tenants SET address=$1,phone=$2,email=$3,website=$4 WHERE id=$5", [v.address, v.phone, v.email, v.website, req.user.tenant_id]);
  await scoped(req.user.tenant_id, (db) => audit(db, req.user, "tenant.settings", "tenant", req.user.tenant_id, req.requestId, { letterhead: true }));
  res.json(await letterhead(req.user.tenant_id));
});
async function letterhead(tenantId: string) {
  return (
    await pool.query(
      `SELECT t.name AS church,t.address,t.phone,t.email,t.website,t.place,t.state,t.settings->>'tradition' AS tradition,
         f.name AS forane,a.name AS archdiocese
       FROM tenants t LEFT JOIN foranes f ON f.id=t.forane_id LEFT JOIN archdioceses a ON a.id=t.archdiocese_id WHERE t.id=$1`,
      [tenantId],
    )
  ).rows[0];
}

// ---- Issuing ----
function certifier(req: Request) {
  if (!req.user.tenant_id) fail(403, "Select an authorised parish before issuing certificates.");
  if (!allowed(req.user, "registers.certify")) fail(403, "Only the parish authority may issue certificates.");
  return req.user.tenant_id;
}
router.get("/certificates/candidates", async (req, res) => {
  const tenant = certifier(req);
  const q = String(req.query.q || "").slice(0, 100);
  const kind = String(req.query.kind || "");
  res.json(
    await scoped(tenant, async (db) => ({
      items: (
        await db.query(
          `SELECT e.id,e.subject_name,e.entry_no,e.event_date,e.status,s.kind,s.label,
             (SELECT count(*)::int FROM certificate_issues c WHERE c.entry_id=e.id) AS issued
           FROM entries e JOIN register_schemas s ON s.id=e.schema_id
           WHERE e.status IN ('approved','corrected') AND ($2='' OR s.kind=$2)
             AND (e.subject_name ILIKE $1 OR e.entry_no ILIKE $1 OR coalesce(e.event_date,'') ILIKE $1)
           ORDER BY e.approved_at DESC NULLS LAST,e.updated_at DESC LIMIT 30`,
          ["%" + q + "%", kind],
        )
      ).rows,
    })),
  );
});
const fmt = (v: unknown) => (typeof v === "string" ? prettyDate(v.trim()) : v === null || v === undefined ? "" : String(v));
async function resolveValues(db: DB, tenantId: string, entryId: string) {
  const e = (
    await db.query(
      "SELECT e.*,s.kind,s.label AS register_label,v.title AS volume_title FROM entries e JOIN register_schemas s ON s.id=e.schema_id LEFT JOIN assets a ON a.id=e.source_id LEFT JOIN volumes v ON v.id=a.volume_id WHERE e.id=$1",
      [entryId],
    )
  ).rows[0];
  if (!e) fail(404, "Register entry not found.");
  if (!["approved", "corrected"].includes(e.status)) fail(409, "Certificates can only be issued from approved records.");
  const mod = moduleOf(e.kind);
  if (!mod) fail(409, `There is no certificate module for the ${e.register_label} register yet.`);
  const person = (await db.query("SELECT * FROM persons WHERE id=$1", [e.person_id])).rows[0] || {};
  const baptism =
    e.kind === "baptism"
      ? null
      : (
          await db.query(
            "SELECT e.* FROM entries e JOIN register_schemas s ON s.id=e.schema_id WHERE e.person_id=$1 AND s.kind='baptism' AND e.status IN ('approved','corrected') ORDER BY e.event_date LIMIT 1",
            [e.person_id],
          )
        ).rows[0];
  const parish = await letterhead(tenantId);
  // Notations on baptismal certificates: later sacraments of the same person and approved annotations.
  let notations = "";
  if (mod.kind === "baptism") {
    const later = (
      await db.query(
        `SELECT s.kind,s.label,e.event_date,e.place,e.fields FROM entries e JOIN register_schemas s ON s.id=e.schema_id
         WHERE e.person_id=$1 AND e.id<>$2 AND s.kind IN ('confirmation','marriage') AND e.status IN ('approved','corrected') ORDER BY e.event_date`,
        [e.person_id, e.id],
      )
    ).rows;
    const notes = (await db.query("SELECT text FROM annotations WHERE entry_id=$1 ORDER BY created_at", [e.id])).rows.map((r) => r.text);
    const lines = [
      ...later.map((l) =>
        l.kind === "marriage"
          ? `Married${l.fields?.spouse_name ? " to " + l.fields.spouse_name : ""} on ${fmt(l.event_date) || "—"}${l.place ? " at " + l.place : ""}.`
          : `Confirmed on ${fmt(l.event_date) || "—"}${l.place ? " at " + l.place : ""}.`,
      ),
      ...notes,
    ];
    notations = lines.length ? lines.join(" ") : "No notations";
  }
  const age = () => {
    if (person.date_precision !== "exact" || !/^\d{4}-\d{2}-\d{2}$/.test(person.birth_date || "")) return "";
    const end = /^\d{4}-\d{2}-\d{2}$/.test(e.event_date || "") ? new Date(e.event_date) : new Date();
    const b = new Date(person.birth_date);
    let years = end.getFullYear() - b.getFullYear();
    if (end.getMonth() < b.getMonth() || (end.getMonth() === b.getMonth() && end.getDate() < b.getDate())) years--;
    return `${years} years (born ${prettyDate(person.birth_date)})`;
  };
  const source = (src: string): string => {
    const [kind, key] = src.split(":");
    if (src === "register_ref")
      return [e.volume_title, e.source_page && `Page ${e.source_page}`, e.source_row && `Row ${e.source_row}`, `Entry ${e.entry_no}`].filter(Boolean).join(" · ");
    if (src === "notations") return notations;
    if (src === "manual") return "";
    if (kind === "entry") return fmt(e[key]);
    if (kind === "field") return fmt(e.fields?.[key]);
    if (kind === "person") {
      if (key === "age") return age();
      if (key === "birth_date") return person.date_precision === "exact" || person.date_precision === "year" ? fmt(person.birth_date) : "";
      return fmt(person[key]);
    }
    if (kind === "parish") return fmt(key === "name" ? parish.church : parish[key]);
    if (kind === "baptism") {
      if (!baptism) return "";
      if (key === "summary") return [fmt(baptism.event_date), baptism.place || parish.church].filter(Boolean).join(", ");
      if (key === "parents") return [baptism.fields?.father, baptism.fields?.mother].filter(Boolean).join(" and ");
      if (key === "place") return fmt(baptism.place);
      if (key.startsWith("field.")) return fmt(baptism.fields?.[key.slice(6)]);
    }
    return "";
  };
  const resolved = mod.fields.map((f: CertField) => {
    const value = f.source.map(source).find((v) => v && v.trim()) || "";
    return { ...f, register_value: value, manual: f.source.every((s) => s === "manual") || (f.source.includes("manual") && !value) };
  });
  return { entry: e, mod, parish, fields: resolved };
}
router.get("/certificates/prepare/:entryId", async (req, res) => {
  const tenant = certifier(req);
  const id = uuid.parse(req.params.entryId);
  res.json(
    await scoped(tenant, async (db) => {
      const r = await resolveValues(db, tenant, id);
      const aid = (await db.query("SELECT archdiocese_id FROM tenants WHERE id=$1", [tenant])).rows[0].archdiocese_id;
      const selection = (
        await db.query("SELECT * FROM archdiocese_certificate_templates WHERE archdiocese_id=$1 AND kind=$2", [aid, r.mod.kind])
      ).rows[0];
      const clergy = allowed(req.user, "clergy.view")
        ? (await db.query("SELECT id,title,name,role FROM parish_clergy WHERE status='current' ORDER BY role='parish_priest' DESC,name")).rows
        : [];
      return {
        entry: { id: r.entry.id, subject_name: r.entry.subject_name, entry_no: r.entry.entry_no, kind: r.mod.kind, register_label: r.entry.register_label },
        module: r.mod,
        selection: selection || null,
        letterhead: r.parish,
        fields: r.fields.filter((f) => !(selection?.hidden_fields || []).includes(f.key)),
        clergy,
        issued_before: (
          await db.query("SELECT reference,created_at,revoked_at,purpose FROM certificate_issues WHERE entry_id=$1 ORDER BY created_at DESC LIMIT 5", [id])
        ).rows,
      };
    }),
  );
});
const latinOnly = /[^\u0009\u000a\u000d -ÿ–-”•…]/u;
router.post("/certificates/issue", async (req, res) => {
  const tenant = certifier(req);
  const v = z
    .object({
      entry_id: uuid,
      values: z.record(z.string(), z.string().max(1200)).default({}),
      omit: z.array(z.string()).max(30).default([]),
      purpose: z.string().trim().min(2, "Choose the purpose of this certificate.").max(200),
      remarks: z.string().trim().max(500).default(""),
      signatory_name: z.string().trim().min(2, "Choose who signs the certificate.").max(200),
      signatory_title: z.string().trim().max(120).default(""),
      correction_reason: z.string().trim().max(1000).default(""),
    })
    .parse(req.body);
  res.status(201).json(
    await scoped(tenant, async (db) => {
      const r = await resolveValues(db, tenant, v.entry_id);
      const aid = (await db.query("SELECT archdiocese_id FROM tenants WHERE id=$1", [tenant])).rows[0].archdiocese_id;
      const selection = (
        await db.query("SELECT * FROM archdiocese_certificate_templates WHERE archdiocese_id=$1 AND kind=$2", [aid, r.mod.kind])
      ).rows[0];
      if (!selection)
        fail(409, `The archdiocese has not chosen a ${r.mod.title.toLowerCase()} template yet. Ask the archdiocese office to select one.`);
      const corrections: { field: string; register: string; printed: string }[] = [];
      const fields = [];
      for (const f of r.fields) {
        if ((selection.hidden_fields || []).includes(f.key)) continue;
        if (v.omit.includes(f.key)) {
          if (!f.optional) fail(400, `${f.label} must appear on the certificate.`);
          continue;
        }
        const printed = (v.values[f.key] ?? f.register_value ?? "").trim();
        if (f.required && !printed) fail(400, `${f.label} is required. Complete the register entry or enter it here.`);
        if (!f.manual && f.register_value && printed !== f.register_value)
          corrections.push({ field: f.label, register: f.register_value, printed });
        fields.push({ key: f.key, label: f.label, value: printed });
      }
      if (corrections.length && v.correction_reason.length < 10)
        fail(400, "Some values differ from the register. Give a reason (at least 10 characters) for the correction.");
      const design = designOf(templateOf(selection.template_key)!.design);
      const snapshot: CertificateSnapshot = {
        version: 2,
        template_key: selection.template_key,
        design: design.key,
        kind: r.mod.kind,
        title: selection.title || r.mod.title,
        wording: selection.wording || r.mod.wording,
        statement: r.mod.statement,
        header: {
          church: r.parish.church,
          address: r.parish.address || [r.parish.place, r.parish.state].filter(Boolean).join(", "),
          phone: r.parish.phone,
          email: r.parish.email,
          website: r.parish.website,
          forane: r.parish.forane,
          archdiocese: r.parish.archdiocese,
        },
        fields,
        purpose: v.purpose,
        remarks: v.remarks,
        validity: /marriage/i.test(v.purpose) ? "Issued for marriage: valid for six months from the date of issue." : undefined,
        signatory: { name: v.signatory_name, title: v.signatory_title || selection.signatory_title || "Parish Priest" },
        issued_on: prettyDate(new Date().toISOString().slice(0, 10)),
        place: r.parish.place || undefined,
      };
      const printedText = JSON.stringify(snapshot);
      if (latinOnly.test(printedText))
        fail(409, "Certificates currently support Latin script. A verified Unicode PDF font is required for names in other scripts.");
      const reference = "VR-" + token().slice(0, 20).toUpperCase();
      const row = (
        await db.query(
          `INSERT INTO certificate_issues(tenant_id,entry_id,template_id,template_key,kind,reference,snapshot,issued_by,purpose,signatory,corrected)
           VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,reference,created_at`,
          [tenant, r.entry.id, selection.template_key, r.mod.kind, reference, JSON.stringify({ ...snapshot, corrections, correction_reason: v.correction_reason || undefined }), req.user.id, v.purpose, v.signatory_name, corrections.length > 0],
        )
      ).rows[0];
      await audit(db, req.user, "certificate.issue", "certificate", row.id, req.requestId, {
        template: selection.template_key,
        purpose: v.purpose,
        corrected_fields: corrections.map((c) => c.field),
        reason: v.correction_reason || undefined,
      });
      return row;
    }),
  );
});
export default router;
