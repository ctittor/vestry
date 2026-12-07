/** Archdiocese register of priests and religious: shared vocabularies (server/clergy-registry.ts, src/clergy-registry.tsx). */
export const clergyKinds = ["priest", "deacon", "bishop", "religious_sister", "religious_brother"] as const;
export type ClergyKind = (typeof clergyKinds)[number];
export const clergyKindLabels: Record<ClergyKind, string> = {
  priest: "Priest",
  deacon: "Deacon",
  bishop: "Bishop",
  religious_sister: "Religious sister (nun)",
  religious_brother: "Religious brother",
};
export const defaultTitles: Record<ClergyKind, string> = {
  priest: "Rev. Fr.",
  deacon: "Rev. Dn.",
  bishop: "Most Rev.",
  religious_sister: "Sr.",
  religious_brother: "Br.",
};
export const registryStatuses = ["active", "retired", "on_leave", "studies", "abroad", "deceased", "left"] as const;
export const registryStatusLabels: Record<(typeof registryStatuses)[number], string> = {
  active: "In ministry",
  retired: "Retired",
  on_leave: "On leave",
  studies: "Higher studies",
  abroad: "Serving abroad",
  deceased: "Deceased",
  left: "Left the archdiocese",
};
export const assignmentRoles = [
  "parish_priest",
  "priest_in_charge",
  "vicar",
  "assistant_vicar",
  "resident_priest",
  "chaplain",
  "deacon",
  "superior",
  "sister_in_charge",
  "community_member",
  "catechist",
  "teacher",
  "nurse",
  "office",
  "studies",
  "other",
] as const;
export type AssignmentRole = (typeof assignmentRoles)[number];
export const assignmentRoleLabels: Record<AssignmentRole, string> = {
  parish_priest: "Parish priest",
  priest_in_charge: "Priest in charge",
  vicar: "Vicar",
  assistant_vicar: "Assistant vicar",
  resident_priest: "Resident priest",
  chaplain: "Chaplain",
  deacon: "Deacon",
  superior: "Superior",
  sister_in_charge: "Sister in charge",
  community_member: "Member of the community",
  catechist: "Catechist",
  teacher: "Teacher",
  nurse: "Nurse",
  office: "Archdiocesan office",
  studies: "Studies",
  other: "Other ministry",
};
/** Roles offered for each kind of person, in a sensible order. */
export const rolesFor = (kind: ClergyKind): AssignmentRole[] =>
  kind === "religious_sister" || kind === "religious_brother"
    ? ["superior", "sister_in_charge", "community_member", "catechist", "teacher", "nurse", "office", "studies", "other"]
    : kind === "deacon"
      ? ["deacon", "chaplain", "catechist", "teacher", "office", "studies", "other"]
      : ["parish_priest", "priest_in_charge", "vicar", "assistant_vicar", "resident_priest", "chaplain", "teacher", "office", "studies", "other"];
/** The matching role in a parish's own clergy directory. */
export function parishClergyRole(role: AssignmentRole, kind: ClergyKind): string {
  if (kind === "religious_sister") return "religious_sister";
  if (kind === "religious_brother") return "religious_brother";
  if (["parish_priest", "priest_in_charge", "vicar", "assistant_vicar", "resident_priest", "chaplain", "deacon"].includes(role)) return role;
  if (kind === "bishop") return "bishop";
  return "other";
}
export const endReasons = { retirement: "Retirement", completed: "Term completed", studies: "Higher studies", leave: "Leave", death: "Death", other: "Other" } as const;
