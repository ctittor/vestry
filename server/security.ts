import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { z } from "zod";
export const roles: Record<string, string[]> = {
  admin: [
    "members.merge",
    "members.view",
    "members.create",
    "members.update",
    "members.export",
    "registers.view",
    "registers.create",
    "registers.update_draft",
    "registers.submit",
    "registers.approve",
    "registers.correct",
    "registers.annote",
    "registers.certify",
    "archive.view",
    "archive.upload",
    "archive.download_original",
    "ocr.process",
    "ocr.review",
    "ocr.approve_import",
    "reports.view",
    "audit.view",
    "tenant.manage",
    "users.manage",
    "organisation.manage",
    "clergy.view",
    "clergy.manage",
    "calendar.view",
    "calendar.manage",
    "catechism.view",
    "catechism.manage",
    "catechism.teach",
    "team.view",
    "team.manage",
    "bookings.view",
    "bookings.manage",
    "bookings.cancel",
    "bookings.settings",
  ],
  priest: [
    "members.view",
    "registers.view",
    "registers.approve",
    "registers.correct",
    "registers.annote",
    "registers.certify",
    "archive.view",
    "archive.download_original",
    "ocr.review",
    "ocr.approve_import",
    "reports.view",
    "clergy.view",
    "clergy.manage",
    "calendar.view",
    "calendar.manage",
    "catechism.view",
    "catechism.manage",
    "catechism.teach",
    "team.view",
    "team.manage",
    "bookings.view",
    "bookings.manage",
    "bookings.cancel",
    "bookings.settings",
  ],
  secretary: [
    "members.view",
    "members.create",
    "members.update",
    "registers.view",
    "registers.create",
    "registers.update_draft",
    "registers.submit",
    "archive.view",
    "archive.upload",
    "archive.download_original",
    "ocr.process",
    "ocr.review",
    "reports.view",
    "clergy.view",
    "calendar.view",
    "calendar.manage",
    "catechism.view",
    "catechism.manage",
    "catechism.teach",
    "team.view",
    "team.manage",
    "bookings.view",
    "bookings.manage",
    "bookings.cancel",
  ],
  clerk: [
    "members.view",
    "members.create",
    "members.update",
    "registers.view",
    "registers.create",
    "registers.update_draft",
    "registers.submit",
    "archive.view",
    "archive.upload",
    "archive.download_original",
    "ocr.process",
    "ocr.review",
    "clergy.view",
    "calendar.view",
    "team.view",
    "bookings.view",
    "bookings.manage",
  ],
  archivist: [
    "members.view",
    "archive.view",
    "archive.upload",
    "archive.download_original",
    "ocr.process",
    "ocr.review",
    "registers.view",
    "clergy.view",
    "calendar.view",
    "team.view",
  ],
  auditor: [
    "members.view",
    "registers.view",
    "archive.view",
    "audit.view",
    "reports.view",
    "clergy.view",
    "calendar.view",
    "catechism.view",
    "team.view",
    "bookings.view",
  ],
  // Unit presidents record households and members of their own unit only (also enforced by RLS).
  unit_president: [
    "members.view",
    "members.create",
    "members.update",
    "clergy.view",
    "calendar.view",
  ],
  // Catechism head teacher / coordinator manages the whole parish catechism.
  catechism_head: [
    "catechism.view",
    "catechism.manage",
    "catechism.teach",
    "clergy.view",
    "calendar.view",
  ],
  // Teachers see and record only the classes they are currently assigned to.
  catechism_teacher: [
    "catechism.view",
    "catechism.teach",
    "clergy.view",
    "calendar.view",
  ],
};
// Sacramental, archive and administrative rights can never be granted to these community roles:
// only parish authority records a sacrament or ceremony.
const communityRoles = ["unit_president", "catechism_head", "catechism_teacher"];
const communityDenied =
  /^((registers|archive|ocr|tenant|users|organisation|audit|reports|team|bookings|printers)\.|members\.(merge|export)$)/;
