import { designOf, type Design } from "../shared/certificates.js";

// Draws an archdiocese certificate (snapshot version 2) on an A4 PDFKit page in one of ten designs.
export type CertificateSnapshot = {
  version: 2;
  template_key: string;
  design: string;
  kind: string;
  title: string;
  wording: string;
  statement?: string;
  header: { church: string; address?: string; phone?: string; email?: string; website?: string; forane?: string; archdiocese?: string };
  fields: { key: string; label: string; value: string }[];
  purpose: string;
  remarks?: string;
  validity?: string;
  signatory: { name: string; title: string };
  issued_on: string;
  place?: string;
};
type Doc = PDFKit.PDFDocument;
const W = 595.28,
  H = 841.89;

function fonts(d: Design) {
  return d.font === "sans"
    ? { regular: "Helvetica", bold: "Helvetica-Bold", italic: "Helvetica-Oblique" }
    : { regular: "Times-Roman", bold: "Times-Bold", italic: "Times-Italic" };
}
function star(doc: Doc, x: number, y: number, r: number, color: string) {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  doc.polygon(...pts).fill(color);
}
function diamond(doc: Doc, x: number, y: number, r: number, color: string) {
  doc.polygon([x, y - r], [x + r, y], [x, y + r], [x - r, y]).fill(color);
}
function border(doc: Doc, d: Design) {
  const m = 26;
  doc.save();
  switch (d.border) {
    case "double":
      doc.lineWidth(3).rect(m, m, W - 2 * m, H - 2 * m).stroke(d.accent);
      doc.lineWidth(0.8).rect(m + 8, m + 8, W - 2 * m - 16, H - 2 * m - 16).stroke(d.primary);
      for (const [x, y] of [[m + 8, m + 8], [W - m - 8, m + 8], [m + 8, H - m - 8], [W - m - 8, H - m - 8]]) diamond(doc, x, y, 6, d.accent);
      break;
    case "ornate":
      doc.lineWidth(10).rect(m + 4, m + 4, W - 2 * m - 8, H - 2 * m - 8).stroke(d.accent);
      doc.lineWidth(1).rect(m + 14, m + 14, W - 2 * m - 28, H - 2 * m - 28).stroke(d.primary);
      for (let x = m + 30; x < W - m - 20; x += 18) {
        diamond(doc, x, m + 4, 2.4, "#fff8e6");
        diamond(doc, x, H - m - 4, 2.4, "#fff8e6");
      }
      for (let y = m + 30; y < H - m - 20; y += 18) {
        diamond(doc, m + 4, y, 2.4, "#fff8e6");
        diamond(doc, W - m - 4, y, 2.4, "#fff8e6");
      }
      break;
    case "thin":
      doc.lineWidth(0.8).rect(m, m, W - 2 * m, H - 2 * m).stroke(d.primary);
      doc.rect(m, m, W - 2 * m, 6).fill(d.primary);
      doc.rect(m, m + 6, 90, 2).fill(d.accent);
      break;
    case "arch": {
      const top = m + 60;
      doc.lineWidth(2.5)
        .moveTo(m, H - m)
        .lineTo(m, top)
        .quadraticCurveTo(W / 2, m - 40, W - m, top)
        .lineTo(W - m, H - m)
        .closePath()
        .stroke(d.primary);
      doc.lineWidth(0.8)
        .moveTo(m + 9, H - m - 9)
        .lineTo(m + 9, top + 6)
        .quadraticCurveTo(W / 2, m - 24, W - m - 9, top + 6)
        .lineTo(W - m - 9, H - m - 9)
        .closePath()
        .stroke(d.accent);
      break;
    }
    case "stars":
      doc.lineWidth(1.5).rect(m, m, W - 2 * m, H - 2 * m).stroke(d.primary);
      doc.lineWidth(0.5).rect(m + 6, m + 6, W - 2 * m - 12, H - 2 * m - 12).stroke(d.accent);
      for (let x = m + 24; x < W - m - 10; x += 32) {
        star(doc, x, m + 16, 3.6, d.accent);
        star(doc, x, H - m - 16, 3.6, d.accent);
      }
      break;
    case "band":
      doc.rect(m, m, W - 2 * m, 30).fill(d.primary);
      doc.rect(m, H - m - 30, W - 2 * m, 30).fill(d.primary);
      for (let x = m + 14; x < W - m - 6; x += 16) {
        doc.circle(x, m + 15, 2.5).fill(d.accent);
        doc.circle(x, H - m - 15, 2.5).fill(d.accent);
      }
      doc.lineWidth(1.2).moveTo(m + 6, m + 30).lineTo(m + 6, H - m - 30).stroke(d.accent);
      doc.moveTo(W - m - 6, m + 30).lineTo(W - m - 6, H - m - 30).stroke(d.accent);
      break;
    case "knot": {
      doc.lineWidth(1.2).rect(m + 10, m + 10, W - 2 * m - 20, H - 2 * m - 20).stroke(d.primary);
      for (const [x, y] of [[m + 10, m + 10], [W - m - 10, m + 10], [m + 10, H - m - 10], [W - m - 10, H - m - 10]]) {
        doc.lineWidth(1.6);
        doc.circle(x, y, 14).stroke(d.primary);
        doc.circle(x, y, 8).stroke(d.accent);
        doc.circle(x + (x < W / 2 ? 14 : -14), y, 6).stroke(d.primary);
        doc.circle(x, y + (y < H / 2 ? 14 : -14), 6).stroke(d.primary);
      }
      break;
    }
    case "ledger":
      doc.lineWidth(0.8).rect(m, m, W - 2 * m, H - 2 * m).stroke(d.primary);
      doc.lineWidth(0.4).rect(m + 4, m + 4, W - 2 * m - 8, H - 2 * m - 8).stroke(d.accent);
      break;
    case "stained": {
      const colors = ["#3b3a7a", "#b44a31", "#c9a45f", "#2d6a5a", "#7b1f2b", "#2b4f8a"];
      let i = 0;
      const seg = 22;
      for (let x = m; x < W - m; x += seg) {
        const w = Math.min(seg, W - m - x);
        doc.rect(x, m, w, 12).fill(colors[i % 6]);
        doc.rect(x, H - m - 12, w, 12).fill(colors[(i + 3) % 6]);
        i++;
      }
      for (let y = m + 12; y < H - m - 12; y += seg) {
        const h = Math.min(seg, H - m - 12 - y);
        doc.rect(m, y, 12, h).fill(colors[i % 6]);
        doc.rect(W - m - 12, y, 12, h).fill(colors[(i + 2) % 6]);
        i++;
      }
      doc.lineWidth(0.8).rect(m + 18, m + 18, W - 2 * m - 36, H - 2 * m - 36).stroke(d.primary);
      break;
    }
    case "seal":
      doc.lineWidth(6).rect(m, m, W - 2 * m, H - 2 * m).stroke(d.primary);
      doc.lineWidth(1).rect(m + 10, m + 10, W - 2 * m - 20, H - 2 * m - 20).stroke(d.accent);
      break;
  }
  doc.restore();
}
function emblem(doc: Doc, d: Design, cx: number, cy: number) {
  doc.save();
  doc.lineCap("round");
  switch (d.emblem) {
    case "cross":
      doc.lineWidth(3).moveTo(cx, cy - 16).lineTo(cx, cy + 18).stroke(d.primary);
      doc.moveTo(cx - 11, cy - 5).lineTo(cx + 11, cy - 5).stroke(d.primary);
      break;
    case "chi-rho":
      doc.lineWidth(2.4).moveTo(cx - 11, cy - 11).lineTo(cx + 11, cy + 11).stroke(d.primary);
      doc.moveTo(cx + 11, cy - 11).lineTo(cx - 11, cy + 11).stroke(d.primary);
      doc.moveTo(cx, cy - 18).lineTo(cx, cy + 18).stroke(d.primary);
      doc.circle(cx + 5, cy - 12, 6).stroke(d.primary);
      break;
    case "mar-thoma":
      doc.lineWidth(2.6).moveTo(cx, cy - 18).lineTo(cx, cy + 10).stroke(d.primary);
      doc.moveTo(cx - 12, cy - 6).lineTo(cx + 12, cy - 6).stroke(d.primary);
      for (const [x, y] of [[cx, cy - 20], [cx - 14, cy - 6], [cx + 14, cy - 6]]) {
        doc.circle(x - 2.5, y, 2.2).fill(d.accent);
        doc.circle(x + 2.5, y, 2.2).fill(d.accent);
      }
      doc.lineWidth(1.6).moveTo(cx - 14, cy + 14).quadraticCurveTo(cx, cy + 4, cx + 14, cy + 14).stroke(d.accent);
      doc.moveTo(cx - 9, cy + 19).quadraticCurveTo(cx, cy + 11, cx + 9, cy + 19).stroke(d.accent);
      break;
    case "dove":
      doc.lineWidth(1.8)
        .moveTo(cx - 18, cy + 2)
        .quadraticCurveTo(cx - 4, cy - 2, cx, cy - 14)
        .quadraticCurveTo(cx + 2, cy - 2, cx + 18, cy - 6)
        .quadraticCurveTo(cx + 6, cy + 4, cx + 2, cy + 14)
        .quadraticCurveTo(cx - 4, cy + 6, cx - 18, cy + 2)
        .stroke(d.primary);
      doc.circle(cx + 13, cy - 7, 1.2).fill(d.primary);
      break;
    case "monogram":
      doc.lineWidth(1.2).circle(cx, cy, 18).stroke(d.accent);
      doc.font("Times-Bold").fontSize(13).fillColor(d.primary).text("IHS", cx - 18, cy - 7, { width: 36, align: "center" });
      break;
  }
  doc.restore();
}

