import React, { useState } from "react";
import { Archive, Building2, Church, Eye, Globe, Landmark, Layers, Mail, MapPin, Pause, Pencil, Phone, Play, Plus, Trash2, Users } from "lucide-react";
import { api, getArchdioceseFocus, setArchdioceseFocus, setParish, type Row } from "./api";
import { Button, Empty, ErrorBox, Field, Loading, Modal, SectionHeading, fmt, useApp, useData } from "./ui";

/*
 * Archdioceses (migration 023). The super administrator adds and governs every archdiocese, archeparchy,
 * diocese or eparchy; the Overseer sees them all read-only. Everything inside an archdiocese works as before.
 */
export const kindLabels: Record<string, string> = {
  archdiocese: "Archdiocese",
  archeparchy: "Archeparchy",
  major_archeparchy: "Major archeparchy",
  diocese: "Diocese",
  eparchy: "Eparchy",
  vicariate: "Apostolic vicariate",
  other: "Other",
};
export const riteLabels: Record<string, string> = { latin: "Latin", syro_malabar: "Syro-Malabar", syro_malankara: "Syro-Malankara", other: "Other rite" };
const send = (path: string, body: unknown, method = "POST", reason = "Archdiocese provisioning by the super administrator") =>
  api(path, { method, body: JSON.stringify(body), headers: { "X-Change-Reason": reason } });