export const scopedRole = (role: string) => communityRoles.includes(role);
// Archdiocese register of priests and religious (migration 020).
const registry = ["clergy_registry.view", "clergy_registry.manage", "clergy_registry.assign"];
roles.platform_admin = [...roles.admin, ...registry, "content.delete", "printers.manage"];
roles.archdiocese_admin = [...roles.admin, ...registry, "content.delete"];
roles.forane_admin = [...roles.admin, "clergy_registry.view", "content.delete"];
// Archdiocese office staff enter details on behalf of the archdiocese. By default they cannot delete or
// archive anything (content.delete), approve sacramental records, merge or export members, or manage logins.
// The super administrator can grant or remove individual permissions per staff account.
export const staffRestricted = ["users.manage", "members.merge", "members.export", "registers.approve", "registers.correct", "ocr.approve_import"];
roles.archdiocese_staff = [...roles.admin.filter((p) => !staffRestricted.includes(p)), ...registry];
/** Permissions the super administrator may grant or remove for an archdiocese staff account. */
export const staffAdjustable = [...new Set([...roles.admin, ...registry, "content.delete"])].sort();
// Overseer (migration 023): sits between the super administrator and the archdioceses. Sees every
// archdiocese, forane, parish, sub-parish, unit and record, and can change nothing. Writes are refused by
// the API for this role; its permission set holds only viewing rights.
roles.overseer = roles.platform_admin.filter((p) => /\.(view|download_original)$/.test(p));
export const centralRole = (role: string) =>
  ["platform_admin", "overseer", "archdiocese_admin", "archdiocese_staff", "forane_admin"].includes(role);
/** Platform-wide roles that see every archdiocese (the Overseer only reads). */
export const superRole = (role: string) => role === "platform_admin" || role === "overseer";
export const readOnlyRole = (role: string) => role === "overseer";
/** Roles that act for a whole archdiocese (the staff role shares the administrator's data scope). */
export const archdioceseOffice = (role: string) => ["archdiocese_admin", "archdiocese_staff"].includes(role);
export function allowed(
  user: {
    role: string;
    permissions: string[];
    denied_permissions?: string[];
    policy_grants?: string[];
    policy_denials?: string[];
  },
  permission: string,
) {
  if (communityRoles.includes(user.role) && communityDenied.test(permission))
    return false;
  if (
    ["catechism_head", "catechism_teacher"].includes(user.role) &&
    /^members\./.test(permission)
  )
    return false;
  // Archdiocese role policy (access control centre) applies before per-user grants and denials.
  if ((user.policy_denials || []).includes(permission)) return false;
  return (
    !(user.denied_permissions || []).includes(permission) &&
    [...(roles[user.role] || []), ...(user.policy_grants || []), ...user.permissions].includes(permission)
  );
}
export function digest(s: string) {
  return createHash("sha256").update(s).digest("hex");
}
export function token() {
  return randomBytes(32).toString("hex");
}
export function encrypt(s: string) {
  const iv = randomBytes(12);
  const c = createCipheriv(
    "aes-256-gcm",
    Buffer.from(process.env.MFA_ENCRYPTION_KEY!, "hex"),
    iv,
  );
  const b = Buffer.concat([c.update(s, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), b]).toString("base64");
}
export function decrypt(s: string) {
  const b = Buffer.from(s, "base64");
  const d = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(process.env.MFA_ENCRYPTION_KEY!, "hex"),
    b.subarray(0, 12),
  );
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
export const historicalDate = z.string().max(80).nullable().optional();
export function validateDate(
  value: string | null | undefined,
  precision: string,
) {
  if (!value) return;
  if (precision === "exact") {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      throw new Error("Enter a valid date as YYYY-MM-DD");
  }
  if (precision === "year" && !/^\d{4}$/.test(value))
    throw new Error("Enter a four-digit year");
}
export function transitionAllowed(from: string, to: string) {
  return (
    (
      {
        draft: ["submitted"],
        rejected: ["submitted"],
        submitted: ["approved", "rejected"],
      } as Record<string, string[]>
    )[from]?.includes(to) ?? false
  );
}
export function fileType(b: Buffer): string | null {
  if (b.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "image/jpeg";
  return null;
}
export function isCleanScanResponse(response: string) {
  return response.replaceAll("\0", "").trim() === "stream: OK";
}
