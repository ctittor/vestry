/*
 * Certificate catalogue shared by the API (PDF rendering, validation) and the browser (gallery, live preview).
 *
 * Field lists follow common diocesan sacramental-record practice: a certificate reproduces what the register
 * says (book / page / entry), shows "—" for information not given, carries the sacramental notations on
 * baptismal certificates ("No notations" when there are none), is signed by the parish priest or his delegate
 * and authenticated with the parish seal. Wording is a starting point that the archdiocese approves or replaces.
 */
export type FieldSource =
  | `entry:${string}`
  | `field:${string}`
  | `person:${string}`
  | `baptism:${string}`
  | `parish:${string}`
  | "register_ref"
  | "notations"
  | "manual";
export type CertField = {
  key: string;
  label: string;
  source: FieldSource[]; // first non-empty source wins; "manual" means entered by the issuer
  required?: boolean;
  optional?: boolean; // can be left off the certificate by the issuer
  long?: boolean;
};
export type CertModule = {
  kind: string;
  label: string;
  title: string;
  wording: string;
  statement?: string;
  fields: CertField[];
};
const ref: CertField = { key: "register_ref", label: "Register entry (book · page · no.)", source: ["register_ref"], required: true };
export const certificateModules: CertModule[] = [
  {
    kind: "baptism",
    label: "Baptism",
    title: "Certificate of Baptism",
    wording: "This is to certify that, according to the Baptismal Register of this parish, the following person received the Sacrament of Holy Baptism.",
    fields: [
      { key: "full_name", label: "Name of the baptised", source: ["entry:subject_name"], required: true },
      { key: "baptismal_name", label: "Baptismal (Christian) name", source: ["person:local_name", "manual"], optional: true },
      { key: "date_of_birth", label: "Date of birth", source: ["field:birth_date", "person:birth_date"], required: true },
      { key: "place_of_birth", label: "Place of birth", source: ["manual"], optional: true },
      { key: "date_of_baptism", label: "Date of baptism", source: ["entry:event_date"], required: true },
      { key: "place_of_baptism", label: "Church of baptism", source: ["entry:place", "parish:name"], required: true },
      { key: "father", label: "Father", source: ["field:father"] },
      { key: "mother", label: "Mother (maiden name)", source: ["field:mother"] },
      { key: "godparents", label: "Godparents / sponsors", source: ["field:godparents"] },
      { key: "minister", label: "Minister of baptism", source: ["entry:minister"] },
      { key: "rite", label: "Church sui iuris / rite", source: ["parish:tradition"], optional: true },
      ref,
      { key: "notations", label: "Notations (confirmation, marriage, orders, profession)", source: ["notations"], long: true },
    ],
  },
  {
    kind: "confirmation",
    label: "Confirmation",
    title: "Certificate of Confirmation",
    wording: "This is to certify that, according to the Confirmation Register of this parish, the following person was sealed with the Gift of the Holy Spirit in the Sacrament of Confirmation.",
    fields: [
      { key: "full_name", label: "Name of the confirmed", source: ["entry:subject_name"], required: true },
      { key: "confirmation_name", label: "Confirmation name", source: ["manual"], optional: true },
      { key: "date_of_confirmation", label: "Date of confirmation", source: ["entry:event_date"], required: true },
      { key: "place_of_confirmation", label: "Church of confirmation", source: ["entry:place", "parish:name"], required: true },
      { key: "minister", label: "Minister (bishop / delegated priest)", source: ["entry:minister"] },
      { key: "sponsor", label: "Sponsor", source: ["field:sponsor"] },
      { key: "date_of_birth", label: "Date of birth", source: ["person:birth_date", "baptism:field.birth_date"], optional: true },
      { key: "father", label: "Father", source: ["baptism:field.father", "manual"], optional: true },
      { key: "mother", label: "Mother", source: ["baptism:field.mother", "manual"], optional: true },
      { key: "baptism", label: "Baptism (date and church)", source: ["baptism:summary", "field:baptism_reference"] },
      ref,
    ],
  },
  {
    kind: "holy_communion",
    label: "First Holy Communion",
    title: "Certificate of First Holy Communion",
    wording: "This is to certify that, according to the First Holy Communion Register of this parish, the following child received the Most Holy Eucharist for the first time.",
    fields: [
      { key: "full_name", label: "Name of the communicant", source: ["entry:subject_name"], required: true },
      { key: "date_of_communion", label: "Date of First Holy Communion", source: ["entry:event_date"], required: true },
      { key: "place_of_communion", label: "Church", source: ["entry:place", "parish:name"], required: true },
      { key: "celebrant", label: "Celebrant", source: ["entry:minister"] },
      { key: "parents", label: "Parents / guardians", source: ["field:parents", "baptism:parents"] },
      { key: "date_of_birth", label: "Date of birth", source: ["person:birth_date", "baptism:field.birth_date"], optional: true },
      { key: "baptism", label: "Baptism (date and church)", source: ["baptism:summary", "field:baptism_reference"] },
      { key: "baptism_parish", label: "Parish of baptism", source: ["field:baptism_parish", "baptism:place"], optional: true },
      { key: "preparation", label: "Catechism / preparation reference", source: ["field:preparation_reference"], optional: true },
      ref,
    ],
  },
  {
    kind: "marriage",
    label: "Marriage",
    title: "Certificate of Marriage",
    wording: "This is to certify that, according to the Marriage Register of this parish, the following persons were united in Holy Matrimony according to the rite of the Catholic Church.",
    statement: "This church record does not replace a civil marriage certificate.",
    fields: [
      { key: "bridegroom", label: "Bridegroom", source: ["entry:subject_name"], required: true },
      { key: "bridegroom_parents", label: "Parents of the bridegroom", source: ["baptism:parents", "manual"], optional: true },
      { key: "bride", label: "Bride", source: ["field:spouse_name"], required: true },
      { key: "bride_parents", label: "Parents of the bride", source: ["manual"], optional: true },
      { key: "date_of_marriage", label: "Date of marriage", source: ["entry:event_date"], required: true },
      { key: "place_of_marriage", label: "Church of marriage", source: ["entry:place", "parish:name"], required: true },
      { key: "officiant", label: "Officiating priest (assisting witness)", source: ["entry:minister"] },
      { key: "witnesses", label: "Witnesses", source: ["field:witnesses"] },
      { key: "dispensation", label: "Dispensation / permission (if any)", source: ["manual"], optional: true },
      { key: "civil_registration", label: "Civil registration no. (if supplied)", source: ["manual"], optional: true },
      ref,
    ],
  },
  {
    kind: "death",
    label: "Death & burial",
    title: "Certificate of Death and Burial",
    wording: "This is to certify that, according to the Death Register of this parish, the funeral rites of the Church were celebrated for the following person.",
    statement: "This church record does not replace a civil death certificate.",
    fields: [
      { key: "full_name", label: "Name of the deceased", source: ["entry:subject_name"], required: true },
      { key: "age", label: "Age / date of birth", source: ["person:age"] },
      { key: "date_of_death", label: "Date of death", source: ["entry:event_date"], required: true },
      { key: "place_of_death", label: "Place of death", source: ["entry:place"] },
      { key: "next_of_kin", label: "Spouse / next of kin", source: ["field:next_of_kin"] },
      { key: "last_sacraments", label: "Last sacraments received", source: ["manual"], optional: true },
      { key: "date_of_burial", label: "Date of burial", source: ["field:burial_date"] },
      { key: "place_of_burial", label: "Place of burial / cemetery", source: ["field:burial_place"] },
      { key: "officiant", label: "Officiant of the funeral rites", source: ["entry:minister"] },
      ref,
    ],
  },
  {
    kind: "burial",
    label: "Burial",
    title: "Certificate of Burial",
    wording: "This is to certify that, according to the Burial Register of this parish, the following person was laid to rest with the rites of the Church.",
    fields: [
      { key: "full_name", label: "Name of the deceased", source: ["entry:subject_name"], required: true },
      { key: "age", label: "Age / date of birth", source: ["person:age"], optional: true },
      { key: "date_of_death", label: "Date of death", source: ["field:death_date"] },
      { key: "date_of_burial", label: "Date of burial", source: ["entry:event_date"], required: true },
      { key: "cemetery", label: "Cemetery / place of burial", source: ["field:cemetery", "entry:place"], required: true },
      { key: "grave", label: "Grave / vault reference", source: ["field:grave_reference"], optional: true },
      { key: "next_of_kin", label: "Next of kin", source: ["field:next_of_kin"] },
      { key: "officiant", label: "Officiant", source: ["entry:minister"] },
      ref,
    ],
  },
  {
    kind: "birth",
    label: "Birth information",
    title: "Parish Record of Birth",
    wording: "This is to certify that the following birth information is recorded in the registers of this parish.",
    statement: "This is a church record of birth information. It is not a government-issued birth certificate.",
    fields: [
      { key: "child_name", label: "Name of the child", source: ["entry:subject_name"], required: true },
      { key: "date_of_birth", label: "Date of birth", source: ["entry:event_date"], required: true },
      { key: "place_of_birth", label: "Place of birth", source: ["field:birth_place", "entry:place"] },
      { key: "parents", label: "Parents / guardians", source: ["field:parents"] },
      { key: "civil_registration", label: "Civil birth registration no. (if supplied)", source: ["manual"], optional: true },
      ref,
    ],
  },
];
/** Fields filled at issuance on every certificate. */
export const issuanceFields = {
  purposes: [
    "For marriage",
    "For confirmation / First Holy Communion",
    "For ordination / religious life",
    "For school or college admission",
    "For employment / official use",
    "For godparent / sponsor eligibility",
    "Personal record",
    "Other",
  ],
};
export type Design = {
  key: string;
  name: string;
  description: string;
  paper: string;
  ink: string;
  primary: string;
  accent: string;
  font: "serif" | "sans";
  border: "double" | "ornate" | "thin" | "arch" | "stars" | "band" | "knot" | "ledger" | "stained" | "seal";
  emblem: "cross" | "chi-rho" | "mar-thoma" | "dove" | "monogram";
  layout: "centered" | "ledger";
};
export const certificateDesigns: Design[] = [
  { key: "classic", name: "Classic Parchment", description: "Warm parchment, double gold rule and a centred Latin cross — the timeless parish certificate.", paper: "#fbf6e9", ink: "#2b2418", primary: "#7a5a1e", accent: "#c9a45f", font: "serif", border: "double", emblem: "cross", layout: "centered" },
  { key: "cathedral", name: "Cathedral Arch", description: "Gothic arch frame in deep burgundy, inspired by cathedral windows.", paper: "#fdf9f3", ink: "#2a1717", primary: "#7b1f2b", accent: "#c79a52", font: "serif", border: "arch", emblem: "chi-rho", layout: "centered" },
  { key: "modern", name: "Modern Minimal", description: "Clean white page, one green accent rule and a left-aligned parish heading.", paper: "#ffffff", ink: "#1e2b26", primary: "#1b4a3e", accent: "#c9a45f", font: "sans", border: "thin", emblem: "cross", layout: "centered" },
  { key: "marian", name: "Marian Blue", description: "Soft Marian blue with a border of stars, suited to sacraments of childhood.", paper: "#f8fbff", ink: "#16243a", primary: "#2b4f8a", accent: "#b9a05a", font: "serif", border: "stars", emblem: "monogram", layout: "centered" },
  { key: "byzantine", name: "Byzantine Gold", description: "Rich gold frame with a patterned inner band and an icon-style cross.", paper: "#fffaf0", ink: "#2a210f", primary: "#8a6514", accent: "#d4af5a", font: "serif", border: "ornate", emblem: "cross", layout: "centered" },
  { key: "heritage", name: "Kerala Heritage", description: "Maroon and gold ornamental band with the Mar Thoma cross for Syro-Malabar parishes.", paper: "#fffaf3", ink: "#2b1a14", primary: "#7a2418", accent: "#c79a3c", font: "serif", border: "band", emblem: "mar-thoma", layout: "centered" },
  { key: "celtic", name: "Celtic Knot", description: "Evergreen interlace corners framing a calm, readable page.", paper: "#fbfcf7", ink: "#1d2a1f", primary: "#2d5a3a", accent: "#9fb07a", font: "serif", border: "knot", emblem: "cross", layout: "centered" },
  { key: "registry", name: "Archival Register Extract", description: "Formal register-extract layout: every field in a ruled table, like the page of the book.", paper: "#ffffff", ink: "#1f2421", primary: "#263c35", accent: "#8a9a90", font: "sans", border: "ledger", emblem: "monogram", layout: "ledger" },
  { key: "stained", name: "Stained Glass", description: "Jewel-toned geometric border recalling a stained-glass rose window.", paper: "#fffdf8", ink: "#1f1d2b", primary: "#3b3a7a", accent: "#b44a31", font: "serif", border: "stained", emblem: "dove", layout: "centered" },
  { key: "royal", name: "Royal Seal", description: "Navy frame with a gold seal medallion — formal and authoritative.", paper: "#fbfaf5", ink: "#141c2e", primary: "#1c2d55", accent: "#c9a45f", font: "serif", border: "seal", emblem: "chi-rho", layout: "centered" },
];
export type CertTemplate = { key: string; kind: string; design: string; name: string };
/** Ten templates per module: every module in every design. */
export const certificateTemplates: CertTemplate[] = certificateModules.flatMap((m) =>
  certificateDesigns.map((d) => ({ key: `${m.kind}:${d.key}`, kind: m.kind, design: d.key, name: `${d.name} — ${m.title}` })),
);
export const moduleOf = (kind: string) => certificateModules.find((m) => m.kind === kind);
export const designOf = (key: string) => certificateDesigns.find((d) => d.key === key) || certificateDesigns[0];
export const templateOf = (key: string) => certificateTemplates.find((t) => t.key === key);
export const NOT_GIVEN = "—";
/** Sample values for the gallery preview. */
export const sampleValues: Record<string, string> = {
  full_name: "Maria Thomas",
  child_name: "Maria Thomas",
  baptismal_name: "Maria",
  date_of_birth: "2019-03-14",
  place_of_birth: "Kochi",
  date_of_baptism: "2019-04-07",
  place_of_baptism: "St. Mary’s Parish",
  father: "Thomas Joseph",
  mother: "Anna Thomas (née Mathew)",
  godparents: "George Varghese, Rose Philip",
  minister: "Rev. Fr. Daniel Thomas",
  rite: "Syro-Malabar",
  register_ref: "Book IV · Page 42 · No. 118",
  notations: "No notations",
  confirmation_name: "Teresa",
  date_of_confirmation: "2031-05-18",
  place_of_confirmation: "St. Mary’s Parish",
  sponsor: "Rose Philip",
  baptism: "7 April 2019, St. Mary’s Parish",
  date_of_communion: "2027-04-25",
  place_of_communion: "St. Mary’s Parish",
  celebrant: "Rev. Fr. Joel Mathew",
  parents: "Thomas Joseph and Anna Thomas",
  bridegroom: "John Varghese",
  bride: "Maria Thomas",
  date_of_marriage: "2026-11-21",
  place_of_marriage: "St. Mary’s Parish",
  officiant: "Rev. Fr. Daniel Thomas",
  witnesses: "Paul Joseph, Esther Philip",
  age: "84 years",
  date_of_death: "2026-10-02",
  date_of_burial: "2026-10-03",
  place_of_burial: "Parish cemetery",
  cemetery: "Parish cemetery",
  next_of_kin: "Joseph Thomas (son)",
};
export const prettyDate = (v?: string | null) => {
  if (!v) return v || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const [y, m, d] = v.split("-").map(Number);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${d} ${months[m - 1]} ${y}`;
};
