import React, { useMemo, useState } from "react";
import {
  ArrowRightLeft,
  BadgePlus,
  Building2,
  CalendarCheck2,
  ChevronRight,
  Church,
  Cross,
  FileSignature,
  History,
  Pencil,
  Search,
  ShieldAlert,
  Trash2,
  UserRoundCheck,
  UserRoundX,
  Users,
} from "lucide-react";
import { api, getChangeReason, type Row } from "./api";
import { Badge, Button, CountUp, Empty, ErrorBox, Field, Loading, Modal, Pagination, SectionHeading, date, initials, useApp, useData } from "./ui";
import {
  assignmentRoleLabels,
  clergyKindLabels,
  clergyKinds,
  defaultTitles,
  endReasons,
  registryStatusLabels,
  registryStatuses,
  rolesFor,
  type ClergyKind,
} from "../shared/clergy-registry";

/*
 * Archdiocese register of priests and religious: records, assignments to parishes, transfers and vacancies.
 * Kept by the archdiocese office (administrator and office staff); forane offices can view it.
 */
type Tab = "register" | "transfers" | "vacancies";
/** Central writes carry a change reason: the oversight banner's, or the form's own reason. */
const send = (path: string, body: unknown, method = "POST", reason = "") =>
  api(path, {
    method,
    body: JSON.stringify(body),
    headers: { "X-Change-Reason": (getChangeReason() || reason || "Archdiocese register update").slice(0, 500) },
  });
const fullName = (p: Row) => [p.title, p.name].filter(Boolean).join(" ");
const where = (a: Row) => a.parish || a.place || "—";
const today = () => new Date().toISOString().slice(0, 10);

