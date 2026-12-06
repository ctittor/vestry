import type { DB } from "./db.js";
export async function nextMembershipNo(db: DB) {
  const code =
    (await db.query("SELECT code FROM tenants WHERE id=tenant_context()"))
      .rows[0]?.code || "M";
  const prefix =
    String(code)
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 8)
      .toUpperCase() + "-";
  return (
    await db.query("SELECT next_membership_no($1) AS n", [prefix])
  ).rows[0].n as string;
}
