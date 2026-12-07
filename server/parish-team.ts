import { Router, type Request } from "express";
import { z } from "zod";
import { pool, scoped, audit, type DB } from "./db.js";
import { officeScoped, visibleParish } from "./hierarchy.js";
import { allowed, centralRole } from "./security.js";
import { photoRoutes } from "./parish-life.js";
import { teamCategories } from "../shared/parish-team.js";

/*
 * Parish trustees, administrators, office staff, parish council and committees (migration 021).
 *  - Parish authorities (team.manage: administrator, parish priest, secretary) keep the list; other parish office
 *    roles can view it (team.view). Unit and catechism roles never see it.
 *  - Archdiocese and forane offices see each parish's current team read-only, without opening the parish
 *    (GET /team/parish/:id); opening the parish lets them manage it under the usual oversight rules.
 *  - People are moved to "former" at the end of their term instead of being deleted, keeping the history.
 */
const router = Router();
const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const optionalDate = z
  .union([isoDate, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => v || null);
const short = (max: number) => z.string().trim().max(max).default("");
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
function need(req: Request, permission: string) {
  if (!req.user.tenant_id) fail(403, "Select an authorised parish before accessing its records.");
  if (!allowed(req.user, permission)) fail(403, "Your role does not permit this action.");
  return req.user.tenant_id;
}
const input = z.object({
  category: z.enum(teamCategories),
  position: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(200),
  person_id: uuid.nullable().optional().or(z.literal("").transform(() => null)),
  phone: short(40),
  email: z.union([z.email(), z.literal("")]).default(""),
  address: short(500),
  term_start: optionalDate,
  term_end: optionalDate,
  status: z.enum(["current", "former"]).default("current"),
  sort_order: z.coerce.number().int().min(0).max(999).default(0),
  notes: short(2000),
});
const order = `ORDER BY t.status, array_position($1::text[], t.category), t.sort_order, t.name`;
const listSql = (where: string) =>
  `SELECT t.*,p.membership_no,u.name AS updated_by_name FROM parish_team t LEFT JOIN persons p ON p.id=t.person_id LEFT JOIN users u ON u.id=t.updated_by ${where} ${order}`;

router.get("/team", async (req, res) => {
  const tenant = need(req, "team.view");
  const status = z.enum(["current", "former", "all"]).default("current").parse(req.query.status || "current");
  res.json(
    await scoped(tenant, async (db) => {
      const items = (await db.query(listSql("WHERE ($2='all' OR t.status=$2)"), [teamCategories, status])).rows;
      const counts = (await db.query("SELECT status,count(*)::int AS n FROM parish_team GROUP BY status")).rows;
      return {
        items,
        counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
        can_manage: allowed(req.user, "team.manage"),
        can_delete: allowed(req.user, "team.manage") && (req.user.role !== "archdiocese_staff" || allowed(req.user, "content.delete")),
      };
    }),
  );
});

async function save(req: Request, id?: string) {
  const tenant = need(req, "team.manage");
  const v = input.parse(req.body);
  if (v.term_start && v.term_end && v.term_end < v.term_start) fail(400, "The term must end after it begins.");
  if (v.status === "former" && !v.term_end) v.term_end = new Date().toISOString().slice(0, 10);
  return scoped(tenant, async (db) => {
    if (v.person_id && !(await db.query("SELECT 1 FROM persons WHERE id=$1", [v.person_id])).rowCount) fail(400, "That member is not in this parish.");
    const cols = Object.keys(v) as (keyof typeof v)[];
    const values = cols.map((k) => v[k]);
    const row = id
      ? (
          await db.query(
            `UPDATE parish_team SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_by=$${cols.length + 2},updated_at=now() WHERE id=$1 RETURNING *`,
            [id, ...values, req.user.id],
          )
        ).rows[0]
      : (
          await db.query(
            `INSERT INTO parish_team(tenant_id,created_by,updated_by,${cols.join(",")}) VALUES($1,$2,$2,${cols.map((_, i) => "$" + (i + 3)).join(",")}) RETURNING *`,
            [tenant, req.user.id, ...values],
          )
        ).rows[0];
    if (!row) fail(404, "Team member not found.");
    await audit(db, req.user, id ? "parish_team.update" : "parish_team.create", "parish_team", row.id, req.requestId, {
      category: row.category,
      position: row.position,
      status: row.status,
    });
    return row;
  });
}
router.post("/team", async (req, res) => res.status(201).json(await save(req)));
router.patch("/team/:id", async (req, res) => res.json(await save(req, uuid.parse(req.params.id))));

// End a term: the person moves to former members of the team.
router.post("/team/:id/end", async (req, res) => {
  const tenant = need(req, "team.manage");
  const { term_end } = z.object({ term_end: isoDate }).parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const row = (
        await db.query(
          "UPDATE parish_team SET status='former',term_end=greatest($2::date,coalesce(term_start,$2::date)),updated_by=$3,updated_at=now() WHERE id=$1 AND status='current' RETURNING *",
          [uuid.parse(req.params.id), term_end, req.user.id],
        )
      ).rows[0];
      if (!row) fail(404, "Current team member not found.");
      await audit(db, req.user, "parish_team.update", "parish_team", row.id, req.requestId, { ended: row.term_end });
      return row;
    }),
  );
});
router.delete("/team/:id", async (req, res) => {
  const tenant = need(req, "team.manage");
  res.json(
    await scoped(tenant, async (db) => {
      const id = uuid.parse(req.params.id);
      const row = (await db.query("DELETE FROM parish_team WHERE id=$1 RETURNING id,position,name", [id])).rows[0];
      if (!row) fail(404, "Team member not found.");
      await db.query("DELETE FROM profile_photos WHERE kind='team' AND entity_id=$1", [id]);
      await audit(db, req.user, "parish_team.delete", "parish_team", id, req.requestId, { position: row.position });
      return { ok: true };
    }),
  );
});
photoRoutes(router, "team", "team", "parish_team", "team.view", "team.manage");

