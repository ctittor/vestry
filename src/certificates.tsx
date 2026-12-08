import React, { useEffect, useMemo, useState } from "react";
import {
  FileBadge,
  Search,
  Lock,
  Unlock,
  Download,
  Check,
  Eye,
  Sparkles,
  ShieldCheck,
  Info,
  Ban,
  Building2,
  Pencil,
  ChevronRight,
  Stamp,
  AlertTriangle,
} from "lucide-react";
import { api, post, patch, parishQuery, type Row } from "./api";
import { useApp, useData, Loading, ErrorBox, Empty, Modal, Field, Button, SectionHeading, date, fmt } from "./ui";
import { certificateModules, designOf, sampleValues, prettyDate, type Design } from "../shared/certificates";

const today = () => prettyDate(new Date().toISOString().slice(0, 10));

/** Inline emblem matching the PDF emblems. */
function Emblem({ d }: { d: Design }) {
  const s = { stroke: d.primary, strokeWidth: 2.4, fill: "none", strokeLinecap: "round" as const };
  return (
    <svg viewBox="-24 -24 48 48" className="cert-emblem" aria-hidden="true">
      {d.emblem === "cross" && (
        <>
          <line x1="0" y1="-16" x2="0" y2="18" {...s} strokeWidth={3} />
          <line x1="-11" y1="-5" x2="11" y2="-5" {...s} strokeWidth={3} />
        </>
      )}
      {d.emblem === "chi-rho" && (
        <>
          <line x1="-11" y1="-11" x2="11" y2="11" {...s} />
          <line x1="11" y1="-11" x2="-11" y2="11" {...s} />
          <line x1="0" y1="-18" x2="0" y2="18" {...s} />
          <circle cx="5" cy="-12" r="6" {...s} />
        </>
      )}
      {d.emblem === "mar-thoma" && (
        <>
          <line x1="0" y1="-18" x2="0" y2="10" {...s} />
          <line x1="-12" y1="-6" x2="12" y2="-6" {...s} />
          {[[0, -20], [-14, -6], [14, -6]].map(([x, y]) => (
            <g key={x + "," + y} fill={d.accent}>
              <circle cx={x - 2.5} cy={y} r="2.2" />
              <circle cx={x + 2.5} cy={y} r="2.2" />
            </g>
          ))}
          <path d="M-14 14 Q0 4 14 14 M-9 19 Q0 11 9 19" stroke={d.accent} strokeWidth="1.6" fill="none" />
        </>
      )}
      {d.emblem === "dove" && <path d="M-18 2 Q-4 -2 0 -14 Q2 -2 18 -6 Q6 4 2 14 Q-4 6 -18 2Z" {...s} strokeWidth={1.8} />}
      {d.emblem === "monogram" && (
        <>
          <circle r="18" stroke={d.accent} strokeWidth="1.2" fill="none" />
          <text y="5" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="700" fontSize="13" fill={d.primary}>
            IHS
          </text>
        </>
      )}
    </svg>
  );
}
type PreviewProps = {
  design: string;
  title: string;
  wording: string;
  statement?: string;
  header: Row;
  fields: { key: string; label: string; value: string; corrected?: boolean }[];
  purpose?: string;
  signatory?: { name: string; title: string };
  compact?: boolean;
};
/** HTML rendering of a certificate that mirrors the PDF design (used in the gallery and live preview). */
export function CertificatePreview(p: PreviewProps) {
  const d = designOf(p.design);
  const org = [p.header.archdiocese, p.header.forane].filter(Boolean).join(" · ");
  const contact = [p.header.phone, p.header.email, p.header.website].filter(Boolean).join("  ·  ");
  return (
    <div
      className={`cert-page cert-${d.key} border-${d.border} layout-${d.layout} font-${d.font}` + (p.compact ? " compact" : "")}
      style={{ ["--paper" as any]: d.paper, ["--ink" as any]: d.ink, ["--primary" as any]: d.primary, ["--accent" as any]: d.accent }}
      role="img"
      aria-label={`${p.title} preview in the ${d.name} design`}
    >
      <div className="cert-frame" aria-hidden="true" />
      <div className="cert-body">
        <Emblem d={d} />
        {org && <p className="cert-org">{org}</p>}
        <h3 className="cert-church">{p.header.church || "Parish name"}</h3>
        {p.header.address && <p className="cert-contact">{p.header.address}</p>}
        {contact && <p className="cert-contact">{contact}</p>}
        <div className="cert-rule">
          <i />
        </div>
        <h4 className="cert-title">{p.title}</h4>
        <p className="cert-wording">{p.wording}</p>
        <dl className="cert-fields">
          {p.fields.map((f) => (
            <div key={f.key} className={f.corrected ? "corrected" : ""}>
              <dt>{f.label}</dt>
              <dd>{f.value || "—"}</dd>
            </div>
          ))}
        </dl>
        {p.statement && <p className="cert-statement">{p.statement}</p>}
        <div className="cert-foot">
          <div>
            <p>Issued on {today()}</p>
            {p.purpose && <p>Purpose: {p.purpose}</p>}
            {p.purpose && /marriage/i.test(p.purpose) && <p className="cert-validity">Issued for marriage: valid for six months from the date of issue.</p>}
          </div>
          <div className={"cert-seal" + (d.border === "seal" ? " gold" : "")}>PARISH SEAL</div>
          <div className="cert-sign">
            <span />
            <strong>{p.signatory?.name || "Signature of the parish priest"}</strong>
            <small>{p.signatory?.title || "Parish Priest"}</small>
          </div>
        </div>
        <p className="cert-ref">Certificate reference VR-XXXXXXXX · verifiable online</p>
      </div>
    </div>
  );
}

