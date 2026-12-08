import React, { useEffect, useState } from "react";
import { ShieldCheck, LayoutGrid, KeyRound, ListChecks, FileStack, Users, Check, X, Plus, Copy, RotateCcw, Search, Info, Minus } from "lucide-react";
import { api, post, type Row } from "./api";
import { useApp, useData, Loading, ErrorBox, Empty, Modal, Field, Button, SectionHeading, date } from "./ui";

const roleNames: Record<string, string> = {
  admin: "Parish administrator",
  priest: "Priest",
  secretary: "Secretary",
  clerk: "Record clerk",
  archivist: "Archivist",
  auditor: "Auditor",
  unit_president: "Unit president",
  catechism_head: "Catechism head",
  catechism_teacher: "Catechism teacher",
  archdiocese_admin: "Archdiocese administrator",
  forane_admin: "Forane administrator",
  platform_admin: "Super administrator",
  overseer: "Overseer (view only)",
};
const permissionGroups: [string, string][] = [
  ["members", "Members"],
  ["registers", "Registers"],
  ["archive", "Archive"],
  ["ocr", "Digitisation"],
  ["clergy", "Clergy"],
  ["calendar", "Calendar"],
  ["catechism", "Catechism"],
  ["team", "Trustees & staff"],
  ["bookings", "Bookings & receipts"],
  ["reports", "Reports"],
  ["audit", "Audit"],
  ["users", "Staff"],
  ["tenant", "Parish settings"],
  ["organisation", "Organisation"],
];
const put = (path: string, body: unknown) => api(path, { method: "PUT", body: JSON.stringify(body) });

