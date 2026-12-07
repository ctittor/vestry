// Bookings & receipts: Mass intentions, Nercha (vows), offerings, Oppees, sacraments, ceremonies and functions.
// Shared by the API, the receipt printer and the web application.

/** Information that can be asked for on a booking. Each booking type chooses the fields it needs. */
export const detailFields = {
  intention: { label: "Intention", hint: "For whom or for what the Mass / prayer is offered", multiline: true },
  departed_name: { label: "Name of the departed", hint: "Person for whom Oppees / requiem is offered" },
  departed_date: { label: "Date of death / anniversary", hint: "e.g. 12 March 2019 or 1st anniversary" },
  beneficiary: { label: "Offered for", hint: "Person or family the offering is for" },
  vow_description: { label: "Vow / Nercha", hint: "What is being offered (e.g. candles, Nercha meal, gold)", multiline: true },
  occasion: { label: "Occasion", hint: "e.g. birthday, wedding anniversary, thanksgiving" },
  child_name: { label: "Name of the child", hint: "" },
  parents: { label: "Parents", hint: "Father and mother" },
  godparents: { label: "Godparents", hint: "" },
  bride_groom: { label: "Bride and bridegroom", hint: "" },
  deceased_name: { label: "Name of the deceased", hint: "" },
  place: { label: "Place / address", hint: "House, vehicle, shop or venue", multiline: true },
  function_name: { label: "Function / event", hint: "e.g. wedding reception, meeting, retreat" },
  venue: { label: "Hall / venue", hint: "Parish hall, church, grotto…" },
  days: { label: "Number of days", hint: "For novenas and series of Masses" },
  celebrant: { label: "Celebrant requested", hint: "Optional" },
} as const;
export type DetailField = keyof typeof detailFields;
export const detailKeys = Object.keys(detailFields) as DetailField[];

export const bookingCategories = ["mass", "vow", "offering", "oppees", "sacrament", "funeral", "blessing", "novena", "function", "other"] as const;
export type BookingCategory = (typeof bookingCategories)[number];
export const categoryLabels: Record<BookingCategory, string> = {
  mass: "Holy Mass / Qurbana",
  vow: "Nercha (vow)",
  offering: "Offering",
  oppees: "Oppees",
  sacrament: "Sacrament",
  funeral: "Funeral & burial",
  blessing: "Blessing",
  novena: "Novena & devotions",
  function: "Function / hall",
  other: "Other",
};

export type BookingTypeDefault = {
  code: string;
  name: string;
  category: BookingCategory;
  receipt_title: string;
  default_amount: number;
  needs_schedule: boolean;
  fields: DetailField[];
  required: DetailField[];
};
/** Booking types every parish starts with. Parishes rename them, set their own amounts and add more. */
export const defaultBookingTypes: BookingTypeDefault[] = [
  { code: "holy_mass", name: "Holy Mass intention", category: "mass", receipt_title: "Holy Mass Intention", default_amount: 0, needs_schedule: true, fields: ["intention", "occasion", "celebrant"], required: ["intention"] },
  { code: "solemn_qurbana", name: "Solemn Qurbana (Raza)", category: "mass", receipt_title: "Solemn Qurbana", default_amount: 0, needs_schedule: true, fields: ["intention", "occasion", "celebrant"], required: ["intention"] },
  { code: "nercha", name: "Nercha (vow)", category: "vow", receipt_title: "Nercha (Vow) Offering", default_amount: 0, needs_schedule: false, fields: ["vow_description", "beneficiary", "intention"], required: ["vow_description"] },
  { code: "offering", name: "Offering (Kazhcha)", category: "offering", receipt_title: "Offering", default_amount: 0, needs_schedule: false, fields: ["beneficiary", "occasion", "intention"], required: [] },
  { code: "oppees", name: "Oppees (prayer for the departed)", category: "oppees", receipt_title: "Oppees", default_amount: 0, needs_schedule: true, fields: ["departed_name", "departed_date", "intention"], required: ["departed_name"] },
  { code: "requiem_mass", name: "Requiem Mass / anniversary", category: "mass", receipt_title: "Requiem Mass", default_amount: 0, needs_schedule: true, fields: ["departed_name", "departed_date", "intention"], required: ["departed_name"] },
  { code: "baptism", name: "Baptism", category: "sacrament", receipt_title: "Baptism Booking", default_amount: 0, needs_schedule: true, fields: ["child_name", "parents", "godparents"], required: ["child_name"] },
  { code: "marriage", name: "Marriage", category: "sacrament", receipt_title: "Marriage Booking", default_amount: 0, needs_schedule: true, fields: ["bride_groom", "celebrant", "venue"], required: ["bride_groom"] },
  { code: "funeral", name: "Funeral & burial", category: "funeral", receipt_title: "Funeral Services", default_amount: 0, needs_schedule: true, fields: ["deceased_name", "place"], required: ["deceased_name"] },
  { code: "blessing", name: "House / vehicle blessing", category: "blessing", receipt_title: "Blessing", default_amount: 0, needs_schedule: true, fields: ["place", "occasion"], required: ["place"] },
  { code: "novena", name: "Novena / devotion", category: "novena", receipt_title: "Novena", default_amount: 0, needs_schedule: true, fields: ["intention", "days"], required: [] },
  { code: "hall_booking", name: "Parish hall / function", category: "function", receipt_title: "Function Booking", default_amount: 0, needs_schedule: true, fields: ["function_name", "venue", "occasion"], required: ["function_name"] },
  { code: "other", name: "Other ceremony or offering", category: "other", receipt_title: "Receipt", default_amount: 0, needs_schedule: false, fields: ["intention", "occasion"], required: [] },
];