// ---------------- Page ----------------
export function CertificateStudio() {
  const { session } = useApp();
  if (!session.tenant) return <TemplateGallery />;
  return <ParishCertificates />;
}
function ParishCertificates() {
  const { can } = useApp();
  const [tab, setTab] = useState("issue");
  return (
    <>
      <SectionHeading
        eyebrow="CERTIFICATES"
        title="Certificates, beautifully issued."
        description="Issue certificates from approved register entries in the template chosen by the archdiocese, with your parish letterhead."
      />
      <div className="module-tabs" role="tablist" aria-label="Certificate sections">
        {[
          ["issue", "Issue a certificate", Stamp],
          ["issued", "Issued certificates", FileBadge],
          ["templates", "Templates & letterhead", Building2],
        ].map(([k, label, Icon]: any) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "selected" : ""} onClick={() => setTab(k)}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>
      {tab === "issue" && <IssueWorkspace onIssued={() => setTab("issued")} />}
      {tab === "issued" && <IssuedList />}
      {tab === "templates" && <ParishTemplates canEdit={can("tenant.manage")} />}
    </>
  );
}
function IssueWorkspace({ onIssued }: { onIssued: () => void }) {
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [entry, setEntry] = useState<string | null>(null);
  const { data, loading, error } = useData(`/certificates/candidates?kind=${kind}&q=${encodeURIComponent(q)}`);
  if (entry) return <IssueForm entryId={entry} onBack={() => setEntry(null)} onIssued={onIssued} />;
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Choose an approved register entry</h2>
          <p>Certificates are issued only from approved records, exactly as they appear in the register.</p>
        </div>
      </div>
      <div className="cert-kind-chips" role="group" aria-label="Certificate type">
        {[["", "All"], ...certificateModules.map((m) => [m.kind, m.label])].map(([k, l]) => (
          <button key={k} className={"kind-filter" + (kind === k ? "" : " off-soft")} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {l}
          </button>
        ))}
      </div>
      <div className="list-toolbar">
        <div className="input-icon">
          <Search size={17} />
          <input aria-label="Search approved records" placeholder="Name, entry number or date" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : data?.items.length ? (
        <ul className="candidate-list">
          {data.items.map((e: Row) => (
            <li key={e.id}>
              <button onClick={() => setEntry(e.id)}>
                <span className={"cert-kind-icon kind-" + e.kind}>
                  <FileBadge size={18} />
                </span>
                <span>
                  <strong>{e.subject_name}</strong>
                  <small>
                    {e.label} · {e.entry_no} · {e.event_date || "date not recorded"}
                  </small>
                </span>
                {e.issued > 0 && <span className="issued-pill">{e.issued} issued</span>}
                <ChevronRight size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No approved records found" description="Only approved or corrected register entries can be certified." icon={FileBadge} />
      )}
    </section>
  );
}
function IssueForm({ entryId, onBack, onIssued }: { entryId: string; onBack: () => void; onIssued: () => void }) {
  const { session, notify } = useApp();
  const { data, error, loading } = useData("/certificates/prepare/" + entryId);
  const [values, setValues] = useState<Record<string, string>>({});
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [omit, setOmit] = useState<string[]>([]);
  const [purpose, setPurpose] = useState("");
  const [signatory, setSignatory] = useState("");
  const [sigTitle, setSigTitle] = useState("");
  const [remarks, setRemarks] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  useEffect(() => {
    if (!data) return;
    setValues(Object.fromEntries(data.fields.map((f: Row) => [f.key, f.register_value || ""])));
    setOmit(data.fields.filter((f: Row) => f.optional && !f.register_value).map((f: Row) => f.key));
    const pp = data.clergy.find((c: Row) => c.role === "parish_priest") || data.clergy[0];
    if (pp) {
      setSignatory(`${pp.title} ${pp.name}`.trim());
      setSigTitle(pp.role === "parish_priest" ? data.selection?.signatory_title || "Parish Priest" : pp.role === "priest_in_charge" ? "Priest in Charge" : "Vicar");
    } else setSigTitle(data.selection?.signatory_title || "Parish Priest");
  }, [data]);
  const corrections = useMemo(
    () => (data?.fields || []).filter((f: Row) => !f.manual && f.register_value && !omit.includes(f.key) && (values[f.key] ?? "") !== f.register_value),
    [data, values, omit],
  );
  if (loading && !data) return <Loading />;
  if (error)
    return (
      <>
        <ErrorBox error={error} />
        <Button className="secondary" onClick={onBack}>
          Back
        </Button>
      </>
    );
  if (!data) return null;
  const mod = data.module;
  const sel = data.selection;
  const purposes: string[] = session.value_lists?.certificate_purposes || [];
  const shown = data.fields.filter((f: Row) => !omit.includes(f.key));
  return (
    <div className="issue-layout">
      <section className="panel issue-form">
        <div className="panel-heading">
          <div>
            <button className="text-button" onClick={onBack}>
              ← All records
            </button>
            <h2>{mod.title}</h2>
            <p>
              {data.entry.subject_name} · {data.entry.entry_no}
            </p>
          </div>
        </div>
        <div className="issue-form-body">
          {!sel && (
            <div className="notice warn">
              <AlertTriangle size={18} />
              <p>The archdiocese has not selected a {mod.title.toLowerCase()} template yet. You can review the details, but issuing is available once the archdiocese office chooses a design.</p>
            </div>
          )}
          {data.issued_before.length > 0 && (
            <div className="notice">
              <Info size={18} />
              <p>
                Issued {data.issued_before.length} time{data.issued_before.length === 1 ? "" : "s"} before — latest{" "}
                {data.issued_before.slice(0, 2).map((c: Row) => `${c.reference} (${date(c.created_at)}${c.revoked_at ? ", revoked" : ""})`).join(", ")}
                {data.issued_before.length > 2 ? ". See Issued certificates for the full history." : "."}
              </p>
            </div>
          )}
          <ErrorBox error={err} />
          <h3 className="form-section-title">From the register</h3>
          <div className="cert-field-list">
            {data.fields.map((f: Row) => {
              const locked = !f.manual && !unlocked.includes(f.key);
              const changed = corrections.some((c: Row) => c.key === f.key);
              return (
                <div key={f.key} className={"cert-field-row" + (omit.includes(f.key) ? " omitted" : "") + (changed ? " changed" : "")}>
                  <div className="cert-field-label">
                    <label htmlFor={"cf-" + f.key}>
                      {f.label}
                      {f.required && " *"}
                    </label>
                    <span className="cert-field-tools">
                      {f.optional && (
                        <label className="inline-check small">
                          <input type="checkbox" checked={!omit.includes(f.key)} onChange={(e) => setOmit((o) => (e.target.checked ? o.filter((k) => k !== f.key) : [...o, f.key]))} />
                          Show
                        </label>
                      )}
                      {!f.manual && (
                        <button
                          type="button"
                          className="icon-button small"
                          aria-label={(locked ? "Correct " : "Lock ") + f.label}
                          title={locked ? "Correct this value (a reason will be required)" : "Restore the register value"}
                          onClick={() => {
                            if (locked) setUnlocked((u) => [...u, f.key]);
                            else {
                              setUnlocked((u) => u.filter((k) => k !== f.key));
                              setValues((v) => ({ ...v, [f.key]: f.register_value || "" }));
                            }
                          }}
                        >
                          {locked ? <Lock size={14} /> : <Unlock size={14} />}
                        </button>
                      )}
                    </span>
                  </div>
                  {f.long ? (
                    <textarea id={"cf-" + f.key} rows={2} readOnly={locked} value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
                  ) : (
                    <input
                      id={"cf-" + f.key}
                      readOnly={locked}
                      placeholder={f.manual ? "Enter if known — otherwise shown as “—”" : f.register_value ? "" : "Not given in the register"}
                      value={values[f.key] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                    />
                  )}
                  {changed && <small className="changed-note">Register says: {data.fields.find((x: Row) => x.key === f.key).register_value}</small>}
                </div>
              );
            })}
          </div>
          {corrections.length > 0 && (
            <Field label="Reason for correcting register values *" hint="Recorded in the audit log and on the issued certificate record.">
              <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Spelling of the mother’s maiden name confirmed from the original register page." />
            </Field>
          )}
          <h3 className="form-section-title">Issuing details</h3>
          <div className="form-grid">
            <Field label="Purpose *">
              <select value={purpose} onChange={(e) => setPurpose(e.target.value)}>
                <option value="">Choose a purpose</option>
                {purposes.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="Signed by *">
              <input list="cert-signatories" value={signatory} onChange={(e) => setSignatory(e.target.value)} placeholder="Rev. Fr. …" />
              <datalist id="cert-signatories">
                {data.clergy.map((c: Row) => (
                  <option key={c.id} value={`${c.title} ${c.name}`.trim()} />
                ))}
              </datalist>
            </Field>
            <Field label="Signatory title">
              <input value={sigTitle} onChange={(e) => setSigTitle(e.target.value)} />
            </Field>
            <Field label="Remarks (optional)">
              <input value={remarks} maxLength={500} onChange={(e) => setRemarks(e.target.value)} />
            </Field>
          </div>
          <Button
            className="primary full"
            busy={busy}
            disabled={!sel}
            onClick={async () => {
              setBusy(true);
              setErr("");
              try {
                const r = await post("/certificates/issue", {
                  entry_id: entryId,
                  values,
                  omit,
                  purpose,
                  signatory_name: signatory,
                  signatory_title: sigTitle,
                  remarks,
                  correction_reason: reason,
                });
                window.open(`/api/v1/certificates/${r.id}/pdf?x=1${parishQuery()}`, "_blank", "noopener");
                notify(`Certificate ${r.reference} issued. The PDF opens in a new tab.`);
                onIssued();
              } catch (e: any) {
                setErr(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Stamp size={17} /> Issue certificate & open PDF
          </Button>
          <p className="muted small-print">
            <ShieldCheck size={13} /> Each certificate gets a unique reference that anyone can verify online. Sign and stamp with the parish seal after printing.
          </p>
        </div>
      </section>
      <aside className="issue-preview">
        <div className="preview-label">
          <Eye size={15} /> Live preview · {sel ? designOf(sel.template_key.split(":")[1]).name : "no template selected"}
        </div>
        <div className="preview-scaler">
          <CertificatePreview
            design={sel ? sel.template_key.split(":")[1] : "classic"}
            title={sel?.title || mod.title}
            wording={sel?.wording || mod.wording}
            statement={mod.statement}
            header={{
              ...data.letterhead,
              address: data.letterhead.address || [data.letterhead.place, data.letterhead.state].filter(Boolean).join(", "),
            }}
            fields={shown.map((f: Row) => ({ key: f.key, label: f.label, value: values[f.key] ?? "", corrected: corrections.some((c: Row) => c.key === f.key) }))}
            purpose={purpose}
            signatory={{ name: signatory, title: sigTitle }}
          />
        </div>
      </aside>
    </div>
  );
}
function IssuedList() {
  const { data, error, loading, reload } = useData("/certificates");
  const [revoke, setRevoke] = useState<Row | null>(null);
  const [reason, setReason] = useState("");
  const { notify } = useApp();
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Issued certificates</h2>
          <p>Every certificate is kept with an immutable snapshot of what was printed.</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : data?.items.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>REFERENCE</th>
                <th>NAME</th>
                <th>CERTIFICATE</th>
                <th>PURPOSE</th>
                <th>ISSUED</th>
                <th>STATUS</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((c: Row) => (
                <tr key={c.id}>
                  <td>
                    <code className="ref-code">{c.reference}</code>
                  </td>
                  <td>
                    <strong>{c.person_name}</strong>
                    <small className="block">{c.entry_no}</small>
                  </td>
                  <td>
                    {certificateModules.find((m) => m.kind === c.kind)?.title || "Legacy template"}
                    {c.template_key && <small className="block">{designOf(c.template_key.split(":")[1]).name}</small>}
                  </td>
                  <td>{c.purpose || "—"}</td>
                  <td>
                    {date(c.created_at)}
                    <small className="block">{c.issued_by_name}</small>
                  </td>
                  <td>
                    {c.revoked_at ? <span className="badge rejected">Revoked</span> : <span className="badge approved">Valid</span>}
                    {c.corrected && <small className="block">Values corrected</small>}
                  </td>
                  <td className="row-actions">
                    <a className="button secondary small" href={`/api/v1/certificates/${c.id}/pdf?x=1${parishQuery()}`} target="_blank" rel="noreferrer" aria-label={"Download " + c.reference}>
                      <Download size={14} /> PDF
                    </a>
                    {!c.revoked_at && (
                      <button className="icon-button" aria-label={"Revoke " + c.reference} onClick={() => setRevoke(c)}>
                        <Ban size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No certificates issued yet" description="Issue a certificate from an approved register entry." icon={FileBadge} />
      )}
      {revoke && (
        <Modal title={"Revoke " + revoke.reference} subtitle="Online verification will show this certificate as revoked." onClose={() => setRevoke(null)}>
          <div className="modal-body">
            <Field label="Reason *">
              <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          <div className="modal-actions">
            <Button className="secondary" onClick={() => setRevoke(null)}>
              Cancel
            </Button>
            <Button
              className="primary"
              onClick={async () => {
                try {
                  await post(`/certificates/${revoke.id}/revoke`, { reason });
                  notify("Certificate revoked.");
                  setRevoke(null);
                  setReason("");
                  reload();
                } catch (e: any) {
                  notify(e.message);
                }
              }}
            >
              Revoke certificate
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
function ParishTemplates({ canEdit }: { canEdit: boolean }) {
  const { data: cat } = useData("/certificates/catalog");
  const { data: lh, reload } = useData("/certificates/letterhead");
  const [v, setV] = useState<Row | null>(null);
  const { notify } = useApp();
  useEffect(() => {
    if (lh) setV(lh);
  }, [lh]);
  if (!cat || !lh || !v) return <Loading />;
  return (
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">CHOSEN BY THE ARCHDIOCESE</p>
            <h2>Certificate templates</h2>
            <p>The same design is used by every church of the archdiocese, with each parish’s own letterhead.</p>
          </div>
        </div>
        <div className="template-chosen-grid">
          {certificateModules.map((m) => {
            const sel = cat.selections.find((s: Row) => s.kind === m.kind);
            const d = sel ? designOf(sel.template_key.split(":")[1]) : null;
            return (
              <div key={m.kind} className={"template-chosen" + (d ? "" : " missing")}>
                <div className="mini-preview">
                  {d ? (
                    <CertificatePreview compact design={d.key} title={sel.title || m.title} wording={sel.wording || m.wording} header={v} fields={m.fields.slice(0, 5).map((f) => ({ key: f.key, label: f.label, value: sampleValues[f.key] || "" }))} />
                  ) : (
                    <span>
                      <FileBadge size={28} />
                    </span>
                  )}
                </div>
                <strong>{m.title}</strong>
                <small>{d ? d.name : "Not selected yet by the archdiocese"}</small>
              </div>
            );
          })}
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">LETTERHEAD</p>
            <h2>Parish details on certificates</h2>
            <p>Shown at the head of every certificate this parish issues.</p>
          </div>
        </div>
        <form
          className="panel-form"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await patch("/certificates/letterhead", { address: v.address || "", phone: v.phone || "", email: v.email || "", website: v.website || "" });
              notify("Letterhead saved.");
              reload();
            } catch (err: any) {
              notify(err.message);
            }
          }}
        >
          <Field label="Church name">
            <input value={v.church} disabled />
          </Field>
          <Field label="Address">
            <textarea rows={2} disabled={!canEdit} value={v.address || ""} onChange={(e) => setV({ ...v, address: e.target.value })} />
          </Field>
          <div className="form-grid">
            <Field label="Phone">
              <input disabled={!canEdit} value={v.phone || ""} onChange={(e) => setV({ ...v, phone: e.target.value })} />
            </Field>
            <Field label="Email">
              <input type="email" disabled={!canEdit} value={v.email || ""} onChange={(e) => setV({ ...v, email: e.target.value })} />
            </Field>
          </div>
          <Field label="Website">
            <input disabled={!canEdit} value={v.website || ""} onChange={(e) => setV({ ...v, website: e.target.value })} />
          </Field>
          {canEdit ? (
            <Button className="primary">
              <Check size={16} /> Save letterhead
            </Button>
          ) : (
            <p className="muted">Only the parish administrator can change the letterhead.</p>
          )}
        </form>
      </section>
    </div>
  );
}

// ---------------- Archdiocese template gallery ----------------
export function TemplateGallery() {
  const { session } = useApp();
  const { data: archdioceses } = useData(session.user.role === "platform_admin" ? "/access/archdioceses" : null);
  const [aid, setAid] = useState("");
  const archdioceseId = session.user.role === "platform_admin" ? aid || session.archdiocese?.id || archdioceses?.items?.[0]?.id || "" : "";
  const { data: cat, error, loading, reload } = useData(
    session.user.role === "platform_admin" && !archdioceseId ? null : "/certificates/catalog" + (archdioceseId ? "?archdiocese_id=" + archdioceseId : ""),
  );
  const [kind, setKind] = useState("baptism");
  const [open, setOpen] = useState<string | null>(null);
  const mod = certificateModules.find((m) => m.kind === kind)!;
  const sel = cat?.selections?.find((s: Row) => s.kind === kind);
  const header = { church: "St. Mary’s Parish", address: "Church Road, Ernakulam, Kerala 682011", phone: "+91 484 000 0000", email: "office@parish.example", archdiocese: "Archdiocese", forane: "Forane" };
  return (
    <>
      <SectionHeading
        eyebrow="CERTIFICATE TEMPLATES · ARCHDIOCESE"
        title="One design. Every church."
        description="Choose one of ten designs for each certificate. Every parish issues it with its own name, address, phone and email."
        action={
          session.user.role === "platform_admin" && archdioceses?.items?.length > 1 ? (
            <select aria-label="Archdiocese" value={archdioceseId} onChange={(e) => setAid(e.target.value)}>
              {archdioceses!.items.map((a: Row) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />
      <ErrorBox error={error} />
      <div className="module-tabs" role="tablist" aria-label="Certificate modules">
        {certificateModules.map((m) => {
          const chosen = cat?.selections?.some((s: Row) => s.kind === m.kind);
          return (
            <button key={m.kind} role="tab" aria-selected={kind === m.kind} className={kind === m.kind ? "selected" : ""} onClick={() => setKind(m.kind)}>
              {chosen ? <Check size={15} /> : <Sparkles size={15} />} {m.label}
            </button>
          );
        })}
      </div>
      {loading && !cat ? (
        <Loading />
      ) : cat ? (
        <>
          <div className="gallery-summary">
            <p>
              <strong>{mod.title}</strong> —{" "}
              {sel ? (
                <>
                  every church currently uses <strong>{designOf(sel.template_key.split(":")[1]).name}</strong>
                  {sel.updated_by_name ? ` (set by ${sel.updated_by_name}, ${date(sel.updated_at)})` : ""}.
                </>
              ) : (
                "no design selected yet; parishes cannot issue this certificate until you choose one."
              )}
            </p>
          </div>
          <div className="template-gallery">
            {cat.designs.map((d: Design) => {
              const key = `${kind}:${d.key}`;
              const active = sel?.template_key === key;
              return (
                <button key={d.key} className={"template-card" + (active ? " active" : "")} onClick={() => setOpen(key)} aria-label={`${d.name} ${mod.title}${active ? " (selected)" : ""}`}>
                  <div className="template-thumb">
                    <CertificatePreview compact design={d.key} title={mod.title} wording={mod.wording} statement={mod.statement} header={header} fields={mod.fields.map((f) => ({ key: f.key, label: f.label, value: sampleValues[f.key] || "" }))} />
                  </div>
                  <div className="template-meta">
                    <strong>{d.name}</strong>
                    <small>{d.description}</small>
                  </div>
                  {active && (
                    <span className="selected-ribbon">
                      <Check size={13} /> In use
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <section className="panel field-catalogue">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">FIELDS ON THIS CERTIFICATE</p>
                <h2>{mod.title}</h2>
                <p>Values come from the approved register entry; parishes complete the fields marked “entered at issue”.</p>
              </div>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>FIELD</th>
                    <th>SOURCE</th>
                    <th>ON THE CERTIFICATE</th>
                  </tr>
                </thead>
                <tbody>
                  {mod.fields.map((f) => (
                    <tr key={f.key}>
                      <td>{f.label}</td>
                      <td>{f.source.every((s) => s === "manual") ? "Entered at issue" : f.source.includes("manual") ? "Register, else entered at issue" : f.source[0] === "notations" ? "Later sacraments & annotations" : "Register"}</td>
                      <td>{f.required ? "Always" : sel?.hidden_fields?.includes(f.key) ? "Hidden by archdiocese" : f.optional ? "Optional (parish chooses)" : "Always (— if not given)"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
      {open && cat && (
        <TemplateDetail
          templateKey={open}
          selection={sel}
          archdioceseId={archdioceseId}
          header={header}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            reload();
          }}
        />
      )}
    </>
  );
}
function TemplateDetail({ templateKey, selection, archdioceseId, header, onClose, onSaved }: { templateKey: string; selection?: Row; archdioceseId: string; header: Row; onClose: () => void; onSaved: () => void }) {
  const [kind, designKey] = templateKey.split(":");
  const mod = certificateModules.find((m) => m.kind === kind)!;
  const d = designOf(designKey);
  const same = selection?.template_key === templateKey;
  const [title, setTitle] = useState(selection?.title || "");
  const [wording, setWording] = useState(selection?.wording || "");
  const [sig, setSig] = useState(selection?.signatory_title || "Parish Priest");
  const [hidden, setHidden] = useState<string[]>(selection?.hidden_fields || []);
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const { notify, session } = useApp();
  return (
    <Modal title={`${d.name} — ${mod.title}`} subtitle={d.description} onClose={onClose} wide>
      <div className="modal-body template-detail">
        <div className="preview-scaler large">
          <CertificatePreview
            design={d.key}
            title={title || mod.title}
            wording={wording || mod.wording}
            statement={mod.statement}
            header={header}
            fields={mod.fields.filter((f) => !hidden.includes(f.key)).map((f) => ({ key: f.key, label: f.label, value: sampleValues[f.key] || "" }))}
            purpose="For marriage"
            signatory={{ name: "Rev. Fr. Daniel Thomas", title: sig }}
          />
        </div>
        <div>
          <ErrorBox error={err} />
          {session.user.role === "forane_admin" ? (
            <p className="muted">Only the archdiocese or super administrator can choose certificate templates.</p>
          ) : (
            <>
              <Field label="Certificate title" hint={`Leave blank for “${mod.title}”.`}>
                <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={mod.title} />
              </Field>
              <Field label="Certificate wording" hint="Use the wording approved by the archdiocese. Leave blank for the default.">
                <textarea rows={4} value={wording} maxLength={1200} onChange={(e) => setWording(e.target.value)} placeholder={mod.wording} />
              </Field>
              <Field label="Default signatory title">
                <input value={sig} onChange={(e) => setSig(e.target.value)} />
              </Field>
              <fieldset className="hide-fields">
                <legend>Optional fields shown to parishes</legend>
                {mod.fields
                  .filter((f) => !f.required)
                  .map((f) => (
                    <label key={f.key} className="inline-check">
                      <input type="checkbox" checked={!hidden.includes(f.key)} onChange={(e) => setHidden((h) => (e.target.checked ? h.filter((k) => k !== f.key) : [...h, f.key]))} />
                      {f.label}
                    </label>
                  ))}
              </fieldset>
            </>
          )}
        </div>
      </div>
      {session.user.role !== "forane_admin" && (
        <div className="modal-actions">
          <Button className="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            className="primary"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              setErr("");
              try {
                await api("/certificates/selection/" + kind, {
                  method: "PUT",
                  body: JSON.stringify({ archdiocese_id: archdioceseId || undefined, template_key: templateKey, title, wording, signatory_title: sig, hidden_fields: hidden }),
                });
                notify(`${d.name} is now the ${mod.title.toLowerCase()} for every church.`);
                onSaved();
              } catch (e: any) {
                setErr(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {same ? <Pencil size={16} /> : <Check size={16} />} {same ? "Save changes" : "Use for all churches"}
          </Button>
        </div>
      )}
    </Modal>
  );
}
void fmt;
