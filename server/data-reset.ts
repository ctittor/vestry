import { Router, type Request } from "express";
import { z } from "zod";
import { verify } from "@node-rs/argon2";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { pool, scoped, audit, type DB } from "./db.js";
import { officeScoped } from "./hierarchy.js";
import { deleteOriginal } from "./storage.js";
import { resetScopes, resetPhrase, type ResetScope } from "../shared/data-reset.js";

/*
 * Super administrator data reset (migration 019).
 *
 * Two independent operations:
 *   content   – everything entered by parishes, foranes, unit presidents and church authorities (catechism untouched)
 *   catechism – the catechism module only
 * Accounts, passwords, parishes, foranes, units, forms, template choices, policies and the audit trail are kept.
 *
 * Confirmation, enforced by the server:
 *   1. review the counts and request a single-use challenge (valid 10 minutes),
 *   2. type the exact confirmation phrase,
 *   3. re-enter the super administrator's own password;
 * or, instead of the three steps, the reset key configured on the server (DATA_RESET_KEY).
 */
const router = Router();
const scope = z.enum(["content", "catechism"]);
const tenantId = z.string().uuid().nullable().optional();
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
function superOnly(req: Request) {
  if (req.user.role !== "platform_admin") fail(403, "Only the super administrator can clear data.");
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
function resetKeyConfigured() {
  return (process.env.DATA_RESET_KEY || "").length >= 24;
}
function resetKeyMatches(given: string) {
  const want = process.env.DATA_RESET_KEY || "";
  if (want.length < 24) return false;
  const a = Buffer.from(sha(given)), b = Buffer.from(sha(want));
  return timingSafeEqual(a, b);
}
const asPlatform = <T>(fn: (db: DB) => Promise<T>) => officeScoped<T>({ role: "platform_admin" } as any, fn);

router.get("/admin/data-reset", async (req, res) => {
  superOnly(req);
  const parish = tenantId.parse(req.query.tenant_id || null) ?? null;
  const out = await asPlatform(async (db) => {
    const counts: Record<string, Record<string, number>> = {};
    for (const s of Object.keys(resetScopes) as ResetScope[])
      counts[s] = Object.fromEntries(
        Object.entries((await db.query("SELECT data_reset_counts($1,$2) AS c", [s, parish])).rows[0].c).map(([k, v]) => [k, Number(v)]),
      );
    const history = (
      await db.query(
        "SELECT r.id,r.scope,r.method,r.reason,r.counts,r.created_at,u.name AS requested_by_name,t.name AS parish FROM data_resets r LEFT JOIN users u ON u.id=r.requested_by LEFT JOIN tenants t ON t.id=r.tenant_id ORDER BY r.created_at DESC LIMIT 20",
      )
    ).rows;
    return { counts, history };
  });
  const parishes = (await pool.query("SELECT id,name,code FROM tenants ORDER BY name")).rows;
  res.json({ ...out, parishes, tenant_id: parish, reset_key_configured: resetKeyConfigured() });
});

// Step 1 – the administrator has reviewed what will be removed.
router.post("/admin/data-reset/challenge", async (req, res) => {
  superOnly(req);
  const v = z.object({ scope, tenant_id: tenantId }).parse(req.body);
  const token = randomBytes(24).toString("base64url");
  await asPlatform(async (db) => {
    await db.query("UPDATE data_reset_challenges SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [req.user.id]);
    await db.query(
      "INSERT INTO data_reset_challenges(scope,tenant_id,user_id,token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '10 minutes')",
      [v.scope, v.tenant_id ?? null, req.user.id, sha(token)],
    );
  });
  res.json({ challenge: token, phrase: resetPhrase(v.scope), expires_in: 600 });
});

// Steps 2 + 3 (or the reset key) – run the reset.
router.post("/admin/data-reset/run", async (req, res) => {
  superOnly(req);
  const v = z
    .object({
      scope,
      tenant_id: tenantId,
      method: z.enum(["confirmation", "reset_key"]),
      reason: z.string().trim().min(10).max(500),
      challenge: z.string().max(100).optional(),
      phrase: z.string().max(100).optional(),
      password: z.string().max(200).optional(),
      reset_key: z.string().max(500).optional(),
    })
    .parse(req.body);
  const parish = v.tenant_id ?? null;
  if (v.method === "reset_key") {
    if (!resetKeyConfigured()) fail(409, "No reset key is configured on the server (DATA_RESET_KEY).");
    if (!v.reset_key || !resetKeyMatches(v.reset_key)) {
      await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [req.user.id, `data_reset.key_rejected:${v.scope}`, req.requestId]);
      fail(403, "The reset key is not correct.");
    }
  } else {
    if (v.phrase !== resetPhrase(v.scope)) fail(400, `Type the confirmation phrase exactly: ${resetPhrase(v.scope)}`);
    const {
      rows: [u],
    } = await pool.query("SELECT password_hash FROM users WHERE id=$1", [req.user.id]);
    if (!u?.password_hash || !v.password || !(await verify(u.password_hash, v.password))) {
      await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [req.user.id, `data_reset.password_rejected:${v.scope}`, req.requestId]);
      fail(403, "Your password is not correct.");
    }
    const ok = await asPlatform(
      async (db) =>
        (
          await db.query(
            "UPDATE data_reset_challenges SET used_at=now() WHERE user_id=$1 AND token_hash=$2 AND scope=$3 AND tenant_id IS NOT DISTINCT FROM $4 AND used_at IS NULL AND expires_at>now() RETURNING id",
            [req.user.id, sha(v.challenge || ""), v.scope, parish],
          )
        ).rowCount,
    );
    if (!ok) fail(409, "This confirmation has expired or was already used. Start again.");
  }

  const { counts, files } = await asPlatform(async (db) => {
    const files: string[] = v.scope === "content" ? (await db.query("SELECT data_reset_files($1) AS k", [parish])).rows.map((r) => r.k) : [];
    const counts = (await db.query("SELECT data_reset_run($1,$2) AS c", [v.scope, parish])).rows[0].c;
    await db.query(
      "INSERT INTO data_resets(scope,tenant_id,requested_by,method,reason,counts,files) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [v.scope, parish, req.user.id, v.method, v.reason, counts, JSON.stringify({ count: files.length })],
    );
    return { counts, files };
  });
  await pool.query("INSERT INTO security_events(user_id,action,request_id) VALUES($1,$2,$3)", [
    req.user.id,
    `data_reset.${v.scope}:${parish || "all"}:${v.method}`,
    req.requestId,
  ]);
  if (parish)
    await scoped(parish, (db) => audit(db, { id: req.user.id, tenant_id: parish }, `data_reset.${v.scope}`, "tenant", parish, req.requestId, { counts, reason: v.reason }));
  // Stored originals are removed after the database commit; a failure here leaves only orphaned files.
  let filesRemoved = 0;
  for (const key of files)
    try {
      await deleteOriginal(key);
      filesRemoved++;
    } catch {
      /* ignored – reported as files_failed */
    }
  res.json({ ok: true, counts, files_removed: filesRemoved, files_failed: files.length - filesRemoved });
});

export default router;
