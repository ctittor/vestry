import { Router, type Request } from "express";
import { z } from "zod";
import { pool, audit, type DB } from "./db.js";
import { officeScoped } from "./hierarchy.js";
import { allowed, centralRole, superRole } from "./security.js";
import { clergyKinds, assignmentRoles, parishClergyRole, registryStatuses } from "../shared/clergy-registry.js";

/*
 * Archdiocese register of priests and religious (migration 020).
 *  - Kept by the archdiocese: platform administrator, archdiocese administrator and archdiocese office staff
 *    (clergy_registry.manage / clergy_registry.assign); forane administrators can view.
 *  - Assignments place a person in a parish or another place; a transfer ends one assignment and starts the next
 *    under one order. Parish assignments also create/close the person's row in that parish's clergy directory,
 *    in the same transaction, so the parish sees the change at once (with a change alert).
 *  - Records are never silently removed: deletion needs content.delete and is refused once assignments exist.
 */
const router = Router();
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optDate = date.nullable().optional().or(z.literal("").transform(() => null));
const text = (max: number) => z.string().trim().max(max).default("");
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
function need(req: Request, permission: string) {
  if (!centralRole(req.user.role) || !allowed(req.user, permission))
    fail(403, "The archdiocese register is kept by the archdiocese office.");
}
async function archdioceseOf(req: Request, requested?: unknown) {
  if (superRole(req.user.role)) {
    if (requested) return uuid.parse(requested);
    if (req.user.archdiocese_id) return req.user.archdiocese_id;
    // The super administrator starts with the first archdiocese and can switch in the page.
    return (await pool.query("SELECT default_archdiocese() AS id")).rows[0].id as string;
  }
  if (!req.user.archdiocese_id) fail(403, "Your account is not attached to an archdiocese.");
  return req.user.archdiocese_id;
}
const office = <T>(req: Request, run: (db: DB) => Promise<T>) => officeScoped({ ...req.user, tenant_id: null }, run);

const personInput = z.object({
  kind: z.enum(clergyKinds),
  title: text(60),
  name: z.string().trim().min(1).max(200),
  religious_name: text(200),
  incardination: z.enum(["diocesan", "religious", "other_diocese"]).default("diocesan"),
  congregation: text(200),
  birth_date: optDate,
  ordination_date: optDate,
  profession_date: optDate,
  final_profession_date: optDate,
  feast_day: text(100),
  native_parish: text(200),
  languages: text(200),
  qualifications: text(500),
  phone: text(40),
  email: z.union([z.email(), z.literal("")]).default(""),
  address: text(500),
  status: z.enum(registryStatuses).default("active"),
  status_date: optDate,
  notes: text(4000),
});
const placement = z
  .object({
    tenant_id: uuid.nullable().optional(),
    place: text(200),
    role: z.enum(assignmentRoles),
    start_date: date,
    order_no: text(100),
    order_date: optDate,
    remarks: text(2000),
    replace_current: z.boolean().default(false),
  })
  .refine((v) => v.tenant_id || v.place.length > 0, { message: "Choose a parish or enter the place of assignment." });

const listSql = `SELECT r.*,
  (SELECT json_agg(json_build_object('id',a.id,'role',a.role,'tenant_id',a.tenant_id,'parish',t.name,'place',a.place,'start_date',a.start_date) ORDER BY a.start_date DESC)
     FROM clergy_assignments a LEFT JOIN tenants t ON t.id=a.tenant_id WHERE a.clergy_id=r.id AND a.status='current') AS current_assignments
  FROM clergy_registry r`;

