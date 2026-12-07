import PDFDocument from "pdfkit";
import { amountInWords, copyCaptions, detailFields, formatAmount, paperFormats, paymentModeLabels, type DetailField, type PaperFormat } from "../shared/bookings.js";

/*
 * Booking receipts. The layout follows the printer chosen by the super administrator for the parish or
 * sub-parish: an 80 / 58 mm thermal roll (counter printers), an A5 slip, a full A4 page, or A4 with an office
 * counterfoil (the paper "receipt book" practice: one copy for the devotee, one kept by the parish).
 *  - Paid bookings print as RECEIPT with a PAID stamp, the payment mode and the amount in words.
 *  - Unpaid bookings print as BOOKING SLIP with PAYMENT DUE, so nobody mistakes them for a receipt.
 *  - Reprints say DUPLICATE; cancelled bookings carry a CANCELLED mark and the reason.
 */
export type ReceiptProfile = {
  name: string;
  paper: PaperFormat;
  copies: number;
  show_logo: boolean;
  header_note: string;
  footer_note: string;
};
export type ReceiptData = {
  parish: { name: string; address?: string; phone?: string; email?: string; org?: string };
  station?: string | null;
  type_name: string;
  receipt_title: string;
  booking_no: string;
  receipt_no?: string | null;
  booked_on: string | Date;
  devotee_name: string;
  membership_no?: string | null;
  phone?: string;
  address?: string;
  details: Record<string, string>;
  fields: string[];
  service_date?: string | null;
  service_time?: string | null;
  quantity: number;
  amount: number;
  status: "booked" | "paid" | "cancelled";
  payment_mode?: string | null;
  payment_ref?: string;
  paid_on?: string | null;
  received_by_name?: string;
  cancel_reason?: string | null;
  completed_on?: string | null;
  notes?: string;
  duplicate: boolean;
  print_no: number;
  printed_by: string;
};

const pine = "#173a30",
  gold = "#9a7630",
  ink = "#1f2520",
  muted = "#5a655d",
  rule = "#d9d2bf",
  paidGreen = "#1f6b45",
  dueRed = "#a3362a";
