import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarX2, Mail, Pencil, Phone, Plus, Search, Trash2, UserRoundPlus, Users } from "lucide-react";
import { api, parishQuery, type Row } from "./api";
import { Button, Empty, ErrorBox, Field, Loading, Modal, ProfilePhoto, SectionHeading, date, initials, useApp, useData } from "./ui";
import { teamCategories, teamCategoryLabels, teamPositions, type TeamCategory } from "../shared/parish-team";

/*
 * Trustees & staff: trustees, administrators, office staff, parish council and committees.
 * Parish authorities keep the list; archdiocese and forane offices see it read-only from church details.
 */
const send = (path: string, body: unknown, method = "POST") => api(path + (path.includes("?") ? "&" : "?") + "x=1" + parishQuery(), { method, body: JSON.stringify(body) });
const term = (m: Row) =>
  m.term_start && m.term_end
    ? `${date(m.term_start)} – ${date(m.term_end)}`
    : m.term_start
      ? `Since ${date(m.term_start)}`
      : m.term_end
        ? `Until ${date(m.term_end)}`
        : "";
const grouped = (items: Row[]) =>
  teamCategories.map((c) => [c, items.filter((m) => m.category === c)] as const).filter(([, list]) => list.length);

export function ParishTeam() {
  const { notify } = useApp();
  const [status, setStatus] = useState<"current" | "former">("current");
  const { data, error, loading, reload } = useData("/team?status=" + status + parishQuery(), [status]);
  const [editing, setEditing] = useState<Row | null>(null);
  const [ending, setEnding] = useState<Row | null>(null);
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const items: Row[] = data?.items || [];
  return (
    <>
      <SectionHeading
        eyebrow="PARISH LIFE · TRUSTEES & STAFF"
        title="The people who serve with your parish priest."
        description="Trustees, administrators, office staff, the parish council and committees. The archdiocese and forane see the current team in your church details."
        action={
          data?.can_manage && (
            <Button className="primary" onClick={() => setEditing({ category: "trustee", status: "current", sort_order: 0 })}>
              <UserRoundPlus size={17} /> Add to the team
            </Button>
          )
        }
      />
      <ErrorBox error={error || err} />
      <div className="team-toolbar">
        <div className="segmented" role="tablist" aria-label="Current or former team">
          {(
            [
              ["current", `Serving now${data?.counts?.current ? ` (${data.counts.current})` : ""}`],
              ["former", `Former${data?.counts?.former ? ` (${data.counts.former})` : ""}`],
            ] as const
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={status === k} className={status === k ? "selected" : ""} onClick={() => setStatus(k)}>
              {label}
            </button>
          ))}
        </div>
        {status === "current" && items.length > 0 && (
          <div className="team-chips" aria-label="Team summary">
            {grouped(items).map(([c, list]) => (
              <a key={c} href={"#team-" + c} className="team-chip">
                {teamCategoryLabels[c].plural} <strong>{list.length}</strong>
              </a>
            ))}
          </div>
        )}
      </div>
      {loading && !data ? (
        <Loading />
      ) : items.length ? (
        grouped(items).map(([c, list]) => (
          <section key={c} id={"team-" + c} className="panel team-section">
            <div className="panel-heading">
              <div>
                <h2>{teamCategoryLabels[c].plural}</h2>
                <p>{teamCategoryLabels[c].description}</p>
              </div>
            </div>
            <div className="team-grid">
              {list.map((m) => (
                <article key={m.id} className={"team-card cat-" + m.category + (m.status === "former" ? " former" : "")}>
                  <ProfilePhoto path={`/team/${m.id}/photo`} name={m.name} version={m.photo_version} editable={Boolean(data?.can_manage) && m.status === "current"} size={72} onSaved={reload} />
                  <div className="team-card-body">
                    <span className="team-position">{m.position}</span>
                    <h3>{m.name}</h3>
                    {m.membership_no && <small className="muted">Member {m.membership_no}</small>}
                    {term(m) && <small className="team-term">{term(m)}</small>}
                    <div className="team-contact">
                      {m.phone && (
                        <a href={"tel:" + m.phone.replace(/\s+/g, "")}>
                          <Phone size={14} /> {m.phone}
                        </a>
                      )}
                      {m.email && (
                        <a href={"mailto:" + m.email}>
                          <Mail size={14} /> {m.email}
                        </a>
                      )}
                    </div>
                    {m.notes && <p className="team-notes">{m.notes}</p>}
                    {data?.can_manage && (
                      <div className="team-actions">
                        <Button className="secondary small" onClick={() => setEditing(m)}>
                          <Pencil size={14} /> Edit
                        </Button>
                        {m.status === "current" && (
                          <Button className="secondary small" onClick={() => setEnding(m)}>
                            <CalendarX2 size={14} /> End term
                          </Button>
                        )}
                        {data?.can_delete && (
                          <Button
                            className={"small " + (confirm === m.id ? "danger" : "secondary")}
                            aria-label={confirm === m.id ? `Confirm removing ${m.name}` : `Remove ${m.name}`}
                            onClick={async () => {
                              if (confirm !== m.id) return setConfirm(m.id);
                              try {
                                await send("/team/" + m.id, {}, "DELETE");
                                setConfirm("");
                                reload();
                                notify("Removed from the team.");
                              } catch (e: any) {
                                setErr(e.message);
                              }
                            }}
                          >
                            <Trash2 size={14} /> {confirm === m.id ? "Click to confirm" : "Remove"}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))
      ) : (
        <Empty
          title={status === "current" ? "No one added yet" : "No former team members"}
          description={
            status === "current"
              ? data?.can_manage
                ? "Add your trustees, office staff, parish council and committee members."
                : "The parish office has not added the team yet."
              : "When a term ends, the person moves here and their history is kept."
          }
        />
      )}
      {editing && (
        <TeamForm
          member={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
            notify("Team updated.");
          }}
        />
      )}
      {ending && (
        <EndTerm
          member={ending}
          onClose={() => setEnding(null)}
          onDone={() => {
            setEnding(null);
            reload();
            notify("Term ended. The person is listed under Former.");
          }}
        />
      )}
    </>
  );
}

function TeamForm({ member, onClose, onSaved }: { member: Row; onClose: () => void; onSaved: () => void }) {
  const { can } = useApp();
  const [v, setV] = useState<Row>({ phone: "", email: "", address: "", notes: "", position: "", name: "", person_id: null, term_start: "", term_end: "", ...member });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<Row[]>([]);
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  const cat = v.category as TeamCategory;
  useEffect(() => {
    if (search.trim().length < 2 || !can("members.view")) return setFound([]);
    const t = setTimeout(
      () =>
        api(`/persons?q=${encodeURIComponent(search.trim())}&limit=6${parishQuery()}`)
          .then((d) => setFound(d.items || []))
          .catch(() => setFound([])),
      250,
    );
    return () => clearTimeout(t);
  }, [search]);
  return (
    <Modal title={member.id ? `Edit ${member.name}` : "Add to the parish team"} subtitle="Trustees & staff" onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          const body = Object.fromEntries(
            ["category", "position", "name", "person_id", "phone", "email", "address", "term_start", "term_end", "status", "sort_order", "notes"].map((k) => [k, v[k] ?? ""]),
          );
          body.person_id = v.person_id || null;
          try {
            await send(member.id ? "/team/" + member.id : "/team", body, member.id ? "PATCH" : "POST");
            onSaved();
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="team-category-pick" role="radiogroup" aria-label="Group">
          {teamCategories.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={v.category === c}
              className={"team-category-option cat-" + c + (v.category === c ? " selected" : "")}
              onClick={() => set("category", c)}
            >
              {teamCategoryLabels[c].plural}
            </button>
          ))}
        </div>
        {can("members.view") && !v.person_id && (
          <div className="team-member-search">
            <label className="report-search">
              <Search size={16} />
              <input aria-label="Find a parish member" placeholder="Find a parish member to link (optional)" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            {found.length > 0 && (
              <ul className="pick-list">
                {found.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setV((x) => ({ ...x, person_id: p.id, name: p.name, phone: x.phone || p.phone || "", email: x.email || p.email || "" }));
                        setSearch("");
                        setFound([]);
                      }}
                    >
                      <span className="registry-avatar">{initials(p.name)}</span>
                      <span>
                        <strong>{p.name}</strong>
                        <small>
                          {p.membership_no}
                          {p.household_name ? ` · ${p.household_name}` : ""}
                        </small>
                      </span>
                      <Plus size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {v.person_id && (
          <p className="notice">
            <Users size={15} /> Linked to the member register.{" "}
            <button type="button" className="text-button" onClick={() => set("person_id", null)}>
              Unlink
            </button>
          </p>
        )}
        <div className="form-grid">
          <Field label="Position *">
            <input required list={"team-positions-" + cat} value={v.position} maxLength={120} onChange={(e) => set("position", e.target.value)} />
          </Field>
          <Field label="Full name *">
            <input required value={v.name} maxLength={200} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field label="Phone">
            <input type="tel" value={v.phone} maxLength={40} onChange={(e) => set("phone", e.target.value)} />
          </Field>
          <Field label="Email">
            <input type="email" value={v.email} maxLength={200} onChange={(e) => set("email", e.target.value)} />
          </Field>
          <Field label="Term from">
            <input type="date" value={v.term_start || ""} onChange={(e) => set("term_start", e.target.value)} />
          </Field>
          <Field label="Term until">
            <input type="date" value={v.term_end || ""} onChange={(e) => set("term_end", e.target.value)} />
          </Field>
          <Field label="Order in the list" hint="Lower numbers are shown first.">
            <input type="number" min={0} max={999} value={v.sort_order ?? 0} onChange={(e) => set("sort_order", e.target.value)} />
          </Field>
          {member.id && (
            <Field label="Status">
              <select value={v.status} onChange={(e) => set("status", e.target.value)}>
                <option value="current">Serving now</option>
                <option value="former">Former</option>
              </select>
            </Field>
          )}
        </div>
        <Field label="Address">
          <input value={v.address} maxLength={500} onChange={(e) => set("address", e.target.value)} />
        </Field>
        <Field label="Notes">
          <textarea rows={2} value={v.notes} maxLength={2000} onChange={(e) => set("notes", e.target.value)} />
        </Field>
        {teamCategories.map((c) => (
          <datalist key={c} id={"team-positions-" + c}>
            {teamPositions[c].map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        ))}
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            {member.id ? "Save changes" : "Add to the team"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function EndTerm({ member, onClose, onDone }: { member: Row; onClose: () => void; onDone: () => void }) {
  const [end, setEnd] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <Modal title={`End the term of ${member.name}`} subtitle={member.position} onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await send(`/team/${member.id}/end`, { term_end: end });
            onDone();
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <Field label="Last day of the term">
          <input type="date" required value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
        <p className="muted small-print">The person moves to Former; their record and history are kept.</p>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            End term
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Read-only team of one parish for archdiocese and forane offices (church details, parish directory). */
export function ParishTeamView({ parishId, compact = false }: { parishId: string; compact?: boolean }) {
  const { data, error, loading } = useData("/team/parish/" + parishId, [parishId]);
  if (loading && !data) return <Loading />;
  if (error) return /permit|Only the parish|not found/i.test(error) ? null : <ErrorBox error={error} />;
  const items: Row[] = data?.items || [];
  if (!items.length)
    return <p className="muted team-view-empty">The parish has not recorded its trustees and staff yet.</p>;
  return (
    <div className={"team-view" + (compact ? " compact" : "")}>
      {grouped(items).map(([c, list]) => (
        <div key={c} className="team-view-group">
          <h4>{teamCategoryLabels[c].plural}</h4>
          <ul>
            {list.map((m) => (
              <li key={m.id}>
                <ProfilePhoto path={`/team/parish/${parishId}/${m.id}/photo`} name={m.name} version={m.photo_version} size={40} />
                <span>
                  <strong>{m.name}</strong>
                  <small>
                    {m.position}
                    {term(m) ? ` · ${term(m)}` : ""}
                  </small>
                  {(m.phone || m.email) && (
                    <small className="team-view-contact">
                      {m.phone && <a href={"tel:" + m.phone.replace(/\s+/g, "")}>{m.phone}</a>}
                      {m.phone && m.email && " · "}
                      {m.email && <a href={"mailto:" + m.email}>{m.email}</a>}
                    </small>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** "Team" button + dialog used in the parish directory and forane dashboard. */
export function ParishTeamButton({ parish }: { parish: Row }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className="secondary" onClick={() => setOpen(true)} aria-label={`Trustees and staff of ${parish.name}`}>
        <Users size={15} /> Team
      </Button>
      {/* Rendered at page level so the dialog is not affected by the table cell around the button. */}
      {open &&
        createPortal(
          <Modal title={parish.name} subtitle="Trustees & staff" onClose={() => setOpen(false)}>
            <div className="modal-body">
              <ParishTeamView parishId={parish.id} />
            </div>
          </Modal>,
          document.body,
        )}
    </>
  );
}