router.get("/clergy-registry", async (req, res) => {
  need(req, "clergy_registry.view");
  const aid = await archdioceseOf(req, req.query.archdiocese_id);
  const q = z
    .object({
      q: z.string().max(100).default(""),
      kind: z.enum(["", ...clergyKinds]).default(""),
      status: z.enum(["", ...registryStatuses, "unassigned"]).default(""),
      tenant_id: z.union([uuid, z.literal("")]).default(""),
      page: z.coerce.number().int().min(1).default(1),
    })
    .parse(req.query);
  const out = await office(req, async (db) => {
    const where = `WHERE r.archdiocese_id=$1 AND ($2='' OR r.name ILIKE '%'||$2||'%' OR r.religious_name ILIKE '%'||$2||'%' OR r.registry_no ILIKE '%'||$2||'%' OR r.congregation ILIKE '%'||$2||'%')
      AND ($3='' OR r.kind=$3)
      AND ($4='' OR ($4='unassigned' AND r.status='active' AND NOT EXISTS(SELECT 1 FROM clergy_assignments a WHERE a.clergy_id=r.id AND a.status='current')) OR r.status=$4)
      AND ($5='' OR EXISTS(SELECT 1 FROM clergy_assignments a WHERE a.clergy_id=r.id AND a.status='current' AND a.tenant_id::text=$5))`;
    const params = [aid, q.q, q.kind, q.status, q.tenant_id];
    const total = (await db.query(`SELECT count(*)::int AS n FROM clergy_registry r ${where}`, params)).rows[0].n;
    const items = (await db.query(`${listSql} ${where} ORDER BY r.name LIMIT 50 OFFSET $6`, [...params, (q.page - 1) * 50])).rows;
    const summary = (
      await db.query(
        `SELECT count(*) FILTER (WHERE kind IN ('priest','bishop') AND status NOT IN ('deceased','left'))::int AS priests,
           count(*) FILTER (WHERE kind='deacon' AND status NOT IN ('deceased','left'))::int AS deacons,
           count(*) FILTER (WHERE kind IN ('religious_sister','religious_brother') AND status NOT IN ('deceased','left'))::int AS religious,
           count(*) FILTER (WHERE status='active' AND NOT EXISTS(SELECT 1 FROM clergy_assignments a WHERE a.clergy_id=r.id AND a.status='current'))::int AS unassigned
         FROM clergy_registry r WHERE archdiocese_id=$1`,
        [aid],
      )
    ).rows[0];
    return { items, total, summary };
  });
  const parishes = (
    await pool.query(
      "SELECT t.id,t.name,t.code,f.name AS forane FROM tenants t LEFT JOIN foranes f ON f.id=t.forane_id WHERE t.archdiocese_id=$1 AND t.status<>'archived' AND ($2::uuid IS NULL OR t.forane_id=$2) ORDER BY t.name",
      [aid, req.user.forane_id || null],
    )
  ).rows;
  // Parishes without a current parish priest or priest in charge in their clergy directory
  // (archdiocese appointments create those directory rows, and parishes may have recorded their own).
  const filled: string[] = await office(req, async (db) =>
    (await db.query("SELECT parishes_with_parish_priest($1) AS id", [aid])).rows.map((r) => r.id),
  );
  res.json({
    ...out,
    archdioceses: superRole(req.user.role) && !req.user.archdiocese_id ? (await pool.query("SELECT id,name FROM archdioceses WHERE status<>'archived' ORDER BY name")).rows : [],
    page: q.page,
    limit: 50,
    archdiocese_id: aid,
    parishes,
    vacancies: parishes.filter((p) => !filled.includes(p.id)),
    can_manage: allowed(req.user, "clergy_registry.manage"),
    can_assign: allowed(req.user, "clergy_registry.assign"),
    can_delete: allowed(req.user, "content.delete") && allowed(req.user, "clergy_registry.manage"),
  });
});

