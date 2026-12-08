import { Router, type Request } from "express";
import { z } from "zod";
import { hash } from "@node-rs/argon2";
import { pool } from "./db.js";
import { officeScoped } from "./hierarchy.js";
import { superRole, archdioceseOffice } from "./security.js";

/*
 * Archdioceses (migration 023). The super administrator provisions and governs every archdiocese
 * (archdiocese, archeparchy, major archeparchy, diocese or eparchy of any rite), so one Vestry installation
 * can serve any Catholic Church. The Overseer and the super administrator see all of them; an archdiocese
 * office sees its own profile. Everything inside an archdiocese (foranes, parishes, sub-parishes, units,
 * registers, bookings…) works exactly as before.
 */
const router = Router();
const uuid = z.string().uuid();
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
const kinds = ["archdiocese", "archeparchy", "major_archeparchy", "diocese", "eparchy", "vicariate", "other"] as const;
const rites = ["latin", "syro_malabar", "syro_malankara", "other"] as const;
const text = (max: number) => z.string().trim().max(max).default("");
const profile = z.object({
  name: z.string().trim().min(2, "Enter the archdiocese name.").max(200),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{1,23}$/, "Use 2–24 capital letters, digits or hyphens, e.g. TCR or ERNAKULAM-ANGAMALY.")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  short_name: text(80),
  kind: z.enum(kinds).default("archdiocese"),
  rite: z.enum(rites).default("latin"),
  province: text(200),
  see_city: text(120),
  cathedral: text(200),
  head_title: text(80),
  head_name: text(200),
  auxiliaries: text(500),
  established: text(80),
  address: text(500),
  phone: text(80),
  email: z.union([z.email(), z.literal("")]).default(""),
  website: z.union([z.url().max(300), z.literal("")]).default(""),
  notes: text(2000),
});
const fields = Object.keys(profile.shape).filter((k) => k !== "code") as (keyof z.infer<typeof profile>)[];
function superOnly(req: Request, write = false) {
  if (write ? req.user.role !== "platform_admin" : !superRole(req.user.role))
    fail(403, write ? "Only the super administrator adds or changes archdioceses." : "Only the super administrator and Overseer see every archdiocese.");
}
async function log(req: Request, action: string, id: string) {
  await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [req.user.id, `${action}:${id}`, req.requestId]);
}
const conflict = (e: any) => {
  if (e?.code === "23505") fail(409, /code/.test(e.constraint || "") ? "Another archdiocese already uses this code." : "An archdiocese with this name already exists.");
  throw e;
};