const safe = (v: unknown) =>
  String(v ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/₹/g, "Rs.")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function dateText(v?: string | Date | null) {
  if (!v) return "";
  const s = v instanceof Date ? v.toISOString() : String(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${Number(m[3])} ${months[+m[2] - 1]} ${m[1]}` : s;
}
export function timeText(v?: string | null) {
  if (!v) return "";
  const [h, m] = v.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
function rows(d: ReceiptData) {
  const out: [string, string][] = [["Towards", d.type_name]];
  if (d.service_date) out.push(["Date of service", [dateText(d.service_date), timeText(d.service_time)].filter(Boolean).join(", ")]);
  if (d.quantity > 1) out.push(["Number", String(d.quantity)]);
  for (const k of d.fields) {
    const v = (d.details[k] || "").trim();
    if (v) out.push([detailFields[k as DetailField]?.label || k, v]);
  }
  if (d.station) out.push(["Sub-parish", d.station]);
  return out;
}
const titleOf = (d: ReceiptData) => (d.receipt_no ? `${d.receipt_title} Receipt` : `${d.receipt_title} - Booking slip`).toUpperCase();
const payLine = (d: ReceiptData) =>
  d.receipt_no
    ? [paymentModeLabels[d.payment_mode as keyof typeof paymentModeLabels] || d.payment_mode, d.payment_ref ? `Ref. ${d.payment_ref}` : "", d.paid_on ? `on ${dateText(d.paid_on)}` : ""]
        .filter(Boolean)
        .join("  ")
    : "Payment not yet received";

/** Small IHS emblem used as the parish mark. */
function emblem(doc: PDFKit.PDFDocument, cx: number, cy: number, r: number) {
  doc.save();
  doc.circle(cx, cy, r).lineWidth(1).strokeColor(gold).stroke();
  doc.circle(cx, cy, r - 3).lineWidth(0.5).strokeColor(gold).stroke();
  doc.font("Times-Bold").fontSize(r * 0.72).fillColor(pine).text("IHS", cx - r, cy - r * 0.36, { width: r * 2, align: "center", lineBreak: false });
  doc.restore();
}
function stamp(doc: PDFKit.PDFDocument, x: number, y: number, text: string, color: string, sub = "") {
  doc.save();
  doc.rotate(-12, { origin: [x, y] });
  doc.font("Helvetica-Bold").fontSize(15);
  const w = Math.max(doc.widthOfString(text), sub ? doc.font("Helvetica").fontSize(7).widthOfString(sub) : 0) + 22;
  const h = sub ? 34 : 26;
  doc.roundedRect(x - w / 2, y - h / 2, w, h, 4).lineWidth(2).strokeColor(color).stroke();
  doc.roundedRect(x - w / 2 + 3, y - h / 2 + 3, w - 6, h - 6, 3).lineWidth(0.6).strokeColor(color).stroke();
  doc.font("Helvetica-Bold").fontSize(15).fillColor(color).text(text, x - w / 2, y - h / 2 + 6, { width: w, align: "center", lineBreak: false, characterSpacing: 1.5 });
  if (sub) doc.font("Helvetica").fontSize(7).fillColor(color).text(sub, x - w / 2, y + 5, { width: w, align: "center", lineBreak: false });
  doc.restore();
}

/** Card layout for A5 / A4 / half-A4 counterfoils. Draws inside the box and returns nothing. */
function drawCard(doc: PDFKit.PDFDocument, d: ReceiptData, p: ReceiptProfile, box: { x: number; y: number; w: number; h: number }, caption: string, compact: boolean) {
  const pad = compact ? 26 : 34;
  const L = box.x + pad,
    W = box.w - pad * 2,
    R = L + W;
  let y = box.y + (compact ? 20 : 28);
  doc.rect(box.x, box.y, box.w, 4).fill(pine);
  // Letterhead
  const logo = p.show_logo;
  const textX = logo ? L + 46 : L,
    textW = logo ? W - 46 - 80 : W - 80;
  if (logo) emblem(doc, L + 19, y + 19, 19);
  if (d.parish.org) {
    doc.font("Helvetica").fontSize(6.8).fillColor(gold).text(safe(d.parish.org).toUpperCase(), textX, y, { width: textW, height: 9, characterSpacing: 0.8, ellipsis: true });
    y += 10;
  }
  doc.font("Times-Bold").fontSize(compact ? 14 : 16).fillColor(pine).text(safe(d.parish.name), textX, y, { width: textW, height: compact ? 34 : 40, ellipsis: true });
  y = doc.y + 1;
  const contact = [d.parish.address, [d.parish.phone, d.parish.email].filter(Boolean).join(" · ")].filter(Boolean).join("  ·  ");
  if (contact) {
    doc.font("Helvetica").fontSize(7.2).fillColor(muted).text(safe(contact), textX, y, { width: textW, height: 18, ellipsis: true });
    y = doc.y;
  }
  if (p.header_note) {
    doc.font("Helvetica-Oblique").fontSize(7.2).fillColor(muted).text(safe(p.header_note), textX, y + 1, { width: textW, lineBreak: false, ellipsis: true });
    y = doc.y;
  }
  // Copy caption and number block (top right)
  const top = box.y + (compact ? 20 : 28);
  doc.font("Helvetica-Bold").fontSize(6.8).fillColor(gold).text(safe(caption).toUpperCase(), R - 104, top, { width: 104, align: "right", characterSpacing: 0.8 });
  if (d.duplicate) {
    doc.roundedRect(R - 62, top + 12, 62, 13, 2).fill(dueRed);
    doc.font("Helvetica-Bold").fontSize(7).fillColor("#fff").text("DUPLICATE", R - 62, top + 15.5, { width: 62, align: "center", characterSpacing: 0.8 });
  }
  y = Math.max(y, top + 40) + 6;
  doc.moveTo(L, y).lineTo(R, y).lineWidth(0.8).strokeColor(gold).stroke();
  y += 8;
  // Title band
  doc.font("Helvetica-Bold").fontSize(compact ? 10.5 : 12).fillColor(ink).text(safe(titleOf(d)), L, y, { width: W, align: "center", characterSpacing: 1 });
  y = doc.y + 6;
  // Numbers
  const half = W / 2;
  const meta: [string, string][] = d.receipt_no
    ? [
        ["Receipt no.", d.receipt_no],
        ["Receipt date", dateText(d.paid_on)],
        ["Booking no.", d.booking_no],
        ["Booked on", dateText(d.booked_on)],
      ]
    : [
        ["Booking no.", d.booking_no],
        ["Booked on", dateText(d.booked_on)],
      ];
  for (let i = 0; i < meta.length; i += 2) {
    for (let j = 0; j < 2 && i + j < meta.length; j++) {
      const [k, v] = meta[i + j];
      const x = L + j * half;
      doc.font("Helvetica").fontSize(7.5).fillColor(muted).text(k, x, y, { width: 70, lineBreak: false });
      doc.font("Helvetica-Bold").fontSize(9).fillColor(ink).text(safe(v), x + 70, y - 0.8, { width: half - 74, lineBreak: false, ellipsis: true });
    }
    y += 14;
  }
  y += 4;
  // Received from
  doc.font("Helvetica").fontSize(8).fillColor(muted).text(d.receipt_no ? "Received with thanks from" : "Booked by", L, y);
  y = doc.y + 1;
  const who = [d.devotee_name, d.membership_no ? `(Member ${d.membership_no})` : ""].filter(Boolean).join("  ");
  doc.font("Times-Bold").fontSize(compact ? 12.5 : 14).fillColor(ink).text(safe(who), L, y, { width: W, lineBreak: false, ellipsis: true });
  y = doc.y + 1;
  const reach = [d.address, d.phone].filter(Boolean).join("  ·  ");
  if (reach) {
    doc.font("Helvetica").fontSize(7.5).fillColor(muted).text(safe(reach), L, y, { width: W, height: 11, ellipsis: true, lineBreak: false });
    y = doc.y + 1;
  }
  y += 5;
  // Details table
  const labelW = compact ? 96 : 108;
  const detailRows = rows(d);
  const amountTop = box.y + box.h - (compact ? 118 : 150);
  for (const [k, v] of detailRows) {
    const maxH = Math.max(11, amountTop - y - 6);
    doc.font("Helvetica-Bold").fontSize(8.8);
    const h = Math.min(doc.heightOfString(safe(v), { width: W - labelW }), compact ? 24 : 36, maxH);
    if (y + 10 > amountTop - 4) break;
    doc.font("Helvetica").fontSize(8).fillColor(muted).text(safe(k), L, y + 0.6, { width: labelW - 6, lineBreak: false, ellipsis: true });
    doc.font("Helvetica-Bold").fontSize(8.8).fillColor(ink).text(safe(v), L + labelW, y, { width: W - labelW, height: h, ellipsis: true });
    y += h + 4;
    doc.moveTo(L, y - 2).lineTo(R, y - 2).lineWidth(0.3).strokeColor(rule).stroke();
  }
  // Amount box
  y = Math.min(y + 8, amountTop);
  const boxH = 44;
  doc.roundedRect(L, y, W, boxH, 5).fill("#f5efe1");
  doc.font("Helvetica").fontSize(7).fillColor(gold).text("AMOUNT", L + 12, y + 7, { characterSpacing: 1 });
  doc.font("Helvetica-Bold").fontSize(compact ? 16 : 18).fillColor(pine).text(`Rs. ${formatAmount(d.amount)}`, L + 12, y + 16, { width: W / 2, lineBreak: false });
  doc.font("Helvetica-Oblique").fontSize(7.6).fillColor(ink).text(safe(amountInWords(d.amount)), L + W / 2 - 20, y + 9, { width: W / 2 + 8, height: 28, ellipsis: true });
  y += boxH + 7;
  doc.font("Helvetica").fontSize(7.8).fillColor(muted).text("Payment: ", L, y, { continued: true }).font("Helvetica-Bold").fillColor(ink).text(safe(payLine(d)));
  y = doc.y + 2;
  if (d.received_by_name && d.receipt_no) {
    doc.font("Helvetica").fontSize(7.8).fillColor(muted).text("Received by: ", L, y, { continued: true }).font("Helvetica-Bold").fillColor(ink).text(safe(d.received_by_name));
    y = doc.y + 2;
  }
  // Signature
  const sigY = box.y + box.h - (compact ? 40 : 50);
  doc.moveTo(R - 150, sigY).lineTo(R, sigY).lineWidth(0.6).strokeColor(muted).stroke();
  doc.font("Helvetica").fontSize(7).fillColor(muted).text("Parish priest / Accountant", R - 150, sigY + 3, { width: 150, align: "center" });
  const foot = [p.footer_note, `Printed ${dateText(new Date())} by ${d.printed_by}${d.print_no > 1 ? ` · copy ${d.print_no}` : ""} · Vestry`].filter(Boolean);
  doc.font("Helvetica-Oblique").fontSize(6.8).fillColor(muted).text(safe(foot.join("   ")), L, sigY + 3, { width: W - 165, height: 20, ellipsis: true });
  // Stamps
  if (d.status === "cancelled") {
    doc.save();
    doc.rotate(-24, { origin: [box.x + box.w / 2, box.y + box.h / 2] });
    doc.font("Helvetica-Bold").fontSize(compact ? 46 : 58).fillColor(dueRed).fillOpacity(0.16).text("CANCELLED", box.x, box.y + box.h / 2 - 30, { width: box.w, align: "center", lineBreak: false });
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(7.6).fillColor(dueRed).text(safe(`Cancelled: ${d.cancel_reason || ""}`), L, sigY - 14, { width: W - 165, lineBreak: false, ellipsis: true });
  } else {
    const stampY = Math.min(y + 26, sigY - 26);
    if (d.receipt_no) stamp(doc, R - 70, stampY, "PAID", paidGreen, dateText(d.paid_on));
    else stamp(doc, R - 80, stampY, "PAYMENT DUE", dueRed);
  }
}

/** Thermal roll layout: one narrow column; returns the height used. */
function drawRoll(doc: PDFKit.PDFDocument, d: ReceiptData, p: ReceiptProfile, width: number, startY: number, caption: string) {
  const narrow = width < 200;
  const pad = narrow ? 8 : 12;
  const L = pad,
    W = width - pad * 2;
  const fs = narrow ? 7.4 : 8.4;
  let y = startY;
  const center = (text: string, font: string, size: number, color = ink, gap = 1) => {
    doc.font(font).fontSize(size).fillColor(color).text(safe(text), L, y, { width: W, align: "center" });
    y = doc.y + gap;
  };
  const dash = () => {
    doc.moveTo(L, y + 2).lineTo(L + W, y + 2).dash(2, { space: 2 }).lineWidth(0.6).strokeColor("#000").stroke().undash();
    y += 6;
  };
  const pair = (k: string, v: string, bold = false) => {
    const kw = narrow ? 54 : 70;
    doc.font("Helvetica").fontSize(fs).fillColor(ink).text(safe(k), L, y, { width: kw - 3 });
    const labelEnd = doc.y;
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(fs).text(safe(v), L + kw, y, { width: W - kw });
    y = Math.max(doc.y, labelEnd, y + fs + 2) + 1;
  };
  if (p.show_logo && !narrow) {
    emblem(doc, width / 2, y + 13, 12);
    y += 30;
  }
  if (d.parish.org) center(d.parish.org, "Helvetica", fs - 1.4, muted);
  center(d.parish.name, "Helvetica-Bold", fs + 2.6);
  if (d.parish.address) center(d.parish.address, "Helvetica", fs - 1);
  if (d.parish.phone) center(`Ph: ${d.parish.phone}`, "Helvetica", fs - 1);
  if (p.header_note) center(p.header_note, "Helvetica-Oblique", fs - 1);
  dash();
  center(titleOf(d), "Helvetica-Bold", fs + 1);
  center(`${caption}${d.duplicate ? " - DUPLICATE" : ""}`, "Helvetica", fs - 1.2, muted, 3);
  dash();
  if (d.receipt_no) {
    pair("Receipt no", d.receipt_no, true);
    pair("Date", dateText(d.paid_on));
  }
  pair("Booking no", d.booking_no, !d.receipt_no);
  pair("Booked on", dateText(d.booked_on));
  dash();
  pair(d.receipt_no ? "Received from" : "Booked by", d.devotee_name, true);
  if (d.membership_no) pair("Member no", d.membership_no);
  if (d.phone) pair("Phone", d.phone);
  for (const [k, v] of rows(d)) pair(k, v);
  dash();
  center(`Rs. ${formatAmount(d.amount)}`, "Helvetica-Bold", fs + 5, ink, 1);
  center(amountInWords(d.amount), "Helvetica-Oblique", fs - 1, ink, 3);
  pair("Payment", payLine(d));
  if (d.received_by_name && d.receipt_no) pair("Received by", d.received_by_name);
  y += 2;
  if (d.status === "cancelled") center(`*** CANCELLED: ${d.cancel_reason || ""} ***`, "Helvetica-Bold", fs, "#000", 2);
  else center(d.receipt_no ? "***  PAID  ***" : "***  PAYMENT DUE  ***", "Helvetica-Bold", fs + 2, "#000", 2);
  y += narrow ? 12 : 16;
  doc.moveTo(L + W * 0.35, y).lineTo(L + W, y).lineWidth(0.5).strokeColor("#000").stroke();
  y += 2;
  doc.font("Helvetica").fontSize(fs - 1.6).fillColor(ink).text("Authorised signature", L + W * 0.35, y, { width: W * 0.65, align: "center" });
  y = doc.y + 4;
  if (p.footer_note) center(p.footer_note, "Helvetica-Oblique", fs - 1.2);
  center(`Printed ${dateText(new Date())} · ${d.printed_by}${d.print_no > 1 ? ` · copy ${d.print_no}` : ""}`, "Helvetica", fs - 2, muted);
  return y - startY;
}

/** Builds the receipt PDF for the printer profile. */
export function receiptPdf(d: ReceiptData, profile: ReceiptProfile): PDFKit.PDFDocument {
  const spec = paperFormats[profile.paper] || paperFormats.a5;
  const info = { Title: `${d.receipt_no || d.booking_no} - ${d.receipt_title}`, Author: "Vestry", Subject: d.parish.name };
  const copies = Math.min(3, Math.max(1, profile.copies || 1));
  if (spec.roll) {
    // Measure first, then size the roll page exactly so the printer feeds no blank paper.
    const probe = new PDFDocument({ size: [spec.width, 4000], margin: 0, autoFirstPage: true });
    let total = 10;
    for (let i = 0; i < copies; i++) total += drawRoll(probe, d, profile, spec.width, total, copyCaptions[i] || `Copy ${i + 1}`) + (i < copies - 1 ? 26 : 12);
    probe.end();
    const doc = new PDFDocument({ size: [spec.width, Math.ceil(total + 8)], margin: 0, info });
    let y = 10;
    for (let i = 0; i < copies; i++) {
      y += drawRoll(doc, d, profile, spec.width, y, copyCaptions[i] || `Copy ${i + 1}`);
      if (i < copies - 1) {
        doc.font("Helvetica").fontSize(6).fillColor("#000").text("- - - - - -  cut here  - - - - - -", 0, y + 8, { width: spec.width, align: "center" });
        y += 26;
      }
    }
    return doc;
  }
  const size: [number, number] = [spec.width, (spec as { height: number }).height];
  const doc = new PDFDocument({ size, margin: 0, autoFirstPage: false, info });
  if (profile.paper === "a4_duplicate") {
    doc.addPage({ size, margin: 0 });
    const half = size[1] / 2;
    drawCard(doc, d, profile, { x: 0, y: 0, w: size[0], h: half }, copyCaptions[0], true);
    doc.moveTo(14, half).lineTo(size[0] - 14, half).dash(4, { space: 3 }).lineWidth(0.7).strokeColor(muted).stroke().undash();
    doc.font("Helvetica").fontSize(6).fillColor(muted).text("cut here", 0, half - 3, { width: size[0], align: "center" });
    drawCard(doc, d, profile, { x: 0, y: half, w: size[0], h: half }, copyCaptions[1], true);
    return doc;
  }
  for (let i = 0; i < copies; i++) {
    doc.addPage({ size, margin: 0 });
    drawCard(doc, d, profile, { x: 0, y: 0, w: size[0], h: size[1] }, copies > 1 ? copyCaptions[i] : "Receipt", profile.paper === "a5");
  }
  return doc;
}
