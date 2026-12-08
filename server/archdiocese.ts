import { Router } from "express";
import { z } from "zod";
import { hash } from "@node-rs/argon2";
import { pool, scoped, audit } from "./db.js";
import { allowed, centralRole, token, digest, roles, staffAdjustable, superRole } from "./security.js";
import { deliverToken } from "./mail.js";

const router = Router();
const uuid = z.string().uuid();
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
router.get("/archdiocese/overview", async (req, res) => {
  if (!centralRole(req.user.role))
    fail(403, "Central administration required.");
  const page = z.coerce.number().int().min(1).default(1).parse(req.query.page);
  const q = z.string().max(200).default("").parse(req.query.q);
  const params = [
    req.user.archdiocese_id || null,
    "%" + q + "%",
    req.user.forane_id || null,
  ];
  const filter =
    "WHERE ($1::uuid IS NULL OR t.archdiocese_id=$1) AND (t.name ILIKE $2 OR t.code ILIKE $2 OR t.place ILIKE $2) AND ($3::uuid IS NULL OR t.forane_id=$3)";
  const total = Number(
    (await pool.query(`SELECT count(*) FROM tenants t ${filter}`, params)).rows[0]
      .count,
  );
  // Real directory parishes carry their source and any placeholder hint in settings.directory.
  const parishes = (
    await pool.query(
      `SELECT t.id,t.name,t.code,t.status,t.forane_id,t.archdiocese_id,t.place,
         coalesce(a.short_name,a.name) AS archdiocese,
         t.settings->'directory'->>'hint' AS directory_hint,t.settings->'directory'->>'source' AS directory_source
       FROM tenants t JOIN archdioceses a ON a.id=t.archdiocese_id ${filter} ORDER BY t.name,t.id LIMIT 25 OFFSET $4`,
      [...params, (page - 1) * 25],
    )
  ).rows;
  // Counts are read inside each parish's own RLS scope; the 25 small reads run concurrently.
  const items = await Promise.all(
    parishes.map((parish) =>
      scoped(parish.id, async (db) => ({
        ...parish,
        ...(
          await db.query(
            `SELECT
    (SELECT count(*)::int FROM parish_units) AS units,
    (SELECT count(*)::int FROM households) AS households,
    (SELECT count(*)::int FROM persons) AS members,
    (SELECT count(*)::int FROM households WHERE unit_id IS NULL) AS unassigned_households,
    (SELECT count(*)::int FROM persons WHERE household_id IS NULL) AS unassigned_members,
    (SELECT count(*)::int FROM users WHERE tenant_id=$1) AS staff`,
            [parish.id],
          )
        ).rows[0],
      })),
    ),
  );
  res.json({ items, total, page, limit: 25 });
});
router.get("/archdiocese/users", async (req, res) => {
  if (!superRole(req.user.role))
    fail(403, "Super administrator required.");
  res.json({
    items: (
      await pool.query(
        "SELECT u.id,u.name,u.email,u.role,u.archdiocese_id,a.name AS archdiocese,u.active,u.mfa_enabled,u.permissions,u.denied_permissions FROM users u LEFT JOIN archdioceses a ON a.id=u.archdiocese_id WHERE u.role IN ('platform_admin','overseer','archdiocese_admin','archdiocese_staff') AND ($1::uuid IS NULL OR u.archdiocese_id=$1 OR u.role IN ('platform_admin','overseer')) ORDER BY (u.role='platform_admin') DESC,(u.role='overseer') DESC,(u.role='archdiocese_admin') DESC,u.name",
        [req.user.archdiocese_id || null],
      )
    ).rows,
    archdioceses: (
      await pool.query("SELECT id,name FROM archdioceses WHERE status<>'archived' ORDER BY name")
    ).rows,
    staff_defaults: roles.archdiocese_staff,
    staff_adjustable: staffAdjustable,
  });
});
router.post("/archdiocese/users", async (req, res) => {
  if (req.user.role !== "platform_admin")
    fail(403, "Super administrator required.");
  const v = z
    .object({
      name: z.string().trim().min(1).max(200),
      email: z.email(),
      archdiocese_id: uuid.optional(),
      role: z.enum(["archdiocese_admin", "archdiocese_staff", "overseer"]).default("archdiocese_admin"),
      password: z.string().min(14).max(200),
    })
    .parse(req.body);
  // Overseers see every archdiocese; archdiocese accounts belong to one.
  if (v.role !== "overseer" && !v.archdiocese_id) fail(400, "Choose the archdiocese for this account.");
  const archdioceseId = v.role === "overseer" ? null : v.archdiocese_id;
  const passwordHash = await hash(v.password);
  const row = await scoped("", async (db) => {
    const result = (
      await db.query(
        // New office staff choose their own password at first sign-in.
        "INSERT INTO users(name,email,role,archdiocese_id,password_hash,must_change_password) VALUES($1,lower($2),$3,$4,$5,$6) RETURNING id,name,email,role",
        [v.name, v.email, v.role, archdioceseId, passwordHash, v.role !== "archdiocese_admin"],
      )
    ).rows[0];
    await db.query(
      "INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)",
      [req.user.id, "archdiocese.account_created:" + result.id, req.requestId],
    );
    return result;
  });
  res.status(201).json(row);
});
router.patch("/archdiocese/users/:id", async (req, res) => {
  if (req.user.role !== "platform_admin")
    fail(403, "Super administrator required.");
  const perm = z.enum(staffAdjustable as [string, ...string[]]);
  const v = z
    .object({
      active: z.boolean().optional(),
      // Staff accounts only: individual grants and removals controlled by the super administrator.
      permissions: z.array(perm).max(100).optional(),
      denied_permissions: z.array(perm).max(100).optional(),
    })
    .parse(req.body);
  const active = v.active;
  const row = await scoped("", async (db) => {
    const current = (
      await db.query("SELECT id,role,active FROM users WHERE id=$1 AND role IN ('archdiocese_admin','archdiocese_staff','overseer')", [uuid.parse(req.params.id)])
    ).rows[0];
    if (!current) fail(404, "Archdiocese account not found.");
    if ((v.permissions || v.denied_permissions) && current.role !== "archdiocese_staff")
      fail(400, "Individual permissions are set for archdiocese staff accounts only.");
    const result = (
      await db.query(
        "UPDATE users SET active=coalesce($1,active),permissions=coalesce($3,permissions),denied_permissions=coalesce($4,denied_permissions) WHERE id=$2 RETURNING id,active,permissions,denied_permissions",
        [active ?? null, current.id, v.permissions ? [...new Set(v.permissions)] : null, v.denied_permissions ? [...new Set(v.denied_permissions)] : null],
      )
    ).rows[0];
    if (v.permissions || v.denied_permissions) {
      // Permissions are read on every request, so the change applies immediately without signing out.
      await db.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [
        req.user.id,
        "archdiocese.staff_permissions_changed:" + result.id,
        req.requestId,
      ]);
      return result;
    }
    if (active === undefined || active === current.active) return result;
    await db.query("DELETE FROM sessions WHERE user_id=$1", [result.id]);
    await db.query(
      "UPDATE account_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL",
      [result.id],
    );
    await db.query(
      "INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)",
      [
        req.user.id,
        "archdiocese.account_status_changed:" + result.id + ":" + active,
        req.requestId,
      ],
    );
    return result;
  });
  res.json(row);
});
router.post("/parish-admin/reset", async (req, res) => {
  if (!centralRole(req.user.role) || !req.user.tenant_id)
    fail(403, "Select a parish first.");
  if (!allowed(req.user, "users.manage")) fail(403, "Your account cannot reset parish logins.");
  const { id } = z.object({ id: uuid }).parse(req.body);
  await scoped(req.user.tenant_id, async (db) => {
    const user = (
      await db.query(
        "SELECT email,active,password_hash FROM users WHERE id=$1 AND tenant_id=$2",
        [id, req.user.tenant_id],
      )
    ).rows[0];
    if (!user) fail(404, "Parish staff account not found.");
    if (!user.active && user.password_hash)
      fail(
        409,
        "Enable this staff account in Administration before sending recovery mail.",
      );
    const kind = user.active ? "reset" : "invite";
    const secret = token();
    await db.query(
      "UPDATE account_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL",
      [id],
    );
    await db.query(
      "INSERT INTO account_tokens(token_hash,user_id,kind,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [digest(secret), id, kind],
    );
    await deliverToken(user.email, secret, kind, db);
    await db.query("DELETE FROM sessions WHERE user_id=$1", [id]);
    await audit(
      db,
      req.user,
      "tenant.update",
      "tenant",
      req.user.tenant_id,
      req.requestId,
      { account_reset: id },
    );
  });
  res.json({ ok: true });
});
router.get("/alerts", async (req, res) => {
  if (!req.user.tenant_id || !allowed(req.user, "members.view"))
    fail(403, "Select an authorised parish first.");
  const page = z.coerce.number().int().min(1).default(1).parse(req.query.page);
  // Unit presidents see alerts only for households and members of their own unit (visible through RLS).
  const unitFilter = req.user.unit_id
    ? "((a.resource='household' AND EXISTS(SELECT 1 FROM households h WHERE h.id::text=a.resource_id)) OR (a.resource='person' AND EXISTS(SELECT 1 FROM persons p WHERE p.id::text=a.resource_id)))"
    : "true";
  res.json(
    await scoped(req.user.tenant_id, async (db) => ({
      items: (
        await db.query(
          `SELECT a.*,u.name AS actor_name,r.read_at,
    (SELECT count(*)::int FROM mail_outbox m WHERE m.alert_id=a.id) AS email_count,
    (SELECT count(*)::int FROM mail_outbox m WHERE m.alert_id=a.id AND m.sent_at IS NOT NULL) AS delivered_count,
    (SELECT count(*)::int FROM mail_outbox m WHERE m.alert_id=a.id AND m.sent_at IS NULL AND m.attempts>=5) AS failed_count
    FROM change_alerts a JOIN users u ON u.id=a.actor_id LEFT JOIN alert_reads r ON r.alert_id=a.id AND r.user_id=$1
    WHERE ${unitFilter}
    ORDER BY a.created_at DESC,a.id LIMIT 25 OFFSET $2`,
          [req.user.id, (page - 1) * 25],
        )
      ).rows,
      total: Number(
        (await db.query(`SELECT count(*) FROM change_alerts a WHERE ${unitFilter}`)).rows[0].count,
      ),
      page,
      limit: 25,
    })),
  );
});
router.post("/alerts/:id/read", async (req, res) => {
  if (!req.user.tenant_id || !allowed(req.user, "members.view"))
    fail(403, "Parish access required.");
  await scoped(req.user.tenant_id, async (db) => {
    const id = uuid.parse(req.params.id);
    if (
      !(await db.query("SELECT id FROM change_alerts WHERE id=$1", [id]))
        .rowCount
    )
      fail(404, "Alert not found.");
    await db.query(
      "INSERT INTO alert_reads(tenant_id,alert_id,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [req.user.tenant_id, id, req.user.id],
    );
  });
  res.json({ ok: true });
});
router.patch("/contacts/:kind/:id", async (req, res) => {
  if (!req.user.tenant_id || !allowed(req.user, "tenant.manage"))
    fail(403, "Parish administrator required.");
  const { email } = z
    .object({ email: z.union([z.email(), z.literal("")]) })
    .parse(req.body);
  const kind = z.enum(["unit", "household"]).parse(req.params.kind),
    id = uuid.parse(req.params.id);
  const table = kind === "unit" ? "parish_units" : "households",
    column = kind === "unit" ? "authority_email" : "alert_email";
  res.json(
    await scoped(req.user.tenant_id, async (db) => {
      const row = (
        await db.query(
          `UPDATE ${table} SET ${column}=$1 WHERE id=$2 RETURNING *`,
          [email || null, id],
        )
      ).rows[0];
      if (!row) fail(404, "Record not found.");
      await audit(
        db,
        req.user,
        kind + ".update",
        kind === "unit" ? "parish_unit" : "household",
        id,
        req.requestId,
      );
      return row;
    }),
  );
});
for (const [path, table, resource] of [
  ["units", "parish_units", "parish_unit"],
  ["households", "households", "household"],
  ["persons", "persons", "person"],
]) {
  router.delete("/" + path + "/:id", async (req, res) => {
    if (!req.user.tenant_id || !allowed(req.user, "tenant.manage"))
      fail(403, "Parish administrator required.");
    const { reason } = z
      .object({ reason: z.string().trim().min(5).max(2000) })
      .parse(req.body);
    await scoped(req.user.tenant_id, async (db) => {
      const id = uuid.parse(req.params.id);
      const row = (
        await db.query(`SELECT * FROM ${table} WHERE id=$1 FOR UPDATE`, [id])
      ).rows[0];
      if (!row) fail(404, "Record not found.");
      // Notify while contacts still exist. Any dependency failure rolls back alerts too.
      await audit(
        db,
        req.user,
        resource + ".delete",
        resource,
        id,
        req.requestId,
        { reason, name: row.name },
      );
      if (table === "persons")
        await db.query("DELETE FROM person_photos WHERE person_id=$1", [id]);
      try {
        await db.query(`DELETE FROM ${table} WHERE id=$1`, [id]);
      } catch (e: any) {
        if (e.code === "23503")
          fail(
            409,
            "This record has linked records or history. Reassign its children first; retain members with official history as inactive.",
          );
        throw e;
      }
    });
    res.json({ ok: true });
  });
}
export default router;
