// Modules that the archdiocese / super administrator can switch on or off, and configurable value lists.
export type ModuleDef = { key: string; label: string; description: string; paths: RegExp; pages: string[] };
export const accessModules: ModuleDef[] = [
  { key: "members", label: "Members & households", description: "Member directory, households, units, relationships and quick family entry.", paths: /^\/(persons|households|units|duplicates|merges|unit-summary|export)(\/|$)/, pages: ["Members", "Households", "Unit home"] },
  { key: "registers", label: "Sacramental registers", description: "Baptism, confirmation, First Holy Communion, marriage, death, burial and birth registers with approvals.", paths: /^\/(entries|amendments|schemas)(\/|$)/, pages: ["Registers", "Approvals"] },
  { key: "archive", label: "Digital archive", description: "Register books, volumes and preserved original scans.", paths: /^\/(assets|volumes|pages)(\/|$)/, pages: ["Digital archive"] },
  { key: "digitisation", label: "Digitisation (OCR)", description: "Transcription queue and review of scanned register pages.", paths: /^\/jobs(\/|$)/, pages: ["Digitisation"] },
  { key: "certificates", label: "Certificates", description: "Issue certificates from approved register entries with the archdiocese template.", paths: /^\/(certificates|templates)(\/|$)/, pages: ["Certificates"] },
  { key: "calendar", label: "Parish calendar", description: "Feasts, Mass timings, important days and celebrations.", paths: /^\/calendar(\/|$)/, pages: ["Parish calendar"] },
  { key: "clergy", label: "Parish clergy", description: "Parish priest, vicars and every priest serving the parish.", paths: /^\/clergy(\/|$)/, pages: ["Parish clergy"] },
  { key: "team", label: "Trustees & staff", description: "Trustees, administrators, office staff, parish council and committees.", paths: /^\/team(\/|$)/, pages: ["Trustees & staff"] },
  { key: "bookings", label: "Bookings & receipts", description: "Mass intentions, Nercha, offerings, Oppees, sacraments and functions with printed receipts.", paths: /^\/(bookings|stations)(\/|$)/, pages: ["Bookings & receipts"] },
  { key: "catechism", label: "Catechism", description: "Classes, students, teachers, exams, attendance and textbooks.", paths: /^\/catechism(\/|$)/, pages: ["Catechism"] },
  { key: "reports", label: "Reports", description: "Register and archive reports.", paths: /^\/reports\/?$/, pages: ["Reports"] },
];
export const moduleForPath = (path: string) => accessModules.find((m) => m.paths.test(path));
export type ValueList = { key: string; label: string; description: string; defaults: string[] };
export const valueLists: ValueList[] = [
  { key: "relation_to_head", label: "Family relationships", description: "Relation of each member to the household head (family entry, member form).", defaults: ["head", "spouse", "son", "daughter", "father", "mother", "grandson", "granddaughter", "brother", "sister", "daughter-in-law", "son-in-law", "other"] },
  { key: "officiant_roles", label: "Officiant roles", description: "Role of the priest or minister in a ceremony (register entries).", defaults: ["Celebrant", "Principal celebrant", "Bishop", "Delegated priest", "Concelebrant", "Assisting priest", "Deacon"] },
  { key: "clergy_titles", label: "Clergy titles", description: "Titles offered for parish clergy.", defaults: ["Rev. Fr.", "Very Rev. Fr.", "Rev. Dr.", "Msgr.", "Dn.", "Mar", "Most Rev."] },
  { key: "guardian_relations", label: "Parent / guardian relationships", description: "Relationship of a catechism student's parent or guardian.", defaults: ["Father", "Mother", "Guardian", "Grandparent", "Other"] },
  { key: "calendar_languages", label: "Mass languages / rites", description: "Languages and rites offered for Mass timings and events.", defaults: ["Malayalam", "English", "Syro-Malabar Qurbana", "Latin", "Hindi", "Tamil"] },
  { key: "certificate_purposes", label: "Certificate purposes", description: "Reasons offered when issuing a certificate.", defaults: ["For marriage", "For confirmation / First Holy Communion", "For ordination / religious life", "For school or college admission", "For employment / official use", "For godparent / sponsor eligibility", "Personal record", "Other"] },
];
export type Policy = {
  modules?: Record<string, boolean>;
  role_grants?: Record<string, string[]>;
  role_denials?: Record<string, string[]>;
  value_lists?: Record<string, string[]>;
};
/** Module enabled for a parish: parish override, else archdiocese setting, else on. */
export function moduleEnabled(key: string, policy: Policy | null | undefined, parish?: Record<string, boolean> | null) {
  const p = parish?.[key];
  if (typeof p === "boolean") return p;
  const a = policy?.modules?.[key];
  return typeof a === "boolean" ? a : true;
}
export function mergedValueLists(policy?: Policy | null) {
  return Object.fromEntries(
    valueLists.map((l) => [l.key, policy?.value_lists?.[l.key]?.length ? policy.value_lists[l.key] : l.defaults]),
  ) as Record<string, string[]>;
}
/** Roles whose permissions the archdiocese may adjust (central offices are not adjustable from here). */
export const configurableRoles = ["admin", "priest", "secretary", "clerk", "archivist", "auditor", "unit_president", "catechism_head", "catechism_teacher"];