router.get("/clergy-registry/transfers", async (req, res) => {
  need(req, "clergy_registry.view");
  const aid = await archdioceseOf(req, req.query.archdiocese_id);
  const year = /^\d{4}$/.test(String(req.query.year || "")) ? Number(req.query.year) : null;
  res.json({
    items: await office(req, async (db) =>
      (
        await db.query(
          `SELECT x.*,r.name,r.title,r.kind,r.registry_no,
             fa.role AS from_role,coalesce(ft.name,fa.place) AS from_place,ta.role AS to_role,coalesce(tt.name,ta.place) AS to_place,u.name AS created_by_name
           FROM clergy_transfers x JOIN clergy_registry r ON r.id=x.clergy_id
           LEFT JOIN clergy_assignments fa ON fa.id=x.from_assignment_id LEFT JOIN tenants ft ON ft.id=fa.tenant_id
           LEFT JOIN clergy_assignments ta ON ta.id=x.to_assignment_id LEFT JOIN tenants tt ON tt.id=ta.tenant_id
           LEFT JOIN users u ON u.id=x.created_by
           WHERE x.archdiocese_id=$1 AND ($2::int IS NULL OR extract(year FROM x.effective_date)=$2)
           ORDER BY x.effective_date DESC,x.created_at DESC LIMIT 500`,
          [aid, year],
        )
      ).rows,
    ),
  });
});

router.get("/clergy-registry/:id", async (req, res) => {
  need(req, "clergy_registry.view");
  const id = uuid.parse(req.params.id);
  const out = await office(req, async (db) => {
    const person = (await db.query("SELECT r.*,c.name AS created_by_name,u.name AS updated_by_name FROM clergy_registry r LEFT JOIN users c ON c.id=r.created_by LEFT JOIN users u ON u.id=r.updated_by WHERE r.id=$1", [id])).rows[0];
    if (!person) fail(404, "Record not found in your archdiocese.");
    const assignments = (
      await db.query(
        "SELECT a.*,t.name AS parish,u.name AS created_by_name FROM clergy_assignments a LEFT JOIN tenants t ON t.id=a.tenant_id LEFT JOIN users u ON u.id=a.created_by WHERE a.clergy_id=$1 ORDER BY a.status='current' DESC,a.start_date DESC",
        [id],
      )
    ).rows;
    const transfers = (await db.query("SELECT * FROM clergy_transfers WHERE clergy_id=$1 ORDER BY effective_date DESC", [id])).rows;
    return { person, assignments, transfers };
  });
  res.json(out);
});

router.post("/clergy-registry", async (req, res) => {
  need(req, "clergy_registry.manage");
  const aid = await archdioceseOf(req, req.body?.archdiocese_id);
  const v = personInput.parse(req.body);
  const row = await office(req, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('clergy_registry:'||$1))", [aid]);
    const prefix = v.kind === "religious_sister" ? "RS" : v.kind === "religious_brother" ? "RB" : v.kind === "deacon" ? "DN" : "PR";
    const next = (
      await db.query("SELECT coalesce(max(substring(registry_no from '[0-9]+$')::int),0)+1 AS n FROM clergy_registry WHERE archdiocese_id=$1 AND registry_no LIKE $2||'-%'", [aid, prefix])
    ).rows[0].n;
    const registryNo = `${prefix}-${String(next).padStart(4, "0")}`;
    const cols = Object.keys(v);
    return (
      await db.query(
        `INSERT INTO clergy_registry(archdiocese_id,registry_no,created_by,updated_by,${cols.join(",")}) VALUES($1,$2,$3,$3,${cols.map((_, i) => "$" + (i + 4)).join(",")}) RETURNING *`,
        [aid, registryNo, req.user.id, ...cols.map((c) => (v as any)[c])],
      )
    ).rows[0];
  });
  await securityLog(req, "clergy_registry.create", row.id);
  res.status(201).json(row);
});

