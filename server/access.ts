import { Router, type Request } from "express";
import { z } from "zod";
import { hash } from "@node-rs/argon2";
import { randomInt } from "node:crypto";
import { pool, audit, type DB } from "./db.js";
import { officeScoped } from "./hierarchy.js";
import { roles, superRole } from "./security.js";
import { accessModules, valueLists, configurableRoles, mergedValueLists } from "../shared/access.js";

/*
 * Access control centre for archdiocese and super administrators:
 *  - switch modules on/off for the archdiocese and per parish,
 *  - grant or deny permissions per parish role,
 *  - edit value lists used across the forms,
 *  - publish register form fields to every parish,
 *  - list accounts, reset passwords (temporary password, change forced at next sign-in) and (de)activate.
 */
const router = Router();
const uuid = z.string().uuid();
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
const allPermissions = [...new Set(Object.values(roles).flat())].sort();
/** Resolves which archdiocese a central administrator is acting for. */
function office(req: Request, requested?: unknown) {
  if (superRole(req.user.role)) {
    const id = requested || req.user.archdiocese_id;
    if (!id) fail(400, "Choose an archdiocese.");
    return uuid.parse(id);
  }
  if (req.user.role === "archdiocese_admin" && req.user.archdiocese_id) {
    if (requested && requested !== req.user.archdiocese_id) fail(403, "You can manage only your own archdiocese.");
    return req.user.archdiocese_id;
  }
  fail(403, "Only the archdiocese or super administrator can use access control.");
}
function centralOnly(req: Request) {
  if (!(superRole(req.user.role) || (req.user.role === "archdiocese_admin" && req.user.archdiocese_id)))
    fail(403, "Only the archdiocese or super administrator can manage accounts.");
}
async function securityLog(db: DB, req: Request, action: string, detail: object = {}) {
  await db.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [
    req.user.id,
    `${action}:${JSON.stringify(detail).slice(0, 400)}`,
    req.requestId,
  ]);
}

router.get("/access/archdioceses", async (req, res) => {
  if (!superRole(req.user.role) && req.user.role !== "archdiocese_admin") fail(403, "Not permitted.");
  res.json({
    items: (
      await pool.query(
        "SELECT id,name FROM archdioceses WHERE $1::uuid IS NULL OR id=$1 ORDER BY name",
        [superRole(req.user.role) ? null : req.user.archdiocese_id],
      )
    ).rows,
  });
});

router.get("/access/policy", async (req, res) => {
  const aid = office(req, req.query.archdiocese_id);
  res.json(
    await officeScoped(req.user, async (db) => {
      const row = (await db.query("SELECT * FROM archdiocese_policies WHERE archdiocese_id=$1", [aid])).rows[0] || {};
      const parishes = (
        await db.query(
          "SELECT t.id,t.name,t.code,t.status,t.settings->'modules' AS modules,f.name AS forane FROM tenants t LEFT JOIN foranes f ON f.id=t.forane_id WHERE t.archdiocese_id=$1 ORDER BY f.name NULLS LAST,t.name",
          [aid],
        )
      ).rows;
      return {
        archdiocese_id: aid,
        modules: accessModules.map((m) => ({ key: m.key, label: m.label, description: m.description, enabled: row.modules?.[m.key] !== false })),
        roles: configurableRoles.map((r) => ({
          role: r,
          defaults: roles[r] || [],
          grants: row.role_grants?.[r] || [],
          denials: row.role_denials?.[r] || [],
        })),
        permissions: allPermissions,
        value_lists: valueLists.map((l) => ({ ...l, values: mergedValueLists(row)[l.key], customised: Boolean(row.value_lists?.[l.key]?.length) })),
        parishes: parishes.map((p) => ({ ...p, modules: p.modules || {} })),
        updated_at: row.updated_at || null,
      };
    }),
  );
});