export function ClergyRegistry() {
  const { session } = useApp();
  const [tab, setTab] = useState<Tab>("register");
  const [filters, setFilters] = useState({ q: "", kind: "", status: "", tenant_id: "", archdiocese_id: "" });
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ ...filters, page: String(page) }).toString();
  const { data, error, loading, reload } = useData("/clergy-registry?" + qs, [qs]);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [appoint, setAppoint] = useState<{ tenant_id?: string } | null>(null);
  const set = (k: string, v: string) => {
    setFilters({ ...filters, [k]: v });
    setPage(1);
  };
  const s = data?.summary || {};
  return (
    <>
      <SectionHeading
        eyebrow="ARCHDIOCESE · PRIESTS & RELIGIOUS"
        title="Every vocation, every appointment."
        description="The archdiocese register of priests, deacons and religious sisters and brothers, with assignments to parishes and transfers."
        action={
          data?.can_manage && (
            <Button className="primary" onClick={() => setEditing({ kind: "priest", title: defaultTitles.priest, status: "active", incardination: "diocesan", archdiocese_id: data.archdiocese_id })}>
              <BadgePlus size={17} /> Add priest or religious
            </Button>
          )
        }
      />
      <ErrorBox error={error} />
      <section className="stats-grid registry-stats" aria-label="Register summary">
        {(
          [
            ["Priests", s.priests, Cross, "green", () => set("kind", "priest")],
            ["Deacons", s.deacons, UserRoundCheck, "blue", () => set("kind", "deacon")],
            ["Religious sisters & brothers", s.religious, Users, "purple", () => set("kind", "religious_sister")],
            ["Not assigned", s.unassigned, UserRoundX, "orange", () => set("status", "unassigned")],
            ["Parishes without a parish priest", data?.vacancies?.length, Church, "red", () => setTab("vacancies")],
          ] as const
        ).map(([label, value, Icon, color, go]) => (
          <button
            key={label}
            className="stat-card"
            onClick={() => {
              setTab(label.startsWith("Parishes") ? "vacancies" : "register");
              go();
            }}
          >
            <div>
              <span>{label}</span>
              <span className={"stat-icon " + color}>
                <Icon size={20} />
              </span>
            </div>
            <strong>
              <CountUp value={value} />
            </strong>
          </button>
        ))}
      </section>
      <div className="segmented registry-tabs" role="tablist" aria-label="Register views">
        {(
          [
            ["register", "Register"],
            ["transfers", "Transfers & appointments"],
            ["vacancies", "Vacancies"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "selected" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "register" && (
        <section className="panel">
          <div className="registry-filters">
            <label className="report-search">
              <Search size={16} />
              <input aria-label="Search the register" placeholder="Name, register no. or congregation" value={filters.q} onChange={(e) => set("q", e.target.value)} />
            </label>
            <select aria-label="Kind" value={filters.kind} onChange={(e) => set("kind", e.target.value)}>
              <option value="">Everyone</option>
              {clergyKinds.map((k) => (
                <option key={k} value={k}>
                  {clergyKindLabels[k]}
                </option>
              ))}
            </select>
            <select aria-label="Status" value={filters.status} onChange={(e) => set("status", e.target.value)}>
              <option value="">Any status</option>
              <option value="unassigned">In ministry, not assigned</option>
              {registryStatuses.map((k) => (
                <option key={k} value={k}>
                  {registryStatusLabels[k]}
                </option>
              ))}
            </select>
            {data?.archdioceses?.length > 1 && (
              <select aria-label="Archdiocese" value={filters.archdiocese_id || data!.archdiocese_id} onChange={(e) => setFilters({ ...filters, archdiocese_id: e.target.value, tenant_id: "" })}>
                {data!.archdioceses.map((a: Row) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
            <select aria-label="Parish" value={filters.tenant_id} onChange={(e) => set("tenant_id", e.target.value)}>
              <option value="">Any parish</option>
              {data?.parishes?.map((p: Row) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {loading && !data ? (
            <Loading />
          ) : data?.items?.length ? (
            <>
              <ul className="registry-list">
                {data.items.map((p: Row) => (
                  <li key={p.id}>
                    <button className="registry-row" onClick={() => setOpen(p.id)}>
                      <span className={"registry-avatar kind-" + p.kind}>{initials(p.name)}</span>
                      <span className="registry-main">
                        <strong>{fullName(p)}</strong>
                        <small>
                          {p.registry_no} · {clergyKindLabels[p.kind as ClergyKind]}
                          {p.congregation ? ` · ${p.congregation}` : ""}
                        </small>
                      </span>
                      <span className="registry-post">
                        {p.current_assignments?.length ? (
                          p.current_assignments.map((a: Row) => (
                            <span key={a.id}>
                              <strong>{assignmentRoleLabels[a.role as keyof typeof assignmentRoleLabels]}</strong> · {where(a)}
                            </span>
                          ))
                        ) : (
                          <span className="muted">No current assignment</span>
                        )}
                      </span>
                      <Badge status={"reg-" + p.status} label={registryStatusLabels[p.status as keyof typeof registryStatusLabels]} />
                      <ChevronRight size={18} className="registry-chevron" />
                    </button>
                  </li>
                ))}
              </ul>
              <Pagination data={data} page={page} setPage={setPage} />
            </>
          ) : (
            <Empty
              title={filters.q || filters.kind || filters.status || filters.tenant_id ? "No one matches these filters" : "The register is empty"}
              description={data?.can_manage ? "Add the priests and religious of the archdiocese to start assigning them to parishes." : "The archdiocese office has not added anyone yet."}
            />
          )}
        </section>
      )}
      {tab === "transfers" && <Transfers />}
      {tab === "vacancies" && data && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Parishes without a parish priest</h2>
              <p>Based on archdiocese appointments. Appoint a parish priest or priest in charge to fill a vacancy.</p>
            </div>
          </div>
          {data.vacancies.length ? (
            <ul className="vacancy-list">
              {data.vacancies.map((p: Row) => (
                <li key={p.id}>
                  <span className="vacancy-icon">
                    <Church size={18} />
                  </span>
                  <span>
                    <strong>{p.name}</strong>
                    <small>
                      {p.code}
                      {p.forane ? ` · ${p.forane} forane` : ""}
                    </small>
                  </span>
                  {data.can_assign && (
                    <Button className="secondary" onClick={() => setAppoint({ tenant_id: p.id })}>
                      <FileSignature size={16} /> Appoint
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Every parish has a parish priest" description="Vacancies appear here when a parish priest is transferred, retires or the post is ended." />
          )}
        </section>
      )}
      {open && (
        <PersonDetail
          id={open}
          parishes={data?.parishes || []}
          canManage={data?.can_manage}
          canAssign={data?.can_assign}
          canDelete={data?.can_delete}
          onEdit={(p) => {
            setOpen(null);
            setEditing(p);
          }}
          onClose={() => setOpen(null)}
          onChanged={reload}
        />
      )}
      {editing && (
        <PersonForm
          person={editing}
          onClose={() => setEditing(null)}
          onSaved={(row) => {
            setEditing(null);
            reload();
            setOpen(row.id);
          }}
        />
      )}
      {appoint && data && (
        <AppointForVacancy
          parishId={appoint.tenant_id!}
          parishes={data.parishes}
          archdioceseId={data.archdiocese_id}
          onClose={() => setAppoint(null)}
          onDone={() => {
            setAppoint(null);
            reload();
          }}
        />
      )}
      {session.user.role === "archdiocese_staff" && (
        <p className="registry-note muted">
          <ShieldAlert size={14} /> You are working as archdiocese office staff. Deleting records is reserved for the archdiocese administrator unless the super administrator allows it.
        </p>
      )}
    </>
  );
}

function PersonDetail({
  id,
  parishes,
  canManage,
  canAssign,
  canDelete,
  onEdit,
  onClose,
  onChanged,
}: {
  id: string;
  parishes: Row[];
  canManage?: boolean;
  canAssign?: boolean;
  canDelete?: boolean;
  onEdit: (p: Row) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { notify } = useApp();
  const { data, error, reload } = useData("/clergy-registry/" + id, [id]);
  const [action, setAction] = useState<null | { kind: "assign" } | { kind: "transfer"; from: Row } | { kind: "end"; a: Row }>(null);
  const [err, setErr] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const p = data?.person;
  const current = (data?.assignments || []).filter((a: Row) => a.status === "current");
  const past = (data?.assignments || []).filter((a: Row) => a.status !== "current");
  const done = (message: string) => {
    setAction(null);
    reload();
    onChanged();
    notify(message);
  };
  // Appointment, transfer and end forms replace the detail window while open (no stacked dialogs).
  if (p && action?.kind === "assign")
    return <PlacementForm title={`New appointment for ${fullName(p)}`} person={p} parishes={parishes} onClose={() => setAction(null)} onDone={() => done("Appointment recorded.")} />;
  if (p && action?.kind === "transfer")
    return (
      <PlacementForm
        title={`Transfer ${fullName(p)}`}
        person={p}
        parishes={parishes}
        from={action.from}
        onClose={() => setAction(null)}
        onDone={() => done("Transfer recorded. Both parishes have been updated.")}
      />
    );
  if (p && action?.kind === "end") return <EndForm a={action.a} person={p} onClose={() => setAction(null)} onDone={() => done("Assignment ended.")} />;
  return (
    <Modal title={p ? fullName(p) : "Loading…"} subtitle={p ? `${p.registry_no} · ${clergyKindLabels[p.kind as ClergyKind]}` : ""} onClose={onClose} wide>
      <div className="modal-body registry-detail">
        <ErrorBox error={error || err} />
        {!p ? (
          <Loading />
        ) : (
          <>
            <div className="registry-profile">
              <span className={"registry-avatar large kind-" + p.kind}>{initials(p.name)}</span>
              <div>
                <Badge status={"reg-" + p.status} label={registryStatusLabels[p.status as keyof typeof registryStatusLabels]} />
                <dl>
                  {(
                    [
                      ["Religious name", p.religious_name],
                      ["Incardination", p.incardination === "diocesan" ? "Diocesan" : p.incardination === "religious" ? "Religious institute" : "Another diocese"],
                      ["Congregation / diocese", p.congregation],
                      ["Date of birth", p.birth_date && date(p.birth_date)],
                      [p.kind.startsWith("religious") ? "First profession" : "Ordination", (p.ordination_date || p.profession_date) && date(p.ordination_date || p.profession_date)],
                      ["Final profession", p.final_profession_date && date(p.final_profession_date)],
                      ["Feast day", p.feast_day],
                      ["Native parish", p.native_parish],
                      ["Languages", p.languages],
                      ["Qualifications", p.qualifications],
                      ["Phone", p.phone],
                      ["Email", p.email],
                    ] as const
                  )
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            </div>
            <div className="registry-actions">
              {canManage && (
                <Button className="secondary" onClick={() => onEdit(p)}>
                  <Pencil size={16} /> Edit details
                </Button>
              )}
              {canAssign && !["deceased", "left"].includes(p.status) && (
                <Button className="primary" onClick={() => setAction({ kind: "assign" })}>
                  <FileSignature size={16} /> New appointment
                </Button>
              )}
              {canDelete && !data.assignments.length && (
                <Button
                  className="danger"
                  onClick={async () => {
                    if (!confirmDelete) return setConfirmDelete(true);
                    try {
                      await send("/clergy-registry/" + p.id, {}, "DELETE", `Delete register record ${p.registry_no}`);
                      onChanged();
                      onClose();
                      notify("Record deleted.");
                    } catch (e: any) {
                      setErr(e.message);
                    }
                  }}
                >
                  <Trash2 size={16} /> {confirmDelete ? "Click again to delete permanently" : "Delete"}
                </Button>
              )}
            </div>
            <h3 className="registry-h">
              <Building2 size={17} /> Current assignments
            </h3>
            {current.length ? (
              <ul className="assignment-list">
                {current.map((a: Row) => (
                  <li key={a.id} className="current">
                    <div>
                      <strong>{assignmentRoleLabels[a.role as keyof typeof assignmentRoleLabels]}</strong>
                      <span>{where(a)}</span>
                      <small>
                        Since {date(a.start_date)}
                        {a.order_no ? ` · Order ${a.order_no}` : ""}
                      </small>
                    </div>
                    {canAssign && (
                      <span className="assignment-buttons">
                        <Button className="secondary" onClick={() => setAction({ kind: "transfer", from: a })}>
                          <ArrowRightLeft size={16} /> Transfer
                        </Button>
                        <Button className="secondary" onClick={() => setAction({ kind: "end", a })}>
                          <CalendarCheck2 size={16} /> End
                        </Button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No current assignment.</p>
            )}
            {past.length > 0 && (
              <>
                <h3 className="registry-h">
                  <History size={17} /> Service history
                </h3>
                <ol className="timeline">
                  {past.map((a: Row) => (
                    <li key={a.id}>
                      <strong>
                        {assignmentRoleLabels[a.role as keyof typeof assignmentRoleLabels]} · {where(a)}
                      </strong>
                      <small>
                        {date(a.start_date)} – {date(a.end_date)}
                        {a.ended_reason ? ` · ${a.ended_reason === "transfer" ? "Transferred" : a.ended_reason === "replaced" ? "Succeeded" : endReasons[a.ended_reason as keyof typeof endReasons] || a.ended_reason}` : ""}
                        {a.order_no ? ` · Order ${a.order_no}` : ""}
                      </small>
                      {a.remarks && <p>{a.remarks}</p>}
                    </li>
                  ))}
                </ol>
              </>
            )}
            {p.notes && (
              <>
                <h3 className="registry-h">Notes</h3>
                <p className="registry-notes">{p.notes}</p>
              </>
            )}
            <p className="muted registry-stamp">
              Added {date(p.created_at)}
              {p.created_by_name ? ` by ${p.created_by_name}` : ""}
              {p.updated_by_name ? ` · last updated by ${p.updated_by_name}` : ""}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

function PersonForm({ person, onClose, onSaved }: { person: Row; onClose: () => void; onSaved: (row: Row) => void }) {
  const [v, setV] = useState<Row>({ ...person });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const religious = String(v.kind).startsWith("religious");
  const fields = (list: [string, string, string?][]) =>
    list.map(([k, label, type]) => (
      <Field key={k} label={label}>
        <input type={type || "text"} value={v[k] || ""} onChange={(e) => set(k, e.target.value)} />
      </Field>
    ));
  return (
    <Modal title={person.id ? `Edit ${fullName(person)}` : "Add priest or religious"} subtitle="Archdiocese register" onClose={onClose} wide>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          const body = Object.fromEntries(
            Object.entries(v).filter(([k]) =>
              [
                "kind", "title", "name", "religious_name", "incardination", "congregation", "birth_date", "ordination_date", "profession_date",
                "final_profession_date", "feast_day", "native_parish", "languages", "qualifications", "phone", "email", "address", "status", "status_date", "notes",
              ].includes(k),
            ).map(([k, val]) => [k, val ?? ""]),
          );
          try {
            const row = person.id
              ? await send("/clergy-registry/" + person.id, body, "PATCH", `Update register record ${person.registry_no}`)
              : await send("/clergy-registry", { ...body, ...(person.archdiocese_id ? { archdiocese_id: person.archdiocese_id } : {}) }, "POST", `New register record for ${v.name}`);
            onSaved(row);
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="form-grid three">
          <Field label="Kind *">
            <select
              value={v.kind}
              onChange={(e) => {
                const kind = e.target.value as ClergyKind;
                setV((x) => ({
                  ...x,
                  kind,
                  title: !x.title || Object.values(defaultTitles).includes(x.title) ? defaultTitles[kind] : x.title,
                  incardination: kind.startsWith("religious") ? "religious" : x.incardination,
                }));
              }}
            >
              {clergyKinds.map((k) => (
                <option key={k} value={k}>
                  {clergyKindLabels[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Title">
            <input list="registry-titles" value={v.title || ""} onChange={(e) => set("title", e.target.value)} />
          </Field>
          <Field label="Full name *">
            <input required value={v.name || ""} onChange={(e) => set("name", e.target.value)} />
          </Field>
          {religious && fields([["religious_name", "Religious name"]])}
          <Field label="Belongs to">
            <select value={v.incardination} onChange={(e) => set("incardination", e.target.value)}>
              <option value="diocesan">This archdiocese (diocesan)</option>
              <option value="religious">A religious institute</option>
              <option value="other_diocese">Another diocese</option>
            </select>
          </Field>
          {fields([[ "congregation", religious || v.incardination !== "diocesan" ? "Congregation / diocese" : "Congregation (if any)" ]])}
          {fields([["birth_date", "Date of birth", "date"]])}
          {religious
            ? fields([
                ["profession_date", "First profession", "date"],
                ["final_profession_date", "Final profession", "date"],
              ])
            : fields([["ordination_date", v.kind === "deacon" ? "Diaconal ordination" : "Priestly ordination", "date"]])}
          {fields([
            ["feast_day", "Feast day"],
            ["native_parish", "Native parish"],
            ["languages", "Languages"],
            ["qualifications", "Qualifications"],
            ["phone", "Phone", "tel"],
            ["email", "Email", "email"],
          ])}
          <Field label="Status">
            <select value={v.status} onChange={(e) => set("status", e.target.value)}>
              {registryStatuses.map((k) => (
                <option key={k} value={k}>
                  {registryStatusLabels[k]}
                </option>
              ))}
            </select>
          </Field>
          {v.status !== "active" && fields([["status_date", "Status since", "date"]])}
        </div>
        <Field label="Address">
          <input value={v.address || ""} onChange={(e) => set("address", e.target.value)} />
        </Field>
        <Field label="Notes">
          <textarea rows={3} value={v.notes || ""} onChange={(e) => set("notes", e.target.value)} />
        </Field>
        <datalist id="registry-titles">
          {["Rev. Fr.", "Very Rev. Fr.", "Msgr.", "Most Rev.", "Rev. Dn.", "Sr.", "Rev. Sr.", "Mother", "Br."].map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            {person.id ? "Save changes" : "Add to register"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Appointment or transfer: where to, in what role, from when, under which order. */
function PlacementForm({
  title,
  person,
  parishes,
  from,
  presetParish,
  onClose,
  onDone,
}: {
  title: string;
  person: Row;
  parishes: Row[];
  from?: Row;
  presetParish?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const roles = rolesFor(person.kind);
  const [v, setV] = useState<Row>({
    target: presetParish ? "parish" : "parish",
    tenant_id: presetParish || "",
    place: "",
    role: roles[0],
    start_date: today(),
    order_no: "",
    order_date: "",
    remarks: "",
    reason: "",
    replace_current: false,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  const headRole = ["parish_priest", "priest_in_charge"].includes(v.role);
  return (
    <Modal title={title} subtitle={from ? `From ${assignmentRoleLabels[from.role as keyof typeof assignmentRoleLabels]} · ${where(from)}` : "Archdiocese appointment"} onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          const to = {
            tenant_id: v.target === "parish" ? v.tenant_id || null : null,
            place: v.target === "parish" ? "" : v.place,
            role: v.role,
            start_date: v.start_date,
            order_no: v.order_no,
            order_date: v.order_date || null,
            remarks: v.remarks,
            replace_current: v.replace_current,
          };
          const reason = v.reason || v.remarks || (v.order_no ? `Archdiocese order ${v.order_no}` : `Appointment of ${fullName(person)}`);
          try {
            if (from) await send(`/clergy-registry/${person.id}/transfer`, { from_assignment_id: from.id, to, reason: v.reason }, "POST", reason);
            else await send(`/clergy-registry/${person.id}/assign`, to, "POST", reason);
            onDone();
          } catch (e: any) {
            setErr(e.message);
            if (/current parish priest/i.test(e.message)) set("conflict", true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="segmented" role="radiogroup" aria-label="Assignment place">
          <button type="button" role="radio" aria-checked={v.target === "parish"} className={v.target === "parish" ? "selected" : ""} onClick={() => set("target", "parish")}>
            <Church size={15} /> A parish
          </button>
          <button type="button" role="radio" aria-checked={v.target === "other"} className={v.target === "other" ? "selected" : ""} onClick={() => set("target", "other")}>
            <Building2 size={15} /> Another place
          </button>
        </div>
        <div className="form-grid">
          {v.target === "parish" ? (
            <Field label="Parish *">
              <select required value={v.tenant_id} onChange={(e) => set("tenant_id", e.target.value)}>
                <option value="">Choose a parish</option>
                {parishes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.forane ? ` (${p.forane})` : ""}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Place *" hint="For example a convent, seminary, school, hospital or the archdiocesan office.">
              <input required value={v.place} onChange={(e) => set("place", e.target.value)} />
            </Field>
          )}
          <Field label="Role *">
            <select value={v.role} onChange={(e) => set("role", e.target.value)}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {assignmentRoleLabels[r]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={from ? "Takes effect on *" : "From *"}>
            <input type="date" required value={v.start_date} onChange={(e) => set("start_date", e.target.value)} />
          </Field>
          <Field label="Order number">
            <input value={v.order_no} placeholder="e.g. ARCH/2026/114" onChange={(e) => set("order_no", e.target.value)} />
          </Field>
          <Field label="Order date">
            <input type="date" value={v.order_date} onChange={(e) => set("order_date", e.target.value)} />
          </Field>
        </div>
        {from ? (
          <Field label="Reason for the transfer">
            <textarea rows={2} value={v.reason} onChange={(e) => set("reason", e.target.value)} />
          </Field>
        ) : (
          <Field label="Remarks">
            <textarea rows={2} value={v.remarks} onChange={(e) => set("remarks", e.target.value)} />
          </Field>
        )}
        {headRole && v.target === "parish" && (
          <label className="inline-check">
            <input type="checkbox" checked={v.replace_current} onChange={(e) => set("replace_current", e.target.checked)} />
            <span>Replace the current parish priest if there is one (his appointment ends on this date).</span>
          </label>
        )}
        <p className="muted small-print">
          {v.target === "parish"
            ? "The parish's clergy directory is updated at once and the parish office is notified."
            : "Appointments outside a parish are kept in the archdiocese register only."}
          {from ? " The current assignment ends the day before." : ""}
        </p>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            {from ? "Record transfer" : "Record appointment"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function EndForm({ a, person, onClose, onDone }: { a: Row; person: Row; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ end_date: today(), reason: "completed", remarks: "", status: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <Modal title={`End assignment of ${fullName(person)}`} subtitle={`${assignmentRoleLabels[a.role as keyof typeof assignmentRoleLabels]} · ${where(a)}`} onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await send(`/clergy-assignments/${a.id}/end`, { ...v, status: v.status || undefined }, "POST", v.remarks || `Assignment ended: ${v.reason}`);
            onDone();
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="form-grid">
          <Field label="Last day *">
            <input type="date" required value={v.end_date} onChange={(e) => setV({ ...v, end_date: e.target.value })} />
          </Field>
          <Field label="Reason *">
            <select value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value, status: e.target.value === "retirement" ? "retired" : e.target.value === "death" ? "deceased" : e.target.value === "studies" ? "studies" : e.target.value === "leave" ? "on_leave" : "" })}>
              {Object.entries(endReasons).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Update status to">
            <select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
              <option value="">Keep “{registryStatusLabels[person.status as keyof typeof registryStatusLabels]}”</option>
              {registryStatuses.map((k) => (
                <option key={k} value={k}>
                  {registryStatusLabels[k]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Remarks">
          <textarea rows={2} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} />
        </Field>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            End assignment
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** From the vacancies list: choose a priest, then record the appointment for that parish. */
function AppointForVacancy({ parishId, parishes, archdioceseId, onClose, onDone }: { parishId: string; parishes: Row[]; archdioceseId?: string; onClose: () => void; onDone: () => void }) {
  const { data } = useData("/clergy-registry?status=active&page=1" + (archdioceseId ? "&archdiocese_id=" + archdioceseId : ""));
  const [chosen, setChosen] = useState<Row | null>(null);
  const [q, setQ] = useState("");
  const parish = parishes.find((p) => p.id === parishId);
  const priests = useMemo(
    () => (data?.items || []).filter((p: Row) => ["priest", "bishop"].includes(p.kind) && (!q || p.name.toLowerCase().includes(q.toLowerCase()))),
    [data, q],
  );
  if (chosen)
    return <PlacementForm title={`Appoint ${fullName(chosen)}`} person={chosen} parishes={parishes} presetParish={parishId} onClose={onClose} onDone={onDone} />;
  return (
    <Modal title={`Appoint a parish priest`} subtitle={parish?.name} onClose={onClose}>
      <div className="modal-body">
        <label className="report-search">
          <Search size={16} />
          <input aria-label="Find a priest" placeholder="Find a priest" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {!data ? (
          <Loading />
        ) : priests.length ? (
          <ul className="pick-list">
            {priests.map((p: Row) => (
              <li key={p.id}>
                <button onClick={() => setChosen(p)}>
                  <span className="registry-avatar kind-priest">{initials(p.name)}</span>
                  <span>
                    <strong>{fullName(p)}</strong>
                    <small>{p.current_assignments?.length ? p.current_assignments.map((a: Row) => `${assignmentRoleLabels[a.role as keyof typeof assignmentRoleLabels]}, ${where(a)}`).join(" · ") : "Not assigned"}</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No priests found" description="Add priests to the register first." />
        )}
      </div>
    </Modal>
  );
}

function Transfers() {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const { data, error, loading } = useData("/clergy-registry/transfers?year=" + year, [year]);
  const years = Array.from({ length: 8 }, (_, i) => String(new Date().getFullYear() + 1 - i));
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Transfers</h2>
          <p>Every transfer order with the posting that ended and the one that began.</p>
        </div>
        <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">All years</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : data?.items?.length ? (
        <ul className="transfer-list">
          {data.items.map((x: Row) => (
            <li key={x.id}>
              <span className="transfer-date">
                <strong>{date(x.effective_date).split(" ").slice(0, 2).join(" ")}</strong>
                <small>{x.effective_date.slice(0, 4)}</small>
              </span>
              <span className="transfer-main">
                <strong>{fullName(x)}</strong>
                <span className="transfer-path">
                  <span>{x.from_place || "—"}</span>
                  <ArrowRightLeft size={14} />
                  <span>{x.to_place || "—"}</span>
                </span>
                <small>
                  {x.to_role ? assignmentRoleLabels[x.to_role as keyof typeof assignmentRoleLabels] : ""}
                  {x.order_no ? ` · Order ${x.order_no}` : ""}
                  {x.created_by_name ? ` · Recorded by ${x.created_by_name}` : ""}
                </small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No transfers" description={year ? `No transfers recorded for ${year}.` : "No transfers recorded yet."} />
      )}
    </section>
  );
}