router.patch("/clergy-registry/:id", async (req, res) => {
  need(req, "clergy_registry.manage");
  const id = uuid.parse(req.params.id);
  const v = personInput.partial().parse(req.body);
  const cols = Object.keys(v).filter((k) => (v as any)[k] !== undefined);
  if (!cols.length) fail(400, "Nothing to update.");
  const row = await office(req, async (db) => {
    const r = (
      await db.query(
        `UPDATE clergy_registry SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_by=$${cols.length + 2},updated_at=now() WHERE id=$1 RETURNING *`,
        [id, ...cols.map((c) => (v as any)[c]), req.user.id],
      )
    ).rows[0];
    if (!r) fail(404, "Record not found in your archdiocese.");
    // Keep the parish directories in step with the register (names, titles and contact details).
    for (const a of (await db.query("SELECT tenant_id,parish_clergy_id FROM clergy_assignments WHERE clergy_id=$1 AND status='current' AND tenant_id IS NOT NULL AND parish_clergy_id IS NOT NULL", [id])).rows) {
      await asParish(db, a.tenant_id, () =>
        db.query(
          "UPDATE parish_clergy SET name=$2,title=$3,congregation=$4,ordination_date=$5,birth_date=$6,feast_day=$7,phone=$8,email=$9,languages=$10,updated_at=now() WHERE id=$1",
          [a.parish_clergy_id, displayName(r), r.title, r.congregation, r.ordination_date || r.final_profession_date, r.birth_date, r.feast_day, r.phone, r.email, r.languages],
        ),
      );
    }
    return r;
  });
  await securityLog(req, "clergy_registry.update", id);
  res.json(row);
});

router.delete("/clergy-registry/:id", async (req, res) => {
  need(req, "clergy_registry.manage");
  if (!allowed(req.user, "content.delete")) fail(403, "Your account cannot delete records.");
  const id = uuid.parse(req.params.id);
  await office(req, async (db) => {
    const used = (await db.query("SELECT count(*)::int AS n FROM clergy_assignments WHERE clergy_id=$1", [id])).rows[0].n;
    if (used) fail(409, "This person has assignment history. Set the status to Left or Deceased instead of deleting.");
    const r = await db.query("DELETE FROM clergy_registry WHERE id=$1 RETURNING id", [id]);
    if (!r.rowCount) fail(404, "Record not found in your archdiocese.");
  });
  await securityLog(req, "clergy_registry.delete", id);
  res.json({ ok: true });
});