export function drawCertificate(
  doc: Doc,
  s: CertificateSnapshot,
  meta: { reference: string; revoked: boolean; verify: string },
) {
  const d = designOf(s.design);
  const f = fonts(d);
  doc.rect(0, 0, W, H).fill(d.paper);
  border(doc, d);
  const inner = d.border === "stained" ? 64 : d.border === "band" ? 54 : 62;
  const left = inner,
    width = W - inner * 2;
  let y = d.border === "band" ? 76 : d.border === "arch" ? 84 : 66;
  emblem(doc, d, W / 2, y + 16);
  y += 44;
  const orgLine = [s.header.archdiocese, s.header.forane].filter(Boolean).join(" · ");
  if (orgLine)
    doc.font(f.regular).fontSize(8.5).fillColor(d.primary).text(orgLine.toUpperCase(), left, y, { width, align: "center", characterSpacing: 1.4 });
  y = doc.y + 4;
  doc.font(f.bold).fontSize(21).fillColor(d.ink).text(s.header.church, left, y, { width, align: "center" });
  y = doc.y + 2;
  const contact = [s.header.address, [s.header.phone, s.header.email, s.header.website].filter(Boolean).join("  ·  ")].filter(Boolean);
  doc.font(f.regular).fontSize(8.5).fillColor(d.ink);
  for (const line of contact) {
    doc.text(String(line), left + 20, y, { width: width - 40, align: "center" });
    y = doc.y + 1;
  }
  y += 8;
  doc.save().lineWidth(0.8).moveTo(W / 2 - 110, y).lineTo(W / 2 + 110, y).stroke(d.accent).restore();
  diamond(doc, W / 2, y, 3, d.accent);
  y += 14;
  doc.font(f.bold).fontSize(22).fillColor(d.primary).text(s.title.toUpperCase(), left, y, { width, align: "center", characterSpacing: 1.2 });
  y = doc.y + 6;
  doc.font(f.italic).fontSize(10.5).fillColor(d.ink).text(s.wording, left + 24, y, { width: width - 48, align: "center", lineGap: 2 });
  y = doc.y + 14;
  // Fields
  const labelW = d.layout === "ledger" ? 190 : 200;
  const valueX = left + 12 + labelW;
  const valueW = width - labelW - 24;
  if (d.layout === "ledger") doc.save().lineWidth(0.6).moveTo(left + 4, y - 4).lineTo(left + width - 4, y - 4).stroke(d.primary).restore();
  for (const field of s.fields) {
    doc.font(f.bold).fontSize(10);
    const valueText = field.value || "—";
    const h = Math.max(doc.heightOfString(valueText, { width: valueW }), doc.font(f.regular).heightOfString(field.label, { width: labelW - 8 }));
    if (d.layout === "ledger") {
      doc.font(f.regular).fontSize(9).fillColor(d.primary).text(field.label, left + 12, y, { width: labelW - 8 });
      doc.font(f.bold).fontSize(10).fillColor(d.ink).text(valueText, valueX, y, { width: valueW });
      y += h + 6;
      doc.save().lineWidth(0.3).moveTo(left + 4, y - 3).lineTo(left + width - 4, y - 3).stroke(d.accent).restore();
    } else {
      doc.font(f.regular).fontSize(9.5).fillColor(d.primary).text(field.label, left + 12, y, { width: labelW - 8, align: "right" });
      doc.font(f.bold).fontSize(10.5).fillColor(d.ink).text(valueText, valueX + 6, y, { width: valueW - 6 });
      y += h + 2;
      doc.save().lineWidth(0.3).dash(1, { space: 2 }).moveTo(valueX + 6, y).lineTo(left + width - 12, y).stroke(d.accent).undash().restore();
      y += 6;
    }
  }
  y += 4;
  if (s.statement) {
    doc.font(f.italic).fontSize(8.5).fillColor(d.ink).text(s.statement, left + 20, y, { width: width - 40, align: "center" });
    y = doc.y + 4;
  }
  // Footer block anchored near the bottom.
  const footY = Math.max(y + 10, H - (d.border === "band" ? 220 : 200));
  doc.font(f.regular).fontSize(9.5).fillColor(d.ink);
  const issued = `Issued on ${s.issued_on}${s.place ? " at " + s.place : ""}`;
  doc.text(issued, left + 12, footY, { width: 250 });
  if (s.purpose) doc.text(`Purpose: ${s.purpose}`, left + 12, doc.y + 2, { width: 250 });
  if (s.validity) doc.font(f.italic).text(s.validity, left + 12, doc.y + 2, { width: 250 });
  if (s.remarks) doc.font(f.regular).text(`Remarks: ${s.remarks}`, left + 12, doc.y + 2, { width: 250 });
  // Seal
  const sealX = d.border === "seal" ? W / 2 : left + width / 2 - 10,
    sealY = footY + 100;
  doc.save();
  if (d.border === "seal") {
    doc.circle(sealX, sealY, 34).fill(d.accent);
    doc.circle(sealX, sealY, 28).lineWidth(1).stroke("#fff6dc");
    doc.font(f.bold).fontSize(7.5).fillColor("#fff").text("PARISH SEAL", sealX - 30, sealY - 4, { width: 60, align: "center" });
  } else {
    doc.lineWidth(0.8).dash(2, { space: 2 }).circle(sealX, sealY, 30).stroke(d.accent).undash();
    doc.font(f.regular).fontSize(7).fillColor(d.accent).text("PARISH SEAL", sealX - 30, sealY - 3, { width: 60, align: "center" });
  }
  doc.restore();
  // Signature
  const sigX = left + width - 200,
    sigY = footY + 70;
  doc.save().lineWidth(0.8).moveTo(sigX, sigY).lineTo(sigX + 188, sigY).stroke(d.ink).restore();
  doc.font(f.bold).fontSize(10.5).fillColor(d.ink).text(s.signatory.name || " ", sigX, sigY + 5, { width: 188, align: "center" });
  doc.font(f.regular).fontSize(9).fillColor(d.primary).text(s.signatory.title || "Parish Priest", sigX, doc.y + 1, { width: 188, align: "center" });
  // Reference and verification
  const refY = H - (d.border === "band" ? 78 : d.border === "stained" ? 62 : 54);
  doc.font("Helvetica").fontSize(7.5).fillColor(d.ink).text(`Certificate reference ${meta.reference}  ·  Verify at ${meta.verify}`, left, refY, { width, align: "center" });
  if (meta.revoked) {
    doc.save();
    doc.rotate(-30, { origin: [W / 2, H / 2] });
    doc.font("Helvetica-Bold").fontSize(80).fillColor("#b42318").opacity(0.25).text("REVOKED", 0, H / 2 - 40, { width: W, align: "center" });
    doc.restore();
  }
}