export const paymentModes = ["cash", "upi", "cheque", "bank_transfer", "card", "other"] as const;
export type PaymentMode = (typeof paymentModes)[number];
export const paymentModeLabels: Record<PaymentMode, string> = {
  cash: "Cash",
  upi: "UPI",
  cheque: "Cheque / DD",
  bank_transfer: "Bank transfer",
  card: "Card",
  other: "Other",
};
export const bookingStatuses = ["booked", "paid", "cancelled"] as const;
export const statusLabels: Record<string, string> = { booked: "Payment due", paid: "Paid", cancelled: "Cancelled" };

export const stationKinds = ["sub_parish", "chapel", "mission_station", "shrine", "institution"] as const;
export const stationKindLabels: Record<string, string> = {
  sub_parish: "Sub-parish",
  chapel: "Chapel",
  mission_station: "Mission station",
  shrine: "Shrine / pilgrim centre",
  institution: "Institution",
};

/** Paper formats a receipt printer can use. Sizes in PDF points (1 mm = 2.8346 pt). */
export const paperFormats = {
  thermal_80: { label: "Thermal roll 80 mm (3 inch)", width: 226.77, roll: true },
  thermal_58: { label: "Thermal roll 58 mm (2 inch)", width: 164.41, roll: true },
  a5: { label: "A5 receipt (half A4)", width: 419.53, height: 595.28, roll: false },
  a4: { label: "A4 full page", width: 595.28, height: 841.89, roll: false },
  a4_duplicate: { label: "A4 with office counterfoil (2 copies, cut line)", width: 595.28, height: 841.89, roll: false },
} as const;
export type PaperFormat = keyof typeof paperFormats;
export const paperKeys = Object.keys(paperFormats) as PaperFormat[];
export const printerScopes = ["archdiocese", "forane", "parish", "station"] as const;
export type PrinterScope = (typeof printerScopes)[number];
export const printerScopeLabels: Record<PrinterScope, string> = {
  archdiocese: "Archdiocese default",
  forane: "Forane",
  parish: "Parish",
  station: "Sub-parish / chapel",
};
/** Copy captions for printers that print more than one copy of each receipt. */
export const copyCaptions = ["Devotee copy", "Office copy", "Accounts copy"];

/** Indian financial year (April to March) label for a date, e.g. 2026-27. */
export function financialYear(d: string | Date) {
  const s = typeof d === "string" ? d : d.toISOString().slice(0, 10);
  const y = Number(s.slice(0, 4)),
    m = Number(s.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function below100(n: number) {
  return n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : "");
}
function below1000(n: number) {
  const h = Math.floor(n / 100),
    r = n % 100;
  return [h ? ones[h] + " Hundred" : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}
/** Amount in words in the Indian numbering system: 150050.5 → "Rupees One Lakh Fifty Thousand Fifty and Paise Fifty Only". */
export function amountInWords(amount: number) {
  const value = Math.round(Math.max(0, Number(amount) || 0) * 100);
  let rupees = Math.floor(value / 100);
  const paise = value % 100;
  if (!rupees && !paise) return "Rupees Zero Only";
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000);
  rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000);
  rupees %= 100000;
  const thousand = Math.floor(rupees / 1000);
  rupees %= 1000;
  if (crore) parts.push((crore >= 1000 ? amountInWords(crore).replace(/^Rupees |\sOnly$/g, "") : below1000(crore)) + " Crore");
  if (lakh) parts.push(below100(lakh) + " Lakh");
  if (thousand) parts.push(below100(thousand) + " Thousand");
  if (rupees) parts.push(below1000(rupees));
  const words = parts.join(" ");
  return `Rupees ${words || "Zero"}${paise ? ` and Paise ${below100(paise)}` : ""} Only`;
}
/** Indian grouping: 150050.5 → "1,50,050.50". */
export function formatAmount(amount: number | string) {
  const n = Number(amount) || 0;
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