// ---- Assignments and transfers ----
const displayName = (r: { name: string; religious_name?: string }) => (r.religious_name ? `${r.name} (${r.religious_name})` : r.name);
/** Runs parish-directory statements inside the office transaction with the parish as tenant context. */
async function asParish<T>(db: DB, tenantId: string, run: () => Promise<T>): Promise<T> {
  await db.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
  try {
    return await run();
  } finally {
    await db.query("SELECT set_config('app.tenant_id','',true)");
  }
}
async function place(db: DB, req: Request, person: any, p: z.infer<typeof placement>) {
  if (p.tenant_id) {
    const parish = (await db.query("SELECT id,name FROM tenants WHERE id=$1 AND archdiocese_id=$2 AND status<>'archived'", [p.tenant_id, person.archdiocese_id])).rows[0];
    if (!parish) fail(404, "Parish not found in this archdiocese.");
    if (["parish_priest", "priest_in_charge"].includes(p.role)) {
      if (!["priest", "bishop"].includes(person.kind)) fail(400, "Only a priest can be parish priest or priest in charge.");
      const holder = (
        await db.query(
          "SELECT a.id,r.title,r.name FROM clergy_assignments a JOIN clergy_registry r ON r.id=a.clergy_id WHERE a.tenant_id=$1 AND a.status='current' AND a.role IN ('parish_priest','priest_in_charge') FOR UPDATE OF a",
          [p.tenant_id],
        )
      ).rows[0];
      // The parish may also have recorded its own parish priest before the register existed.
      const local = await asParish(db, p.tenant_id, async () =>
        (
          await db.query(
            "SELECT id,title,name FROM parish_clergy WHERE status='current' AND role IN ('parish_priest','priest_in_charge') AND assignment_id IS NULL FOR UPDATE",
          )
        ).rows[0],
      );
      const current = holder || local;
      if (current && !p.replace_current)
        fail(409, `${[current.title, current.name].filter(Boolean).join(" ")} is the current parish priest of ${parish.name}. Transfer him first, or choose “Replace the current parish priest”.`);
      const successor = `Succeeded by ${[person.title, person.name].filter(Boolean).join(" ")}`;
      if (holder) await end(db, req, holder.id, p.start_date, "replaced", successor);
      if (local)
        await asParish(db, p.tenant_id, async () => {
          await db.query("UPDATE parish_clergy SET status='former',end_date=greatest(coalesce(start_date,$2::date),$2::date),updated_at=now() WHERE id=$1", [local.id, p.start_date]);
          await audit(db, { id: req.user.id, tenant_id: p.tenant_id! }, "parish_clergy.update", "parish_clergy", local.id, req.requestId, { reason: successor });
        });
    }
  }
  const a = (
    await db.query(
      "INSERT INTO clergy_assignments(archdiocese_id,clergy_id,tenant_id,place,role,start_date,order_no,order_date,remarks,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
      [person.archdiocese_id, person.id, p.tenant_id || null, p.place, p.role, p.start_date, p.order_no, p.order_date || null, p.remarks, req.user.id],
    )
  ).rows[0];
  if (p.tenant_id) {
    const role = parishClergyRole(p.role, person.kind);
    const pc = await asParish(db, p.tenant_id, async () => {
      if (role === "parish_priest")
        await db.query("UPDATE parish_clergy SET status='former',end_date=coalesce(end_date,$2),updated_at=now() WHERE tenant_id=$1 AND role='parish_priest' AND status='current'", [
          p.tenant_id,
          p.start_date,
        ]);
      const row = (
        await db.query(
          `INSERT INTO parish_clergy(tenant_id,name,title,role,congregation,ordination_date,birth_date,feast_day,phone,email,languages,start_date,status,notes,registry_id,assignment_id)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'current',$13,$14,$15) RETURNING id`,
          [
            p.tenant_id, displayName(person), person.title, role, person.congregation, person.ordination_date || person.final_profession_date, person.birth_date,
            person.feast_day, person.phone, person.email, person.languages, p.start_date,
            `Appointed by the archdiocese${p.order_no ? `, order ${p.order_no}` : ""}.`, person.id, a.id,
          ],
        )
      ).rows[0];
      await audit(db, { id: req.user.id, tenant_id: p.tenant_id! }, "parish_clergy.create", "parish_clergy", row.id, req.requestId, {
        appointment: p.role,
        order_no: p.order_no,
        reason: p.remarks || `Archdiocese appointment of ${displayName(person)}`,
      });
      return row;
    });
    await db.query("UPDATE clergy_assignments SET parish_clergy_id=$2 WHERE id=$1", [a.id, pc.id]);
    a.parish_clergy_id = pc.id;
  }
  return a;
}
async function end(db: DB, req: Request, assignmentId: string, endDate: string, reason: string, remarks: string) {
  const a = (await db.query("SELECT * FROM clergy_assignments WHERE id=$1 FOR UPDATE", [assignmentId])).rows[0];
  if (!a) fail(404, "Assignment not found.");
  if (a.status !== "current") fail(409, "This assignment has already ended.");
  if (endDate < a.start_date) fail(400, "The end date is before the assignment began.");
  await db.query(
    "UPDATE clergy_assignments SET status='completed',end_date=$2,ended_reason=$3,remarks=CASE WHEN $4='' THEN remarks ELSE concat_ws(' · ',nullif(remarks,''),$4) END,updated_at=now() WHERE id=$1",
    [a.id, endDate, reason, remarks],
  );
  if (a.tenant_id && a.parish_clergy_id)
    await asParish(db, a.tenant_id, async () => {
      await db.query("UPDATE parish_clergy SET status='former',end_date=$2,updated_at=now() WHERE id=$1 AND status='current'", [a.parish_clergy_id, endDate]);
      await audit(db, { id: req.user.id, tenant_id: a.tenant_id }, "parish_clergy.update", "parish_clergy", a.parish_clergy_id, req.requestId, {
        ended: reason,
        reason: remarks || `Archdiocese ended the assignment (${reason})`,
      });
    });
  return a;
}
async function personOf(db: DB, id: string) {
  const p = (await db.query("SELECT * FROM clergy_registry WHERE id=$1 FOR UPDATE", [id])).rows[0];
  if (!p) fail(404, "Record not found in your archdiocese.");
  if (["deceased", "left"].includes(p.status)) fail(409, "This person is recorded as deceased or left; assignments are closed.");
  return p;
}