const permission = z.enum(allPermissions as [string, ...string[]]);
router.put("/access/policy", async (req, res) => {
  const v = z
    .object({
      archdiocese_id: uuid.optional(),
      modules: z.record(z.string(), z.boolean()).optional(),
      role_grants: z.partialRecord(z.enum(configurableRoles as [string, ...string[]]), z.array(permission).max(60)).optional(),
      role_denials: z.partialRecord(z.enum(configurableRoles as [string, ...string[]]), z.array(permission).max(60)).optional(),
      value_lists: z
        .partialRecord(
          z.enum(valueLists.map((l) => l.key) as [string, ...string[]]),
          z.array(z.string().trim().min(1).max(80)).max(60),
        )
        .optional(),
    })
    .parse(req.body);
  const aid = office(req, v.archdiocese_id);
  for (const key of Object.keys(v.modules || {}))
    if (!accessModules.some((m) => m.key === key)) fail(400, `Unknown module: ${key}`);
  res.json(
    await officeScoped(req.user, async (db) => {
      const current = (await db.query("SELECT * FROM archdiocese_policies WHERE archdiocese_id=$1 FOR UPDATE", [aid])).rows[0];
      const next = {
        modules: v.modules ?? current?.modules ?? {},
        role_grants: v.role_grants ?? current?.role_grants ?? {},
        role_denials: v.role_denials ?? current?.role_denials ?? {},
        value_lists: v.value_lists
          ? Object.fromEntries(Object.entries(v.value_lists).map(([k, list]) => [k, [...new Set(list)]]))
          : current?.value_lists ?? {},
      };
      await db.query(
        `INSERT INTO archdiocese_policies(archdiocese_id,modules,role_grants,role_denials,value_lists,updated_by) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(archdiocese_id) DO UPDATE SET modules=EXCLUDED.modules,role_grants=EXCLUDED.role_grants,role_denials=EXCLUDED.role_denials,
           value_lists=EXCLUDED.value_lists,updated_by=EXCLUDED.updated_by,updated_at=now()`,
        [aid, next.modules, next.role_grants, next.role_denials, next.value_lists, req.user.id],
      );
      await securityLog(db, req, "access.policy_update", { archdiocese: aid, changed: Object.keys(v).filter((k) => k !== "archdiocese_id") });
      return { ok: true };
    }),
  );
});

router.put("/access/parishes/:id/modules", async (req, res) => {
  const id = uuid.parse(req.params.id);
  const v = z.object({ modules: z.record(z.string(), z.boolean().nullable()) }).parse(req.body);
  res.json(
    await officeScoped(req.user, async (db) => {
      const t = (await db.query("SELECT id,archdiocese_id,settings FROM tenants WHERE id=$1 FOR UPDATE", [id])).rows[0];
      if (!t) fail(404, "Parish not found.");
      office(req, t.archdiocese_id);
      const modules = { ...(t.settings?.modules || {}) };
      for (const [k, val] of Object.entries(v.modules)) {
        if (!accessModules.some((m) => m.key === k)) fail(400, `Unknown module: ${k}`);
        if (val === null) delete modules[k];
        else modules[k] = val;
      }
      await db.query("UPDATE tenants SET settings=jsonb_set(settings,'{modules}',$1::jsonb) WHERE id=$2", [JSON.stringify(modules), id]);
      await db.query("SELECT set_config('app.tenant_id',$1,true)", [id]);
      await audit(db, { ...req.user, tenant_id: id }, "tenant.modules", "tenant", id, req.requestId, { modules });
      return { modules };
    }),
  );
});

// ---- Register form fields published to every parish of the archdiocese ----
const fieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,49}$/),
  label: z.string().trim().min(1).max(300),
  required: z.boolean().default(false),
  type: z.enum(["text", "date", "number"]).default("text"),
});
router.get("/access/forms", async (req, res) => {
  const aid = office(req, req.query.archdiocese_id);
  res.json(
    await officeScoped(req.user, async (db) => {
      const parishes = (await db.query("SELECT id FROM tenants WHERE archdiocese_id=$1", [aid])).rows.map((r) => r.id);
      const forms: Record<string, { kind: string; label: string; fields: unknown[]; version: number; parishes: number }> = {};
      for (const pid of parishes) {
        await db.query("SELECT set_config('app.tenant_id',$1,true)", [pid]);
        const rows = (
          await db.query("SELECT DISTINCT ON (kind) kind,label,fields,version FROM register_schemas ORDER BY kind,version DESC")
        ).rows;
        for (const r of rows) {
          const f = forms[r.kind];
          if (!f || r.version > f.version) forms[r.kind] = { kind: r.kind, label: r.label, fields: r.fields, version: r.version, parishes: 1 };
          else if (r.version === f.version) f.parishes++;
        }
      }
      await db.query("SELECT set_config('app.tenant_id','',true)");
      return { items: Object.values(forms).sort((a, b) => a.label.localeCompare(b.label)), parish_count: parishes.length };
    }),
  );
});
router.post("/access/forms/publish", async (req, res) => {
  const v = z
    .object({
      archdiocese_id: uuid.optional(),
      kind: z.string().regex(/^[a-z_]{1,50}$/),
      label: z.string().trim().min(1).max(300),
      fields: z.array(fieldSchema).max(40),
    })
    .parse(req.body);
  if (new Set(v.fields.map((f) => f.key)).size !== v.fields.length) fail(400, "Field keys must be unique.");
  const aid = office(req, v.archdiocese_id);
  res.json(
    await officeScoped(req.user, async (db) => {
      const parishes = (await db.query("SELECT id FROM tenants WHERE archdiocese_id=$1", [aid])).rows.map((r) => r.id);
      let published = 0;
      for (const pid of parishes) {
        await db.query("SELECT set_config('app.tenant_id',$1,true)", [pid]);
        // Schema versions are immutable: each publish adds a version; old entries keep their own version.
        const version = Number((await db.query("SELECT coalesce(max(version),0)+1 AS v FROM register_schemas WHERE kind=$1", [v.kind])).rows[0].v);
        const row = (
          await db.query(
            "INSERT INTO register_schemas(tenant_id,kind,version,label,fields) VALUES($1,$2,$3,$4,$5) RETURNING id",
            [pid, v.kind, version, v.label, JSON.stringify(v.fields)],
          )
        ).rows[0];
        await audit(db, { ...req.user, tenant_id: pid }, "schemas.create", "register_schemas", row.id, req.requestId, { published_by_archdiocese: aid, version });
        published++;
      }
      await db.query("SELECT set_config('app.tenant_id','',true)");
      return { published };
    }),
  );
});

