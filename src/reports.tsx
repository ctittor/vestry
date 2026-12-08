import React, { useEffect, useMemo, useState } from "react";
import { ReceiptText,
  BookOpen,
  ChartNoAxesCombined,
  Church,
  Download,
  FileBadge,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Archive,
  CalendarDays,
  ShieldCheck,
  Users,
  Search,
  LockKeyhole,
  Info,
} from "lucide-react";
import { api, parishQuery, type Row } from "./api";
import { Empty, ErrorBox, Loading, SectionHeading, useApp } from "./ui";

/* Report centre: every report can be viewed here and downloaded as Excel or PDF. */
const groupIcons: Record<string, React.ComponentType<{ size?: number }>> = {
  Registers: BookOpen,
  Members: Users,
  Certificates: FileBadge,
  Archive: Archive,
  "Clergy & calendar": CalendarDays,
  "Trustees & staff": Users,
  "Bookings & receipts": ReceiptText,
  Catechism: GraduationCap,
  Oversight: ShieldCheck,
  Archdiocese: Church,
};
const groupOrder = ["Registers", "Members", "Certificates", "Archive", "Clergy & calendar", "Trustees & staff", "Bookings & receipts", "Catechism", "Oversight", "Archdiocese"];

function query(params: Record<string, string>, purpose: string) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  if (purpose) q.set("purpose", purpose);
  return q.toString();
}
function cell(v: unknown, type?: string) {
  if (v === null || v === undefined || v === "") return "—";
  if (type === "date") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }
  if (type === "number") return Number(v).toLocaleString("en-IN");
  if (type === "percent") return `${v}%`;
  return String(v);
}