// ---- Archdiocese and forane view of a parish's team (read-only, current members) ----
async function parishInScope(req: Request, id: string) {
  if (req.user.tenant_id === id && allowed(req.user, "team.view")) return;
  if (!centralRole(req.user.role) || !allowed(req.user, "team.view")) fail(403, "Only the parish and its archdiocese and forane offices can see the parish team.");
  const parish = await officeScoped({ ...req.user, tenant_id: null }, (db) => visibleParish(db, req.user, id));
  if (!parish) fail(404, "Parish not found in your jurisdiction.");
}
router.get("/team/parish/:id", async (req, res) => {
  const id = uuid.parse(req.params.id);
  await parishInScope(req, id);
  const out = await scoped(id, async (db) => {
    const items = (
      await db.query(
        `SELECT t.id,t.category,t.position,t.name,t.phone,t.email,t.term_start,t.term_end,t.photo_version FROM parish_team t WHERE t.status='current' ${order}`,
        [teamCategories],
      )
    ).rows;
    if (req.user.tenant_id !== id)
      await db.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [req.user.id, `parish_team.view:${id}`, req.requestId]);
    return items;
  });
  const parish = (await pool.query("SELECT name,code FROM tenants WHERE id=$1", [id])).rows[0];
  res.json({ parish, items: out });
});
router.get("/team/parish/:id/:member/photo", async (req, res) => {
  const id = uuid.parse(req.params.id);
  await parishInScope(req, id);
  const image = await scoped(id, async (db) => {
    const row = (await db.query("SELECT image FROM profile_photos WHERE kind='team' AND entity_id=$1", [uuid.parse(req.params.member)])).rows[0];
    if (!row) fail(404, "Photo not found.");
    return row.image;
  });
  res.type("image/webp").set("Cache-Control", "private, max-age=300").set("Content-Disposition", "inline").send(image);
});

export default router;