/** Every archdiocese with its totals (super administrator and Overseer). */
router.get("/archdioceses", async (req, res) => {
  superOnly(req);
  const rows = await officeScoped({ ...req.user, role: "platform_admin", archdiocese_id: null, forane_id: null, tenant_id: null }, async (db) => {
    const list = (
      await db.query(
        `SELECT a.*,
           (SELECT count(*)::int FROM foranes f WHERE f.archdiocese_id=a.id AND f.status='active') AS foranes,
           (SELECT count(*)::int FROM tenants t WHERE t.archdiocese_id=a.id AND t.status<>'archived') AS parishes,
           (SELECT count(*)::int FROM users u WHERE u.active AND (u.archdiocese_id=a.id OR u.tenant_id IN (SELECT id FROM tenants WHERE archdiocese_id=a.id))) AS users,
           (SELECT count(*)::int FROM users u WHERE u.active AND u.role='archdiocese_admin' AND u.archdiocese_id=a.id) AS administrators,
           (SELECT count(*)::int FROM clergy_registry c WHERE c.archdiocese_id=a.id AND c.status='active') AS clergy
         FROM archdioceses a ORDER BY (a.status='archived'),a.name`,
      )
    ).rows;
    const counts = new Map((await db.query("SELECT * FROM archdiocese_member_counts()")).rows.map((r) => [r.archdiocese_id, r]));
    return list.map((a) => ({ ...a, households: Number(counts.get(a.id)?.households || 0), members: Number(counts.get(a.id)?.members || 0) }));
  });
  res.json({ items: rows, can_manage: req.user.role === "platform_admin" });
});
/** One archdiocese profile: the super administrator, the Overseer, or that archdiocese's own offices. */
router.get("/archdioceses/:id", async (req, res) => {
  const id = uuid.parse(req.params.id);
  const ownOffice = (archdioceseOffice(req.user.role) || req.user.role === "forane_admin") && req.user.archdiocese_id === id;
  if (!superRole(req.user.role) && !ownOffice) fail(403, "You may only see your own archdiocese.");
  const row = (await pool.query("SELECT * FROM archdioceses WHERE id=$1", [id])).rows[0];
  if (!row) fail(404, "Archdiocese not found.");
  res.json(row);
});
router.post("/archdioceses", async (req, res) => {
  superOnly(req, true);
  const v = profile
    .extend({
      admin: z
        .object({ name: z.string().trim().min(1).max(200), email: z.email(), password: z.string().min(14, "The temporary password needs at least 14 characters.").max(200) })
        .optional(),
    })
    .parse(req.body);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cols = ["code", ...fields];
    const row = (
      await client.query(
        `INSERT INTO archdioceses(${cols.join(",")}) VALUES(${cols.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`,
        cols.map((c) => (c === "code" ? v.code || null : (v as any)[c])),
      ).catch(conflict)
    ).rows[0];
    let admin = null;
    if (v.admin) {
      // The first archdiocese administrator signs in with a temporary password and must choose a new one.
      admin = (
        await client
          .query(
            "INSERT INTO users(name,email,role,archdiocese_id,password_hash,must_change_password) VALUES($1,lower($2),'archdiocese_admin',$3,$4,true) RETURNING id,name,email",
            [v.admin.name, v.admin.email, row.id, await hash(v.admin.password)],
          )
          .catch((e) => {
            if (e?.code === "23505") fail(409, "That email address already has a Vestry account.");
            throw e;
          })
      ).rows[0];
    }
    await client.query("COMMIT");
    await log(req, "archdiocese.created", row.id);
    if (admin) await log(req, "archdiocese.account_created", admin.id);
    res.status(201).json({ ...row, admin });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
});
router.patch("/archdioceses/:id", async (req, res) => {
  superOnly(req, true);
  const id = uuid.parse(req.params.id);
  const v = profile.partial().extend({ status: z.enum(["active", "suspended", "archived"]).optional() }).parse(req.body);
  const sets: string[] = [];
  const vals: unknown[] = [id];
  for (const [k, val] of Object.entries(v)) {
    if (val === undefined) continue;
    vals.push(val);
    sets.push(`${k}=$${vals.length}`);
  }
  if (!sets.length) fail(400, "Nothing to change.");
  if (v.status === "archived") {
    const live = (await pool.query("SELECT count(*)::int AS n FROM tenants WHERE archdiocese_id=$1 AND status<>'archived'", [id])).rows[0].n;
    if (live) fail(409, `Archive or move its ${live} parish${live === 1 ? "" : "es"} first.`);
  }
  const row = (await pool.query(`UPDATE archdioceses SET ${sets.join(",")},updated_at=now() WHERE id=$1 RETURNING *`, vals).catch(conflict)).rows[0];
  if (!row) fail(404, "Archdiocese not found.");
  if (v.status && v.status !== "active") {
    // Suspension makes the archdiocese read-only; signed-in sessions continue but cannot change anything.
    await log(req, `archdiocese.status_${v.status}`, id);
  } else await log(req, "archdiocese.updated", id);
  res.json(row);
});
/** Only an empty archdiocese (no foranes, parishes, accounts or register) can be deleted. */
router.delete("/archdioceses/:id", async (req, res) => {
  superOnly(req, true);
  const id = uuid.parse(req.params.id);
  const used = await officeScoped({ ...req.user, role: "platform_admin", archdiocese_id: null, tenant_id: null }, async (db) =>
    (
      await db.query(
        `SELECT (SELECT count(*) FROM tenants WHERE archdiocese_id=$1)+(SELECT count(*) FROM foranes WHERE archdiocese_id=$1)
          +(SELECT count(*) FROM users WHERE archdiocese_id=$1)+(SELECT count(*) FROM clergy_registry WHERE archdiocese_id=$1) AS n`,
        [id],
      )
    ).rows[0].n,
  );
  if (Number(used)) fail(409, "This archdiocese has foranes, parishes, accounts or register records. Archive it instead.");
  if ((await pool.query("SELECT count(*)::int AS n FROM archdioceses WHERE status<>'archived'")).rows[0].n <= 1)
    fail(409, "Vestry needs at least one archdiocese.");
  const out = await pool.query("DELETE FROM archdioceses WHERE id=$1", [id]).catch((e) => {
    if (e?.code === "23503") fail(409, "This archdiocese is still referenced by other records. Archive it instead.");
    throw e;
  });
  if (!out.rowCount) fail(404, "Archdiocese not found.");
  await log(req, "archdiocese.deleted", id);
  res.json({ ok: true });
});

export default router;