export function AccessControl() {
  const { session } = useApp();
  const [tab, setTab] = useState("modules");
  const { data: archdioceses } = useData(session.user.role === "platform_admin" ? "/access/archdioceses" : null);
  const [aid, setAid] = useState("");
  const archdioceseId = session.user.role === "platform_admin" ? aid || session.archdiocese?.id || archdioceses?.items?.[0]?.id || "" : session.user.archdiocese_id;
  const { data, error, loading, reload } = useData(archdioceseId ? "/access/policy?archdiocese_id=" + archdioceseId : null);
  return (
    <>
      <SectionHeading
        eyebrow="ACCESS CONTROL CENTRE"
        title="Every module. Every role. Your rules."
        description="Switch modules on or off, adjust what each role may do, publish register form fields, edit value lists and manage accounts for every church."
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
      <div className="module-tabs" role="tablist" aria-label="Access control sections">
        {[
          ["modules", "Modules", LayoutGrid],
          ["roles", "Roles & permissions", KeyRound],
          ["forms", "Register fields", FileStack],
          ["values", "Value lists", ListChecks],
          ["accounts", "Accounts & passwords", Users],
        ].map(([k, l, Icon]: any) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "selected" : ""} onClick={() => setTab(k)}>
            <Icon size={16} /> {l}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {tab === "accounts" ? (
        <Accounts />
      ) : loading && !data ? (
        <Loading />
      ) : data ? (
        tab === "modules" ? (
          <Modules data={data} reload={reload} />
        ) : tab === "roles" ? (
          <Roles data={data} reload={reload} />
        ) : tab === "forms" ? (
          <Forms archdioceseId={archdioceseId} />
        ) : (
          <ValueLists data={data} reload={reload} />
        )
      ) : null}
    </>
  );
}
function Toggle({ on, onChange, label, inherited }: { on: boolean; onChange: (v: boolean) => void; label: string; inherited?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={"toggle" + (on ? " on" : "") + (inherited ? " inherited" : "")} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}
function Modules({ data, reload }: { data: Row; reload: () => void }) {
  const { notify } = useApp();
  const [busy, setBusy] = useState("");
  const setModule = async (key: string, enabled: boolean) => {
    setBusy(key);
    try {
      await put("/access/policy", { archdiocese_id: data.archdiocese_id, modules: { ...Object.fromEntries(data.modules.map((m: Row) => [m.key, m.enabled])), [key]: enabled } });
      notify(`${data.modules.find((m: Row) => m.key === key).label} ${enabled ? "switched on" : "switched off"} for the archdiocese.`);
      reload();
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy("");
    }
  };
  const setParish = async (pid: string, key: string, value: boolean | null) => {
    try {
      await put(`/access/parishes/${pid}/modules`, { modules: { [key]: value } });
      reload();
    } catch (e: any) {
      notify(e.message);
    }
  };
  return (
    <>
      <section className="module-switch-grid">
        {data.modules.map((m: Row) => (
          <div key={m.key} className={"module-switch panel" + (m.enabled ? " on" : "")}>
            <div>
              <strong>{m.label}</strong>
              <small>{m.description}</small>
            </div>
            <Toggle on={m.enabled} label={`${m.label} for every church`} onChange={(v) => !busy && setModule(m.key, v)} />
          </div>
        ))}
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">PER PARISH</p>
            <h2>Parish overrides</h2>
            <p>Use the archdiocese setting, or switch a module on or off for one church. Click a cell to cycle: archdiocese setting → on → off.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="matrix">
            <thead>
              <tr>
                <th>PARISH</th>
                {data.modules.map((m: Row) => (
                  <th key={m.key} title={m.label}>
                    {(m.label.split(" ")[0] === "Parish" ? m.label.split(" ")[1] : m.label.split(" ")[0]).toUpperCase()}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.parishes.map((p: Row) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong>
                    <small className="block">{p.forane || "No forane"}</small>
                  </td>
                  {data.modules.map((m: Row) => {
                    const own = p.modules?.[m.key];
                    const effective = typeof own === "boolean" ? own : m.enabled;
                    return (
                      <td key={m.key}>
                        <button
                          className={"cell-state " + (typeof own === "boolean" ? (own ? "on" : "off") : "inherit") + (effective ? "" : " disabled")}
                          aria-label={`${m.label} for ${p.name}: ${typeof own === "boolean" ? (own ? "on (parish override)" : "off (parish override)") : "archdiocese setting"}`}
                          onClick={() => setParish(p.id, m.key, own === undefined ? true : own === true ? false : null)}
                        >
                          {typeof own === "boolean" ? own ? <Check size={14} /> : <X size={14} /> : effective ? <Check size={14} /> : <Minus size={14} />}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="legend muted">
          <Info size={13} /> Pale cells follow the archdiocese setting; solid cells are parish overrides.
        </p>
      </section>
    </>
  );
}
function Roles({ data, reload }: { data: Row; reload: () => void }) {
  const { notify } = useApp();
  const [role, setRole] = useState(data.roles[0].role);
  const r = data.roles.find((x: Row) => x.role === role);
  const [grants, setGrants] = useState<string[]>(r.grants);
  const [denials, setDenials] = useState<string[]>(r.denials);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const x = data.roles.find((y: Row) => y.role === role);
    setGrants(x.grants);
    setDenials(x.denials);
  }, [role, data]);
  const state = (p: string) => (denials.includes(p) ? "denied" : grants.includes(p) ? "granted" : r.defaults.includes(p) ? "default" : "none");
  const cycle = (p: string) => {
    const s = state(p);
    if (r.defaults.includes(p)) {
      setDenials((d) => (s === "denied" ? d.filter((x) => x !== p) : [...d, p]));
    } else {
      if (s === "none") setGrants((g) => [...g, p]);
      else if (s === "granted") {
        setGrants((g) => g.filter((x) => x !== p));
        setDenials((d) => [...d, p]);
      } else setDenials((d) => d.filter((x) => x !== p));
    }
  };
  const community = ["unit_president", "catechism_head", "catechism_teacher"].includes(role);
  return (
    <div className="roles-layout">
      <nav className="role-list panel" aria-label="Roles">
        {data.roles.map((x: Row) => (
          <button key={x.role} className={x.role === role ? "selected" : ""} onClick={() => setRole(x.role)}>
            <strong>{roleNames[x.role]}</strong>
            <small>
              {x.defaults.length} default
              {x.grants.length ? ` · +${x.grants.length}` : ""}
              {x.denials.length ? ` · −${x.denials.length}` : ""}
            </small>
          </button>
        ))}
      </nav>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{roleNames[role]}</h2>
            <p>Click a permission to grant or remove it for this role in every church of the archdiocese.</p>
          </div>
          <Button
            className="primary"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await put("/access/policy", {
                  archdiocese_id: data.archdiocese_id,
                  role_grants: { ...Object.fromEntries(data.roles.map((x: Row) => [x.role, x.grants])), [role]: grants },
                  role_denials: { ...Object.fromEntries(data.roles.map((x: Row) => [x.role, x.denials])), [role]: denials },
                });
                notify(`Permissions for ${roleNames[role]} saved. They apply from each person’s next action.`);
                reload();
              } catch (e: any) {
                notify(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Check size={16} /> Save role
          </Button>
        </div>
        {community && (
          <div className="notice panel-notice">
            <ShieldCheck size={18} />
            <p>Sacramental, archive, audit and administration rights can never be given to this community role, even if granted here. Sacraments are recorded only by the parish authority.</p>
          </div>
        )}
        <div className="perm-groups">
          {permissionGroups.map(([prefix, label]) => {
            const perms = data.permissions.filter((p: string) => p.startsWith(prefix + "."));
            if (!perms.length) return null;
            return (
              <div key={prefix} className="perm-group">
                <h3>{label}</h3>
                <div className="perm-chips">
                  {perms.map((p: string) => {
                    const s = state(p);
                    return (
                      <button key={p} className={"perm-chip " + s} aria-pressed={s === "default" || s === "granted"} onClick={() => cycle(p)} title={s}>
                        {s === "denied" ? <X size={13} /> : s === "none" ? <Plus size={13} /> : <Check size={13} />}
                        {p.split(".")[1].replaceAll("_", " ")}
                        {s === "granted" && <em>added</em>}
                        {s === "denied" && <em>removed</em>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
function ValueLists({ data, reload }: { data: Row; reload: () => void }) {
  const { notify } = useApp();
  const [lists, setLists] = useState<Record<string, string[]>>(Object.fromEntries(data.value_lists.map((l: Row) => [l.key, l.values])));
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="value-list-grid">
        {data.value_lists.map((l: Row) => (
          <section key={l.key} className="panel value-list">
            <div className="panel-heading">
              <div>
                <h2>{l.label}</h2>
                <p>{l.description}</p>
              </div>
              <button className="icon-button" aria-label={"Restore defaults for " + l.label} title="Restore defaults" onClick={() => setLists((x) => ({ ...x, [l.key]: l.defaults }))}>
                <RotateCcw size={15} />
              </button>
            </div>
            <div className="value-chips">
              {lists[l.key].map((v) => (
                <span key={v} className="value-chip">
                  {v}
                  <button aria-label={`Remove ${v}`} onClick={() => setLists((x) => ({ ...x, [l.key]: x[l.key].filter((y) => y !== v) }))}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                const v = (draft[l.key] || "").trim();
                if (v && !lists[l.key].includes(v)) setLists((x) => ({ ...x, [l.key]: [...x[l.key], v] }));
                setDraft((d) => ({ ...d, [l.key]: "" }));
              }}
            >
              <input aria-label={"Add a value to " + l.label} placeholder="Add a value" maxLength={80} value={draft[l.key] || ""} onChange={(e) => setDraft((d) => ({ ...d, [l.key]: e.target.value }))} />
              <Button className="secondary small">
                <Plus size={14} /> Add
              </Button>
            </form>
          </section>
        ))}
      </div>
      <Button
        className="primary"
        busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await put("/access/policy", { archdiocese_id: data.archdiocese_id, value_lists: lists });
            notify("Value lists saved for every church.");
            reload();
          } catch (e: any) {
            notify(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Check size={16} /> Save value lists
      </Button>
    </>
  );
}
function Forms({ archdioceseId }: { archdioceseId: string }) {
  const { data, error, loading, reload } = useData("/access/forms?archdiocese_id=" + archdioceseId);
  const [edit, setEdit] = useState<Row | null>(null);
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Register form fields</h2>
          <p>Publish a register form to {data ? data.parish_count : "all"} churches at once. Each publish creates a new version; existing entries keep the version they were recorded with.</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : (
        <div className="form-cards">
          {data?.items.map((f: Row) => (
            <div key={f.kind} className="form-card">
              <div>
                <strong>{f.label}</strong>
                <small>
                  Version {f.version} · {f.fields.length} extra fields · in {f.parishes} of {data.parish_count} churches
                </small>
                <div className="value-chips">
                  {f.fields.map((x: Row) => (
                    <span key={x.key} className="value-chip static">
                      {x.label}
                      {x.required ? " *" : ""}
                    </span>
                  ))}
                </div>
              </div>
              <Button className="secondary small" onClick={() => setEdit({ ...f, fields: f.fields.map((x: Row) => ({ ...x })) })}>
                Edit & publish
              </Button>
            </div>
          ))}
        </div>
      )}
      {edit && (
        <FormEditor
          archdioceseId={archdioceseId}
          form={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            reload();
          }}
        />
      )}
    </section>
  );
}
function FormEditor({ archdioceseId, form, onClose, onSaved }: { archdioceseId: string; form: Row; onClose: () => void; onSaved: () => void }) {
  const [label, setLabel] = useState(form.label);
  const [fields, setFields] = useState<Row[]>(form.fields);
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const { notify } = useApp();
  const set = (i: number, k: string, v: unknown) => setFields((f) => f.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <Modal title={"Publish: " + form.label} subtitle="Core fields (name, date, place, officiant, source) are always present; these are the extra fields." onClose={onClose} wide>
      <div className="modal-body">
        <ErrorBox error={err} />
        <Field label="Register label">
          <input value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <div className="member-rows">
          {fields.map((f, i) => (
            <div key={i} className="form-field-row">
              <Field label="Field key">
                <input value={f.key} pattern="[a-z][a-z0-9_]*" onChange={(e) => set(i, "key", e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} />
              </Field>
              <Field label="Label">
                <input value={f.label} onChange={(e) => set(i, "label", e.target.value)} />
              </Field>
              <Field label="Type">
                <select value={f.type || "text"} onChange={(e) => set(i, "type", e.target.value)}>
                  <option value="text">Text</option>
                  <option value="date">Date</option>
                  <option value="number">Number</option>
                </select>
              </Field>
              <label className="inline-check">
                <input type="checkbox" checked={Boolean(f.required)} onChange={(e) => set(i, "required", e.target.checked)} /> Required
              </label>
              <button className="icon-button" aria-label={"Remove field " + f.label} onClick={() => setFields((x) => x.filter((_, j) => j !== i))}>
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
        <Button className="secondary small" onClick={() => setFields((f) => [...f, { key: "new_field_" + (f.length + 1), label: "New field", type: "text", required: false }])}>
          <Plus size={14} /> Add field
        </Button>
      </div>
      <div className="modal-actions">
        <Button className="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          className="primary"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            setErr("");
            try {
              const r = await post("/access/forms/publish", { archdiocese_id: archdioceseId, kind: form.kind, label, fields });
              notify(`Published to ${r.published} churches as a new version.`);
              onSaved();
            } catch (e: any) {
              setErr(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <FileStack size={16} /> Publish to all churches
        </Button>
      </div>
    </Modal>
  );
}
function Accounts() {
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const { data, error, loading, reload } = useData(`/access/accounts?q=${encodeURIComponent(q)}&role=${role}`);
  const [temp, setTemp] = useState<Row | null>(null);
  const [confirm, setConfirm] = useState<Row | null>(null);
  const { notify } = useApp();
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Accounts & passwords</h2>
          <p>Reset a forgotten password with a one-time temporary password, or activate and deactivate accounts.</p>
        </div>
      </div>
      <div className="list-toolbar">
        <div className="input-icon">
          <Search size={17} />
          <input aria-label="Search accounts" placeholder="Name, email or parish" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {data?.items?.length >= 300 && <small className="muted">Showing the first 300 accounts – search to narrow the list.</small>}
        <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          {Object.entries(roleNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : data?.items.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>PERSON</th>
                <th>ROLE</th>
                <th>CHURCH</th>
                <th>STATUS</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((u: Row) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <small className="block">{u.email}</small>
                  </td>
                  <td>{roleNames[u.role] || u.role}</td>
                  <td>
                    {u.parish || (u.forane ? u.forane : "Archdiocese office")}
                    {u.parish && u.forane && <small className="block">{u.forane}</small>}
                  </td>
                  <td>
                    <span className={"badge " + (u.active ? "approved" : "draft")}>{u.active ? "Active" : "Inactive"}</span>
                    {u.must_change_password && <small className="block">Must change password</small>}
                    {u.last_session && <small className="block">Last sign-in {date(u.last_session)}</small>}
                  </td>
                  <td className="row-actions">
                    <Button className="secondary small" onClick={() => setConfirm(u)}>
                      <KeyRound size={14} /> Reset password
                    </Button>
                    <button
                      className="text-button"
                      onClick={async () => {
                        try {
                          await post(`/access/accounts/${u.id}/status`, { active: !u.active });
                          notify(`${u.name} ${u.active ? "deactivated" : "activated"}.`);
                          reload();
                        } catch (e: any) {
                          notify(e.message);
                        }
                      }}
                    >
                      {u.active ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No accounts found" description="Adjust the search or role filter." icon={Users} />
      )}
      {confirm && (
        <Modal title={"Reset password for " + confirm.name} subtitle={confirm.email} onClose={() => setConfirm(null)}>
          <div className="modal-body">
            <p>A temporary password will be created and shown once. {confirm.name} is signed out everywhere and must choose a new password at the next sign-in.</p>
          </div>
          <div className="modal-actions">
            <Button className="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              className="primary"
              onClick={async () => {
                try {
                  const r = await post(`/access/accounts/${confirm.id}/reset-password`, {});
                  setTemp({ ...r, user: confirm });
                  setConfirm(null);
                  reload();
                } catch (e: any) {
                  notify(e.message);
                }
              }}
            >
              <KeyRound size={16} /> Create temporary password
            </Button>
          </div>
        </Modal>
      )}
      {temp && (
        <Modal title="Temporary password created" subtitle={temp.user.email} onClose={() => setTemp(null)}>
          <div className="modal-body">
            <div className="temp-password">
              <code>{temp.password}</code>
              <Button
                className="secondary small"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(temp.password);
                    notify("Temporary password copied.");
                  } catch {
                    notify("Copy is not available; select the password instead.");
                  }
                }}
              >
                <Copy size={14} /> Copy
              </Button>
            </div>
            <p className="muted">{temp.message}</p>
            <div className="notice">
              <ShieldCheck size={18} />
              <p>This password is not stored or shown again. Share it in person or by phone, not by email.</p>
            </div>
          </div>
          <div className="modal-actions">
            <Button className="primary" onClick={() => setTemp(null)}>
              Done
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