router.post("/clergy-registry/:id/assign", async (req, res) => {
  need(req, "clergy_registry.assign");
  const id = uuid.parse(req.params.id);
  const v = placement.parse(req.body);
  const a = await office(req, async (db) => place(db, req, await personOf(db, id), v));
  await securityLog(req, "clergy_registry.assign", id);
  res.status(201).json(a);
});

router.post("/clergy-registry/:id/transfer", async (req, res) => {
  need(req, "clergy_registry.assign");
  const id = uuid.parse(req.params.id);
  const v = z
    .object({ from_assignment_id: uuid, to: placement, reason: text(2000) })
    .parse(req.body);
  const out = await office(req, async (db) => {
    const person = await personOf(db, id);
    const from = (await db.query("SELECT * FROM clergy_assignments WHERE id=$1 AND clergy_id=$2", [v.from_assignment_id, id])).rows[0];
    if (!from) fail(404, "Current assignment not found.");
    if (v.to.tenant_id && v.to.tenant_id === from.tenant_id && v.to.role === from.role) fail(400, "The new assignment is the same as the current one.");
    // The previous assignment ends the day before the new one begins (or the same day for a same-day order).
    const prevDay = (await db.query("SELECT greatest($1::date - 1, $2::date)::text AS d", [v.to.start_date, from.start_date])).rows[0].d;
    await end(db, req, from.id, prevDay, "transfer", v.reason);
    const to = await place(db, req, person, v.to);
    const x = (
      await db.query(
        "INSERT INTO clergy_transfers(archdiocese_id,clergy_id,from_assignment_id,to_assignment_id,effective_date,order_no,order_date,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",
        [person.archdiocese_id, id, from.id, to.id, v.to.start_date, v.to.order_no, v.to.order_date || null, v.reason, req.user.id],
      )
    ).rows[0];
    return { transfer: x, assignment: to };
  });
  await securityLog(req, "clergy_registry.transfer", id);
  res.status(201).json(out);
});

router.post("/clergy-assignments/:id/end", async (req, res) => {
  need(req, "clergy_registry.assign");
  const v = z
    .object({
      end_date: date,
      reason: z.enum(["retirement", "completed", "studies", "leave", "death", "other"]),
      remarks: text(2000),
      // Optionally update the person's status at the same time (for example Retired).
      status: z.enum(registryStatuses).optional(),
    })
    .parse(req.body);
  const a = await office(req, async (db) => {
    const ended = await end(db, req, uuid.parse(req.params.id), v.end_date, v.reason, v.remarks);
    if (v.status) await db.query("UPDATE clergy_registry SET status=$2,status_date=$3,updated_by=$4,updated_at=now() WHERE id=$1", [ended.clergy_id, v.status, v.end_date, req.user.id]);
    return ended;
  });
  await securityLog(req, "clergy_registry.assignment_end", a.clergy_id);
  res.json({ ok: true });
});

async function securityLog(req: Request, action: string, id: string) {
  await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [req.user.id, `${action}:${id}`, req.requestId]);
}

export default router;