/** Top-bar switch: the super administrator and the Overseer look at all archdioceses or one. */
export function ArchdioceseSwitch() {
  const { session, refresh, navigate } = useApp();
  const list: Row[] = session.archdioceses || [];
  if (!list.length) return null;
  const value = list.some((a) => a.id === getArchdioceseFocus()) ? getArchdioceseFocus() : "";
  return (
    <label className="arch-switch" title="Choose which archdiocese you are looking at">
      <Landmark size={16} aria-hidden="true" />
      <span className="sr-only">Archdiocese in view</span>
      <select
        aria-label="Archdiocese in view"
        value={value}
        onChange={(e) => {
          setArchdioceseFocus(e.target.value);
          setParish("");
          refresh();
          navigate("Platform");
        }}
      >
        <option value="">All archdioceses ({list.length})</option>
        {list.map((a) => (
          <option key={a.id} value={a.id}>
            {a.short_name || a.name}
            {a.status !== "active" ? ` (${a.status})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Archdioceses() {
  const { session, refresh, navigate, notify } = useApp();
  const { data, error, reload } = useData("/archdioceses");
  const [editing, setEditing] = useState<Row | null>(null);
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const manage = Boolean(data?.can_manage);
  const open = (a: Row, page = "Platform") => {
    setArchdioceseFocus(a.id);
    setParish("");
    refresh();
    navigate(page);
  };
  const status = async (a: Row, next: string) => {
    setErr("");
    try {
      await send("/archdioceses/" + a.id, { status: next }, "PATCH", `Archdiocese ${next === "active" ? "reactivated" : next} by the super administrator`);
      setConfirm("");
      reload();
      refresh();
      notify(`${a.name} is now ${next}.`);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const items: Row[] = data.items;
  const live = items.filter((a) => a.status !== "archived");
  const totals = live.reduce((t, a) => ({ parishes: t.parishes + a.parishes, foranes: t.foranes + a.foranes, members: t.members + a.members, clergy: t.clergy + a.clergy }), { parishes: 0, foranes: 0, members: 0, clergy: 0 });
  return (
    <>
      <SectionHeading
        eyebrow={session.user.role === "overseer" ? "OVERSEER · VIEW ONLY" : "SUPER ADMINISTRATOR · ARCHDIOCESES"}
        title="Every particular church, one Vestry."
        description="Archdioceses, archeparchies, dioceses and eparchies of any rite. Open one to see its foranes, parishes, sub-parishes and records; everything inside an archdiocese works as before."
        action={
          manage && (
            <Button className="primary" onClick={() => setEditing({ kind: "archdiocese", rite: "latin" })}>
              <Plus size={17} /> Add archdiocese
            </Button>
          )
        }
      />
      <ErrorBox error={err} />
      <section className="stats-grid" aria-label="Totals">
        {[
          { label: "Archdioceses", value: live.length, icon: Landmark, color: "purple" },
          { label: "Foranes", value: totals.foranes, icon: Building2, color: "blue" },
          { label: "Parishes", value: totals.parishes, icon: Church, color: "green" },
          { label: "Members", value: totals.members, icon: Users, color: "orange" },
        ].map((s) => (
          <div key={s.label} className="stat-card static">
            <div>
              <span>{s.label}</span>
              <span className={"stat-icon " + s.color}>
                <s.icon size={20} />
              </span>
            </div>
            <strong>{fmt(s.value)}</strong>
          </div>
        ))}
      </section>
      {items.length ? (
        <div className="arch-grid">
          {items.map((a) => (
            <article key={a.id} className={"arch-card status-" + a.status}>
              <header>
                <span className="arch-mark" aria-hidden="true">
                  {(a.short_name || a.name).replace(/^(Arch)?(diocese|eparchy) of /i, "").slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <h2>{a.name}</h2>
                  <p>
                    {kindLabels[a.kind]} · {riteLabels[a.rite]} · <code>{a.code}</code>
                    {a.status !== "active" && <span className={"badge " + (a.status === "suspended" ? "bk-booked" : "void")}>{a.status}</span>}
                  </p>
                </div>
              </header>
              {(a.head_name || a.cathedral || a.see_city) && (
                <dl className="arch-facts">
                  {a.head_name && (
                    <>
                      <dt>{a.head_title || "Head"}</dt>
                      <dd>{a.head_name}</dd>
                    </>
                  )}
                  {a.cathedral && (
                    <>
                      <dt>Cathedral</dt>
                      <dd>{a.cathedral}</dd>
                    </>
                  )}
                  {a.province && (
                    <>
                      <dt>Province</dt>
                      <dd>{a.province}</dd>
                    </>
                  )}
                </dl>
              )}
              <div className="arch-counts">
                <span>
                  <strong>{fmt(a.foranes)}</strong> foranes
                </span>
                <span>
                  <strong>{fmt(a.parishes)}</strong> parishes
                </span>
                <span>
                  <strong>{fmt(a.members)}</strong> members
                </span>
                <span>
                  <strong>{fmt(a.clergy)}</strong> clergy
                </span>
                <span>
                  <strong>{fmt(a.users)}</strong> logins
                </span>
              </div>
              <div className="arch-contact">
                {a.see_city && (
                  <span>
                    <MapPin size={13} /> {a.see_city}
                  </span>
                )}
                {a.phone && (
                  <span>
                    <Phone size={13} /> {a.phone}
                  </span>
                )}
                {a.email && (
                  <span>
                    <Mail size={13} /> {a.email}
                  </span>
                )}
                {a.website && (
                  <a href={a.website} target="_blank" rel="noopener noreferrer">
                    <Globe size={13} /> Website
                  </a>
                )}
              </div>
              {!a.administrators && a.status === "active" && manage && <p className="notice">No archdiocese administrator yet. Add one under Parish directory → Archdiocese access.</p>}
              <footer>
                {a.status !== "archived" && (
                  <>
                    <Button className="primary small" onClick={() => open(a)}>
                      <Eye size={14} /> Open
                    </Button>
                    <Button className="secondary small" aria-label={"Foranes of " + a.name} onClick={() => open(a, "Foranes")}>
                      <Layers size={14} /> Foranes
                    </Button>
                  </>
                )}
                {manage && (
                  <>
                    <Button className="secondary small" aria-label={"Edit " + a.name} onClick={() => setEditing(a)}>
                      <Pencil size={14} /> Edit
                    </Button>
                    {a.status === "active" ? (
                      <Button className={"small " + (confirm === a.id + "s" ? "danger" : "secondary")} onClick={() => (confirm === a.id + "s" ? status(a, "suspended") : setConfirm(a.id + "s"))}>
                        <Pause size={14} /> {confirm === a.id + "s" ? "Confirm suspend" : "Suspend"}
                      </Button>
                    ) : (
                      <Button className="secondary small" onClick={() => status(a, "active")}>
                        <Play size={14} /> Reactivate
                      </Button>
                    )}
                    {a.status !== "archived" && !a.parishes && (
                      <Button className={"small " + (confirm === a.id + "a" ? "danger" : "secondary")} onClick={() => (confirm === a.id + "a" ? status(a, "archived") : setConfirm(a.id + "a"))}>
                        <Archive size={14} /> {confirm === a.id + "a" ? "Confirm archive" : "Archive"}
                      </Button>
                    )}
                    {!a.parishes && !a.foranes && !a.users && !a.clergy && (
                      <Button
                        className={"small " + (confirm === a.id + "d" ? "danger" : "secondary")}
                        onClick={async () => {
                          if (confirm !== a.id + "d") return setConfirm(a.id + "d");
                          try {
                            await send("/archdioceses/" + a.id, {}, "DELETE", "Empty archdiocese removed by the super administrator");
                            setConfirm("");
                            if (getArchdioceseFocus() === a.id) setArchdioceseFocus("");
                            reload();
                            refresh();
                            notify("Archdiocese removed.");
                          } catch (e: any) {
                            setErr(e.message);
                          }
                        }}
                      >
                        <Trash2 size={14} /> {confirm === a.id + "d" ? "Confirm delete" : "Delete"}
                      </Button>
                    )}
                  </>
                )}
              </footer>
              {a.source && <p className="arch-source">Source: {a.source}</p>}
            </article>
          ))}
        </div>
      ) : (
        <Empty title="No archdioceses yet" description="Add the first archdiocese to begin." icon={Landmark} />
      )}
      {editing && (
        <ArchdioceseForm
          value={editing}
          onClose={() => setEditing(null)}
          onSaved={(a) => {
            setEditing(null);
            reload();
            refresh();
            notify(editing.id ? "Archdiocese saved." : `${a.name} added.${a.admin ? " Its administrator must choose a new password at first sign-in." : ""}`);
          }}
        />
      )}
    </>
  );
}

const profileKeys = ["name", "code", "short_name", "kind", "rite", "province", "see_city", "cathedral", "head_title", "head_name", "auxiliaries", "established", "address", "phone", "email", "website", "notes"];
function ArchdioceseForm({ value, onClose, onSaved }: { value: Row; onClose: () => void; onSaved: (a: Row) => void }) {
  const [v, setV] = useState<Row>(() => Object.fromEntries(profileKeys.map((k) => [k, value[k] ?? ""])));
  const [admin, setAdmin] = useState<Row>({ name: "", email: "", password: "" });
  const [withAdmin, setWithAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const input = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <Field label={label} hint={hint}>
      <input value={v[k]} onChange={(e) => set(k, e.target.value)} {...props} />
    </Field>
  );
  return (
    <Modal title={value.id ? `Edit ${value.name}` : "Add an archdiocese"} subtitle="Archdioceses" onClose={onClose} wide>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            const body: Row = { ...v };
            if (!body.code) delete body.code;
            if (!value.id && withAdmin) body.admin = admin;
            onSaved(await send(value.id ? "/archdioceses/" + value.id : "/archdioceses", body, value.id ? "PATCH" : "POST"));
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="form-grid">
          {input("name", "Name *", { required: true, maxLength: 200, placeholder: "e.g. Archdiocese of Thrissur" })}
          {input("short_name", "Short name", { maxLength: 80, placeholder: "e.g. Thrissur" }, "Shown in the top-bar switch and lists.")}
          {input("code", "Code", { maxLength: 24, placeholder: "e.g. TCR", style: { textTransform: "uppercase" } }, "Generated when left empty.")}
          <Field label="Kind">
            <select value={v.kind} onChange={(e) => set("kind", e.target.value)}>
              {Object.entries(kindLabels).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Rite / Church sui iuris">
            <select value={v.rite} onChange={(e) => set("rite", e.target.value)}>
              {Object.entries(riteLabels).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          {input("province", "Ecclesiastical province", { maxLength: 200, placeholder: "e.g. Thrissur" })}
          {input("head_title", "Title of the head", { maxLength: 80, placeholder: "Archbishop, Bishop, Major Archbishop…" })}
          {input("head_name", "Name of the head", { maxLength: 200 })}
          {input("auxiliaries", "Auxiliary bishops / vicars", { maxLength: 500 })}
          {input("cathedral", "Cathedral", { maxLength: 200 })}
          {input("see_city", "See city", { maxLength: 120 })}
          {input("established", "Established", { maxLength: 80, placeholder: "e.g. 1887 (vicariate), 1995 (archdiocese)" })}
          {input("phone", "Phone", { maxLength: 80, type: "tel" })}
          {input("email", "Email", { maxLength: 200, type: "email" })}
          {input("website", "Website", { maxLength: 300, type: "url", placeholder: "https://" })}
        </div>
        <Field label="Address">
          <textarea rows={2} maxLength={500} value={v.address} onChange={(e) => set("address", e.target.value)} />
        </Field>
        <Field label="Notes">
          <textarea rows={2} maxLength={2000} value={v.notes} onChange={(e) => set("notes", e.target.value)} />
        </Field>
        {!value.id && (
          <fieldset className="bk-fieldset">
            <legend>First administrator</legend>
            <label className="bk-paynow">
              <input type="checkbox" checked={withAdmin} onChange={(e) => setWithAdmin(e.target.checked)} />
              <span>
                <strong>Create the archdiocese administrator now</strong>
                <small>They sign in with this temporary password and must choose their own.</small>
              </span>
            </label>
            {withAdmin && (
              <div className="form-grid">
                <Field label="Name *">
                  <input required maxLength={200} value={admin.name} onChange={(e) => setAdmin({ ...admin, name: e.target.value })} />
                </Field>
                <Field label="Email *">
                  <input required type="email" maxLength={200} value={admin.email} onChange={(e) => setAdmin({ ...admin, email: e.target.value })} />
                </Field>
                <Field label="Temporary password *" hint="At least 14 characters.">
                  <input required type="password" minLength={14} maxLength={200} autoComplete="new-password" value={admin.password} onChange={(e) => setAdmin({ ...admin, password: e.target.value })} />
                </Field>
              </div>
            )}
          </fieldset>
        )}
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            {value.id ? "Save archdiocese" : "Add archdiocese"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