export function ReportCenter({ groups, heading = true }: { groups?: string[]; heading?: boolean }) {
  const { session } = useApp();
  const [catalog, setCatalog] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [filter, setFilter] = useState("");
  useEffect(() => {
    api("/reports/catalog?x=1" + parishQuery())
      .then((d) => {
        const items = d.items.filter((i: Row) => !groups || groups.includes(i.group));
        setCatalog(items);
        setSelected((s) => (items.some((i: Row) => i.key === s) ? s : items[0]?.key || ""));
      })
      .catch((e) => setError(e.message));
  }, [session?.tenant?.id, groups?.join()]);
  const visible = useMemo(
    () => (catalog || []).filter((r) => !filter || (r.title + " " + r.description + " " + r.group).toLowerCase().includes(filter.toLowerCase())),
    [catalog, filter],
  );
  const grouped = groupOrder.map((g) => [g, visible.filter((r) => r.group === g)] as const).filter(([, items]) => items.length);
  return (
    <>
      {heading && (
        <SectionHeading
          eyebrow="REPORTS & INSIGHTS"
          title="Every report, ready to share."
          description="Choose a report, refine it, and download it as an Excel workbook or a print-ready PDF on your parish letterhead."
        />
      )}
      <ErrorBox error={error} />
      {!catalog ? (
        <Loading />
      ) : !catalog.length ? (
        <Empty title="No reports available" description="Your role does not include any reports, or the archdiocese has switched them off for this parish." />
      ) : (
        <div className="report-center">
          <aside className="panel report-catalog" aria-label="Reports">
            <label className="report-search">
              <Search size={16} />
              <input aria-label="Find a report" placeholder="Find a report" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </label>
            <select className="report-select" aria-label="Choose a report" value={selected} onChange={(e) => setSelected(e.target.value)}>
              {grouped.map(([g, items]) => (
                <optgroup key={g} label={g}>
                  {items.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <div className="report-groups">
              {grouped.map(([g, items]) => {
                const Icon = groupIcons[g] || ChartNoAxesCombined;
                return (
                  <div key={g} className="report-group">
                    <p>
                      <Icon size={14} /> {g}
                    </p>
                    {items.map((r) => (
                      <button key={r.key} className={"report-item" + (r.key === selected ? " active" : "")} aria-pressed={r.key === selected} onClick={() => setSelected(r.key)}>
                        <strong>{r.title}</strong>
                        <small>{r.description}</small>
                        {r.personal && (
                          <em>
                            <LockKeyhole size={11} /> Personal data
                          </em>
                        )}
                      </button>
                    ))}
                  </div>
                );
              })}
              {!grouped.length && <p className="muted small-pad">No report matches “{filter}”.</p>}
            </div>
          </aside>
          {selected && <ReportView key={selected} reportKey={selected} entry={catalog.find((r) => r.key === selected)} />}
        </div>
      )}
    </>
  );
}

function ReportView({ reportKey, entry }: { reportKey: string; entry?: Row }) {
  const [params, setParams] = useState<Record<string, string>>({});
  const [purposeDraft, setPurposeDraft] = useState("");
  const [purpose, setPurpose] = useState("");
  const [data, setData] = useState<Row | null>(null);
  const [personal, setPersonal] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const q = query(params, purpose);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    api(`/reports/run/${reportKey}?${q}${parishQuery()}`)
      .then((d) => {
        if (!live) return;
        setData(d);
        setPersonal(d.personal);
      })
      .catch((e) => {
        if (!live) return;
        if (e.status === 400 && /purpose/i.test(e.message)) {
          setPersonal(true);
          setData(null);
        } else setError(e.message);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [reportKey, q, attempt]);
  const needsChoice = data?.params?.find((p: Row) => p.required && !params[p.key]);
  const canDownload = Boolean(data) && !needsChoice && (!personal || purpose.length >= 5);
  const href = (format: string) => `/api/v1/reports/export/${reportKey}?format=${format}&${q}${parishQuery()}`;
  return (
    <section className="panel report-view" aria-live="polite">
      <div className="report-head">
        <div>
          <p className="eyebrow-small">{data?.filters?.length ? data.filters.join(" · ") : "Report"}</p>
          <h2>{data?.title || entry?.title || "Loading report…"}</h2>
          {(data?.description || entry?.description) && <p className="muted">{data?.description || entry?.description}</p>}
        </div>
        <div className="report-actions">
          <a className={"button secondary" + (canDownload ? "" : " disabled")} aria-disabled={!canDownload} href={canDownload ? href("xlsx") : undefined} download>
            <FileSpreadsheet size={16} /> Excel
          </a>
          <a className={"button primary" + (canDownload ? "" : " disabled")} aria-disabled={!canDownload} href={canDownload ? href("pdf") : undefined} download>
            <FileText size={16} /> PDF
          </a>
        </div>
      </div>
      {(data?.params?.length > 0 || personal) && (
        <div className="report-filters">
          {data?.params?.map((p: Row) => (
            <label key={p.key} className="field compact">
              <span>
                {p.label}
                {p.required ? " *" : ""}
              </span>
              <select value={params[p.key] || ""} onChange={(e) => setParams({ ...params, [p.key]: e.target.value })}>
                <option value="">{p.required ? `Choose ${p.label.toLowerCase()}` : p.empty || (p.kind === "year" ? "All years" : "Current")}</option>
                {p.options?.map((o: Row) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {personal && (
            <form
              className="report-purpose"
              onSubmit={(e) => {
                e.preventDefault();
                setPurpose(purposeDraft.trim());
              }}
            >
              <label className="field compact">
                <span>Purpose (recorded in the audit trail) *</span>
                <input value={purposeDraft} minLength={5} maxLength={300} placeholder="e.g. Annual parish census" onChange={(e) => setPurposeDraft(e.target.value)} />
              </label>
              <button className="button secondary" disabled={purposeDraft.trim().length < 5}>
                Show report
              </button>
            </form>
          )}
        </div>
      )}
      {personal && (
        <p className="notice warn report-notice">
          <LockKeyhole size={15} /> This report contains personal data. Download only what you need, keep files secure and share them only for the stated purpose.
        </p>
      )}
      <ErrorBox error={error} />
      {error && !loading && (
        <div className="report-retry">
          <button type="button" className="button secondary small" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {loading ? (
        <Loading />
      ) : personal && !purpose ? (
        <Empty title="Enter a purpose to continue" description="Personal-data reports open after you record why you need them." />
      ) : data ? (
        <>
          {data.summary?.length > 0 && (
            <div className="report-summary">
              {data.summary.map((s: Row) => (
                <div key={s.label}>
                  <small>{s.label}</small>
                  <strong>{typeof s.value === "number" ? s.value.toLocaleString("en-IN") : s.value}</strong>
                </div>
              ))}
            </div>
          )}
          {data.rows.length ? (
            <>
              <div className="table-scroll report-table" tabIndex={0} role="region" aria-label={`${data.title} table`}>
                <table>
                  <thead>
                    <tr>
                      {data.columns.map((c: Row) => (
                        <th key={c.key} className={["number", "percent"].includes(c.type) ? "num" : ""}>
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r: Row, i: number) => (
                      <tr key={i}>
                        {data.columns.map((c: Row) => (
                          <td key={c.key} className={["number", "percent"].includes(c.type) ? "num" : ""}>
                            {cell(r[c.key], c.type)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="report-foot muted">
                <Info size={14} />
                {data.truncated
                  ? `Showing the first ${data.rows.length.toLocaleString("en-IN")} of ${data.total_rows.toLocaleString("en-IN")} rows. Downloads include every row.`
                  : `${data.total_rows.toLocaleString("en-IN")} row${data.total_rows === 1 ? "" : "s"}. Excel keeps every column filterable; the PDF is ready to print on A4.`}
              </p>
            </>
          ) : (
            <Empty title={needsChoice ? "One more choice" : "Nothing to report yet"} description={data.note || "No records match this report."} />
          )}
        </>
      ) : null}
      {canDownload && (
        <div className="report-mobile-actions">
          <a className="button secondary" href={href("xlsx")} download>
            <Download size={16} /> Excel
          </a>
          <a className="button primary" href={href("pdf")} download>
            <Download size={16} /> PDF
          </a>
        </div>
      )}
    </section>
  );
}