// ---- Accounts and passwords ----
function accountScope(req: Request) {
  return superRole(req.user.role) && !req.user.archdiocese_id
    ? { sql: "true", params: [] as unknown[] }
    : {
        sql: "(u.tenant_id IN (SELECT id FROM tenants WHERE archdiocese_id=$1) OR (u.role IN ('archdiocese_admin','archdiocese_staff','forane_admin') AND u.archdiocese_id=$1))",
        params: [req.user.archdiocese_id] as unknown[],
      };
}
router.get("/access/accounts", async (req, res) => {
  centralOnly(req);
  const q = String(req.query.q || "").slice(0, 100);
  const role = String(req.query.role || "");
  const scope = accountScope(req);
  const params = [...scope.params, "%" + q + "%", role];
  const n = scope.params.length;
  res.json({
    items: (
      await pool.query(
        `SELECT u.id,u.name,u.email,u.role,u.active,u.mfa_enabled,u.must_change_password,u.password_changed_at,u.created_at,
           t.name AS parish,f.name AS forane,
           (SELECT max(s.created_at) FROM sessions s WHERE s.user_id=u.id) AS last_session
         FROM users u LEFT JOIN tenants t ON t.id=u.tenant_id LEFT JOIN foranes f ON f.id=coalesce(u.forane_id,t.forane_id)
         WHERE ${scope.sql} AND (u.name ILIKE $${n + 1} OR u.email ILIKE $${n + 1} OR coalesce(t.name,'') ILIKE $${n + 1})
           AND ($${n + 2}='' OR u.role=$${n + 2})
         ORDER BY t.name NULLS FIRST,u.role,u.name LIMIT 300`,
        params,
      )
    ).rows,
  });
});
async function target(req: Request, id: string) {
  if (id === req.user.id) fail(400, "Use My account to change your own password.");
  const scope = accountScope(req);
  const u = (
    await pool.query(`SELECT u.* FROM users u WHERE u.id=$${scope.params.length + 1} AND ${scope.sql}`, [...scope.params, id])
  ).rows[0];
  if (!u) fail(404, "Account not found in your scope.");
  return u;
}
/** Readable temporary password (no ambiguous characters), at least 16 characters. */
export function temporaryPassword() {
  const words = "Faith Grace Hope Light Peace Psalm Cedar Olive Lamp Bell Dove Vine Lily Rock Star Lamb".split(" ");
  const pick = () => words[randomInt(words.length)];
  const digits = String(randomInt(1000, 9999));
  const symbols = "!#$%&*+?";
  return `${pick()}-${pick()}-${pick()}-${digits}${symbols[randomInt(symbols.length)]}`;
}
router.post("/access/accounts/:id/reset-password", async (req, res) => {
  centralOnly(req);
  const u = await target(req, uuid.parse(req.params.id));
  const password = temporaryPassword();
  await pool.query(
    "UPDATE users SET password_hash=$1,must_change_password=true,password_changed_at=now() WHERE id=$2",
    [await hash(password), u.id],
  );
  await pool.query("DELETE FROM sessions WHERE user_id=$1", [u.id]);
  await pool.query("UPDATE account_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [u.id]);
  await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [u.id, "account.password_reset_by_admin", req.requestId]);
  await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [req.user.id, `access.reset_password:${u.id}`, req.requestId]);
  res.json({
    password,
    message: `Temporary password set for ${u.email}. Share it privately; they must choose a new password when they sign in.${u.active ? "" : " The account is inactive until it is activated."}`,
  });
});
router.post("/access/accounts/:id/status", async (req, res) => {
  centralOnly(req);
  const { active } = z.object({ active: z.boolean() }).parse(req.body);
  const u = await target(req, uuid.parse(req.params.id));
  if (active && !u.password_hash) fail(409, "This person has not accepted their invitation yet. Reset the password first.");
  await pool.query("UPDATE users SET active=$1 WHERE id=$2", [active, u.id]);
  if (!active) await pool.query("DELETE FROM sessions WHERE user_id=$1", [u.id]);
  await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [req.user.id, `access.account_${active ? "activate" : "deactivate"}:${u.id}`, req.requestId]);
  res.json({ ok: true });
});
export default router;
