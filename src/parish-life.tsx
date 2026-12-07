import React, { useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  MapPin,
  Phone,
  Mail,
  Pencil,
  Trash2,
  Church,
  Users,
  House,
  Check,
  Info,
  Sparkles,
  UserPlus,
  X,
  ShieldCheck,
  Languages,
} from "lucide-react";
import { api, post, patch, type Row } from "./api";
import {
  useApp,
  useData,
  Loading,
  ErrorBox,
  Empty,
  Modal,
  Field,
  Button,
  Badge,
  SectionHeading,
  ProfilePhoto,
  Avatar,
  clergyRoleLabels,
  fmt,
  date,
  ageFrom,
  CountUp,
} from "./ui";
import {
  expandEvents,
  liturgicalFeasts,
  kindLabels,
  addDays,
  iso,
  weekday,
  formatTime,
  weekdayNames,
  type CalendarEvent,
} from "../shared/calendar";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const longDate = (d: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(new Date(d + "T00:00:00"));
const shortDay = (d: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(new Date(d + "T00:00:00"));
type Item = {
  key: string;
  date: string;
  title: string;
  kind: string;
  time?: string | null;
  endTime?: string | null;
  location?: string;
  language?: string;
  officiant?: string;
  note?: string;
  rank?: string;
  event?: Row;
};
/** Merges parish events with the liturgical calendar for a date range. */
function useCalendarItems(from: string, to: string) {
  const { data, error, loading, reload } = useData(`/calendar?from=${from}&to=${to}`);
  const items = useMemo(() => {
    if (!data) return [] as Item[];
    const parish: Item[] = expandEvents(data.items as CalendarEvent[], from, to).map((o) => ({
      key: o.event.id + o.date,
      date: o.date,
      title: o.event.title,
      kind: o.event.kind,
      time: o.event.start_time as string,
      endTime: o.event.end_time as string,
      location: o.event.location as string,
      language: o.event.language as string,
      officiant: o.event.officiant_display as string,
      note: o.event.description as string,
      event: o.event,
    }));
    const liturgical: Item[] = [];
    if (data.general_calendar)
      for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
        for (const f of liturgicalFeasts(y))
          if (f.date >= from && f.date <= to)
            liturgical.push({ key: "lit" + f.date + f.title, date: f.date, title: f.title, kind: "liturgical", rank: f.rank, note: f.note });
    return [...liturgical, ...parish].sort(
      (a, b) => a.date.localeCompare(b.date) || (a.kind === "liturgical" ? -1 : 0) - (b.kind === "liturgical" ? -1 : 0) || String(a.time || "").localeCompare(String(b.time || "")),
    );
  }, [data, from, to]);
  return { items, data, error, loading, reload };
}

/** Dashboard widget: today's Masses and what is coming up in the parish. */
export function CalendarWidget({ days = 21 }: { days?: number }) {
  const { navigate } = useApp();
  const t = today();
  const { items, loading, error } = useCalendarItems(t, addDays(t, days));
  const masses = items.filter((i) => i.date === t && i.kind === "mass");
  const upcoming = items.filter((i) => i.kind !== "mass").slice(0, 7);
  return (
    <section className="panel calendar-widget" aria-label="Parish calendar">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">PARISH CALENDAR</p>
          <h2>Feasts & celebrations</h2>
        </div>
        <button className="text-button" onClick={() => navigate("Parish calendar")}>
          Open calendar <ChevronRight size={15} />
        </button>
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <>
          <div className="today-masses">
            <span className="today-label">
              <Clock size={15} /> Today’s Holy Mass
            </span>
            {masses.length ? (
              <div className="mass-chips">
                {masses.map((m) => (
                  <span key={m.key} className="mass-chip" title={[m.language, m.officiant].filter(Boolean).join(" · ")}>
                    <strong>{formatTime(m.time)}</strong>
                    {m.language && <small>{m.language}</small>}
                  </span>
                ))}
              </div>
            ) : (
              <small>No Mass timings recorded for today.</small>
            )}
          </div>
          {upcoming.length ? (
            <ul className="upcoming-list">
              {upcoming.map((i) => (
                <li key={i.key} className={"upcoming-item kind-" + i.kind}>
                  <span className="upcoming-date">
                    <strong>{new Date(i.date + "T00:00:00").getDate()}</strong>
                    <small>{new Intl.DateTimeFormat("en-IN", { month: "short" }).format(new Date(i.date + "T00:00:00"))}</small>
                  </span>
                  <span>
                    <strong>{i.title}</strong>
                    <small>
                      {i.kind === "liturgical" ? (i.rank === "solemnity" ? "Solemnity" : i.rank === "feast" ? "Feast" : i.rank === "season" ? "Liturgical season" : "Memorial") : kindLabels[i.kind]}
                      {i.time ? " · " + formatTime(i.time) : ""}
                      {i.date === t ? " · Today" : ""}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing scheduled in the next {days} days.</p>
          )}
        </>
      )}
    </section>
  );
}

const kindFilters = [
  ["liturgical", "Liturgical feasts"],
  ["feast", "Parish feasts"],
  ["mass", "Mass timings"],
  ["important_day", "Important days"],
  ["celebration", "Celebrations"],
  ["function", "Functions"],
  ["meeting", "Meetings"],
  ["other", "Other"],
];
export function ParishCalendar() {
  const { notify } = useApp();
  const [cursor, setCursor] = useState(() => today().slice(0, 7) + "-01");
  const [view, setView] = useState<"month" | "agenda" | "masses">("month");
  const [hidden, setHidden] = useState<string[]>([]);
  const [selected, setSelected] = useState(today());
  const [editing, setEditing] = useState<Row | null>(null);
  const [detail, setDetail] = useState<Item | null>(null);
  const first = cursor;
  const monthEnd = iso(new Date(Date.UTC(Number(cursor.slice(0, 4)), Number(cursor.slice(5, 7)), 0)));
  const gridStart = addDays(first, -weekday(first));
  const gridEnd = addDays(monthEnd, 6 - weekday(monthEnd));
  const range = view === "agenda" ? [first, addDays(first, 89)] : [gridStart, gridEnd];
  const { items, data, error, loading, reload } = useCalendarItems(range[0], range[1]);
  const visible = items.filter((i) => !hidden.includes(i.kind));
  const byDay = useMemo(() => {
    const m: Record<string, Item[]> = {};
    for (const i of visible) (m[i.date] ||= []).push(i);
    return m;
  }, [visible]);
  const canManage = Boolean(data?.can_manage);
  const shift = (n: number) => {
    const d = new Date(cursor + "T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + n);
    setCursor(iso(d).slice(0, 7) + "-01");
  };
  const title = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(new Date(cursor + "T00:00:00"));
  const masses = (data?.items || []).filter((e: Row) => e.kind === "mass" && e.recurrence === "weekly");
  return (
    <>
      <SectionHeading
        eyebrow="PARISH LIFE"
        title="Parish calendar"
        description="Feasts, Holy Mass timings, important days and parish celebrations in one place."
        action={
          canManage && (
            <Button className="primary" onClick={() => setEditing({ kind: "celebration", starts_on: selected, recurrence: "none" })}>
              <Plus size={17} /> Add to calendar
            </Button>
          )
        }
      />
      <ErrorBox error={error} />
      <div className="calendar-toolbar panel">
        <div className="calendar-nav">
          <button className="icon-button" aria-label="Previous month" onClick={() => shift(-1)}>
            <ChevronLeft size={18} />
          </button>
          <h2>{title}</h2>
          <button className="icon-button" aria-label="Next month" onClick={() => shift(1)}>
            <ChevronRight size={18} />
          </button>
          <button
            className="button secondary small"
            onClick={() => {
              setCursor(today().slice(0, 7) + "-01");
              setSelected(today());
            }}
          >
            Today
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Calendar view">
          {(
            [
              ["month", "Month"],
              ["agenda", "Agenda"],
              ["masses", "Mass timings"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={view === k ? "selected" : ""} aria-pressed={view === k} onClick={() => setView(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="kind-filters" role="group" aria-label="Show calendar categories">
        {kindFilters.map(([k, l]) => (
          <button
            key={k}
            className={"kind-filter kind-" + k + (hidden.includes(k) ? " off" : "")}
            aria-pressed={!hidden.includes(k)}
            onClick={() => setHidden((h) => (h.includes(k) ? h.filter((x) => x !== k) : [...h, k]))}
          >
            <span className="dot" /> {l}
          </button>
        ))}
        {canManage && (
          <label className="inline-check">
            <input
              type="checkbox"
              checked={data?.general_calendar !== false}
              onChange={async (e) => {
                try {
                  await patch("/calendar/settings", { general_calendar: e.target.checked });
                  notify(e.target.checked ? "General Roman Calendar shown." : "General Roman Calendar hidden for this parish.");
                  reload();
                } catch (err: any) {
                  notify(err.message);
                }
              }}
            />
            Show the General Roman Calendar
          </label>
        )}
      </div>
      {loading && !data ? (
        <Loading />
      ) : view === "month" ? (
        <div className="calendar-layout">
          <section className="panel month-grid" aria-label={title}>
            {weekdayNames.map((w) => (
              <div key={w} className="month-weekday" aria-hidden="true">
                <span className="full">{w.slice(0, 3)}</span>
                <span className="short">{w[0]}</span>
              </div>
            ))}
            {Array.from({ length: Math.round((new Date(gridEnd).getTime() - new Date(gridStart).getTime()) / 86400000) + 1 }, (_, i) => addDays(gridStart, i)).map((d) => {
              const list = byDay[d] || [];
              // Daily Mass timings are summarised; feasts and events get the chips.
              const masses = list.filter((i) => i.kind === "mass");
              const chips = list.filter((i) => i.kind !== "mass");
              return (
                <button
                  key={d}
                  className={
                    "month-day" +
                    (d.slice(0, 7) !== cursor.slice(0, 7) ? " outside" : "") +
                    (d === today() ? " today" : "") +
                    (d === selected ? " selected" : "")
                  }
                  aria-label={`${longDate(d)}: ${list.length} items`}
                  onClick={() => setSelected(d)}
                >
                  <span className="day-number">{Number(d.slice(8))}</span>
                  <span className="day-items">
                    {chips.slice(0, 3).map((i) => (
                      <span key={i.key} className={"day-chip kind-" + i.kind}>
                        {i.time ? formatTime(i.time).replace(":00", "") + " " : ""}
                        {i.title}
                      </span>
                    ))}
                    {chips.length > 3 && <span className="day-more">+{chips.length - 3} more</span>}
                    {masses.length > 0 && (
                      <span className="day-mass-line kind-mass">
                        {masses.length === 1 ? "Mass " + formatTime(masses[0].time) : `${masses.length} Masses`}
                      </span>
                    )}
                  </span>
                  {list.length > 0 && <span className="day-dots" aria-hidden="true">{list.slice(0, 4).map((i) => <i key={i.key} className={"kind-" + i.kind} />)}</span>}
                </button>
              );
            })}
          </section>
          <aside className="panel day-panel" aria-live="polite">
            <p className="eyebrow">{selected === today() ? "TODAY" : "SELECTED DAY"}</p>
            <h2>{longDate(selected)}</h2>
            <DayList items={byDay[selected] || []} onOpen={setDetail} />
            {canManage && (
              <Button className="secondary full" onClick={() => setEditing({ kind: "celebration", starts_on: selected, recurrence: "none" })}>
                <Plus size={16} /> Add on this day
              </Button>
            )}
          </aside>
        </div>
      ) : view === "agenda" ? (
        <section className="panel agenda">
          {Object.keys(byDay).length ? (
            Object.entries(byDay)
              .filter(([d]) => d >= first)
              .map(([d, list]) => (
                <div key={d} className={"agenda-day" + (d === today() ? " today" : "")}>
                  <div className="agenda-date">
                    <strong>{Number(d.slice(8))}</strong>
                    <span>{new Intl.DateTimeFormat("en-IN", { weekday: "short", month: "short" }).format(new Date(d + "T00:00:00"))}</span>
                  </div>
                  <DayList items={list} onOpen={setDetail} />
                </div>
              ))
          ) : (
            <Empty title="Nothing scheduled" description="No calendar items in the next three months." icon={CalendarDays} />
          )}
        </section>
      ) : (
        <section className="mass-board">
          {weekdayNames.map((w, idx) => {
            const list = masses
              .filter((m: Row) => (m.weekdays?.length ? m.weekdays : [weekday(m.starts_on)]).includes(idx))
              .sort((a: Row, b: Row) => String(a.start_time).localeCompare(String(b.start_time)));
            return (
              <div key={w} className={"panel mass-day" + (weekday(today()) === idx ? " today" : "")}>
                <h3>{w}</h3>
                {list.length ? (
                  list.map((m: Row) => (
                    <button key={m.id} className="mass-row" onClick={() => setDetail({ key: m.id, date: today(), title: m.title, kind: "mass", time: m.start_time, location: m.location, language: m.language, officiant: m.officiant_display, note: m.description, event: m })}>
                      <strong>{formatTime(m.start_time) || "Time not set"}</strong>
                      <span>
                        {m.title}
                        <small>{[m.language, m.location].filter(Boolean).join(" · ")}</small>
                      </span>
                    </button>
                  ))
                ) : (
                  <small className="muted">No regular Mass</small>
                )}
              </div>
            );
          })}
          {canManage && (
            <Button className="secondary" onClick={() => setEditing({ kind: "mass", starts_on: today(), recurrence: "weekly", weekdays: [0], title: "Holy Mass" })}>
              <Plus size={16} /> Add a Mass timing
            </Button>
          )}
        </section>
      )}
      {detail && (
        <Modal title={detail.title} subtitle={detail.kind === "liturgical" ? "General Roman Calendar" : kindLabels[detail.kind]} onClose={() => setDetail(null)}>
          <div className="modal-body">
            <dl className="detail-grid">
              <div>
                <dt>Date</dt>
                <dd>{longDate(detail.date)}</dd>
              </div>
              {detail.time && (
                <div>
                  <dt>Time</dt>
                  <dd>
                    {formatTime(detail.time)}
                    {detail.endTime ? " – " + formatTime(detail.endTime) : ""}
                  </dd>
                </div>
              )}
              {detail.event?.recurrence && detail.event.recurrence !== "none" && (
                <div>
                  <dt>Repeats</dt>
                  <dd>
                    {detail.event.recurrence === "weekly"
                      ? "Every " + (detail.event.weekdays || []).map((d: number) => weekdayNames[d]).join(", ")
                      : detail.event.recurrence}
                    {detail.event.repeat_until ? " until " + date(detail.event.repeat_until) : ""}
                  </dd>
                </div>
              )}
              {detail.location && (
                <div>
                  <dt>Place</dt>
                  <dd>{detail.location}</dd>
                </div>
              )}
              {detail.language && (
                <div>
                  <dt>Language / rite</dt>
                  <dd>{detail.language}</dd>
                </div>
              )}
              {detail.officiant && (
                <div>
                  <dt>Celebrant / officiant</dt>
                  <dd>{detail.officiant}</dd>
                </div>
              )}
            </dl>
            {detail.note && <p className="detail-note">{detail.note}</p>}
            {detail.kind === "liturgical" && (
              <div className="notice">
                <Info size={18} />
                <p>Dates follow the General Roman Calendar. Your diocese may transfer some celebrations; parish staff can hide this calendar and add approved local dates.</p>
              </div>
            )}
          </div>
          {canManage && detail.event && (
            <div className="modal-actions">
              <Button
                className="secondary danger"
                onClick={async () => {
                  if (!confirm("Remove this item from the parish calendar?")) return;
                  try {
                    await api("/calendar/" + detail.event!.id, { method: "DELETE" });
                    notify("Removed from the calendar.");
                    setDetail(null);
                    reload();
                  } catch (err: any) {
                    notify(err.message);
                  }
                }}
              >
                <Trash2 size={16} /> Delete
              </Button>
              <Button
                className="primary"
                onClick={() => {
                  setEditing(detail.event!);
                  setDetail(null);
                }}
              >
                <Pencil size={16} /> Edit
              </Button>
            </div>
          )}
        </Modal>
      )}
      {editing && (
        <EventForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
            notify("Parish calendar updated.");
          }}
        />
      )}
    </>
  );
}
function DayList({ items, onOpen }: { items: Item[]; onOpen: (i: Item) => void }) {
  if (!items.length) return <p className="muted day-empty">Nothing scheduled.</p>;
  return (
    <ul className="day-list">
      {items.map((i) => (
        <li key={i.key}>
          <button className={"day-entry kind-" + i.kind} onClick={() => onOpen(i)}>
            <span className="day-entry-time">{i.time ? formatTime(i.time) : i.kind === "liturgical" ? "✦" : "All day"}</span>
            <span>
              <strong>{i.title}</strong>
              <small>
                {i.kind === "liturgical" ? (i.rank === "solemnity" ? "Solemnity" : i.rank === "feast" ? "Feast" : i.rank === "season" ? "Season" : "Memorial") : kindLabels[i.kind]}
                {i.language ? " · " + i.language : ""}
                {i.officiant ? " · " + i.officiant : ""}
              </small>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
function EventForm({ initial, onClose, onSaved }: { initial: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>({ weekdays: [], ...initial });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { data: clergy } = useData("/clergy?status=current");
  const { session } = useApp();
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  return (
    <Modal title={initial.id ? "Edit calendar item" : "Add to the parish calendar"} subtitle="Feasts, Mass timings, important days, celebrations and functions." onClose={onClose} wide>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const body = {
              kind: v.kind,
              title: v.title,
              description: v.description || "",
              starts_on: v.starts_on,
              ends_on: v.ends_on || null,
              start_time: v.start_time || null,
              end_time: v.end_time || null,
              recurrence: v.recurrence || "none",
              weekdays: v.weekdays || [],
              repeat_until: v.repeat_until || null,
              location: v.location || "",
              language: v.language || "",
              officiant_id: v.officiant_id || null,
              officiant_name: v.officiant_name || "",
            };
            if (initial.id) await patch("/calendar/" + initial.id, body);
            else await post("/calendar", body);
            onSaved();
          } catch (err: any) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="modal-body">
          <ErrorBox error={error} />
          <div className="form-grid">
            <Field label="Category *">
              <select
                value={v.kind}
                onChange={(e) => {
                  const kind = e.target.value;
                  setV((x) => ({ ...x, kind, recurrence: kind === "mass" ? "weekly" : kind === "feast" ? "yearly" : x.recurrence }));
                }}
              >
                {Object.entries(kindLabels).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Title *">
              <input required maxLength={200} value={v.title || ""} onChange={(e) => set("title", e.target.value)} placeholder={v.kind === "mass" ? "Holy Mass" : "Parish feast of St Mary"} />
            </Field>
            <Field label={v.recurrence === "none" ? "Date *" : "Starts from *"}>
              <input type="date" required value={v.starts_on || ""} onChange={(e) => set("starts_on", e.target.value)} />
            </Field>
            {v.recurrence === "none" && (
              <Field label="Ends on" hint="For celebrations lasting several days.">
                <input type="date" min={v.starts_on} value={v.ends_on || ""} onChange={(e) => set("ends_on", e.target.value)} />
              </Field>
            )}
            <Field label="Start time">
              <input type="time" value={v.start_time || ""} onChange={(e) => set("start_time", e.target.value)} />
            </Field>
            <Field label="End time">
              <input type="time" value={v.end_time || ""} onChange={(e) => set("end_time", e.target.value)} />
            </Field>
            <Field label="Repeats">
              <select value={v.recurrence || "none"} onChange={(e) => set("recurrence", e.target.value)}>
                <option value="none">Does not repeat</option>
                <option value="daily">Every day</option>
                <option value="weekly">Every week</option>
                <option value="monthly">Every month (same date)</option>
                <option value="yearly">Every year (same date)</option>
              </select>
            </Field>
            {v.recurrence !== "none" && (
              <Field label="Repeat until" hint="Leave blank to continue indefinitely.">
                <input type="date" min={v.starts_on} value={v.repeat_until || ""} onChange={(e) => set("repeat_until", e.target.value)} />
              </Field>
            )}
          </div>
          {v.recurrence === "weekly" && (
            <fieldset className="weekday-picker">
              <legend>On these days</legend>
              {weekdayNames.map((w, i) => (
                <label key={w} className={(v.weekdays || []).includes(i) ? "on" : ""}>
                  <input
                    type="checkbox"
                    checked={(v.weekdays || []).includes(i)}
                    onChange={(e) => set("weekdays", e.target.checked ? [...(v.weekdays || []), i].sort() : (v.weekdays || []).filter((d: number) => d !== i))}
                  />
                  {w.slice(0, 3)}
                </label>
              ))}
            </fieldset>
          )}
          <div className="form-grid">
            <Field label="Place">
              <input value={v.location || ""} onChange={(e) => set("location", e.target.value)} placeholder="Parish church, grotto, hall…" />
            </Field>
            <Field label="Language / rite">
              <input list="calendar-languages" value={v.language || ""} onChange={(e) => set("language", e.target.value)} placeholder="Malayalam, English, Syro-Malabar…" />
              <datalist id="calendar-languages">
                {(session.value_lists?.calendar_languages || []).map((t: string) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </Field>
            <Field label="Celebrant / officiant">
              <select value={v.officiant_id || ""} onChange={(e) => set("officiant_id", e.target.value || null)}>
                <option value="">Not assigned / other</option>
                {clergy?.items.map((c: Row) => (
                  <option key={c.id} value={c.id}>
                    {c.title} {c.name} · {clergyRoleLabels[c.role]}
                  </option>
                ))}
              </select>
            </Field>
            {!v.officiant_id && (
              <Field label="Officiant name (if not listed)">
                <input value={v.officiant_name || ""} onChange={(e) => set("officiant_name", e.target.value)} placeholder="Visiting celebrant" />
              </Field>
            )}
          </div>
          <Field label="Notes">
            <textarea rows={3} value={v.description || ""} onChange={(e) => set("description", e.target.value)} />
          </Field>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} className="primary">
            <Check size={17} /> Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- Parish clergy ----------------
export function ParishClergy() {
  const { can, session } = useApp();
  const { data, error, loading, reload } = useData("/clergy");
  const [editing, setEditing] = useState<Row | null>(null);
  const [viewing, setViewing] = useState<Row | null>(null);
  const manage = can("clergy.manage");
  const items: Row[] = data?.items || [];
  const current = items.filter((c) => c.status === "current");
  const former = items.filter((c) => c.status === "former");
  const head = current.find((c) => c.role === "parish_priest") || current.find((c) => c.role === "priest_in_charge");
  return (
    <>
      <SectionHeading
        eyebrow="PARISH CLERGY"
        title="Our priests & clergy"
        description={`The parish priest, priest in charge, vicars and every priest serving ${session.tenant?.name || "the parish"}.`}
        action={
          manage && (
            <Button className="primary" onClick={() => setEditing({ role: "assistant_vicar", title: "Rev. Fr.", status: "current" })}>
              <Plus size={17} /> Add clergy
            </Button>
          )
        }
      />
      <ErrorBox error={error} />
      {loading ? (
        <Loading />
      ) : !items.length ? (
        <Empty
          title="No clergy recorded yet"
          description="Record the parish priest and every priest serving the parish so they can be chosen as officiants."
          icon={Church}
          action={manage && <Button className="primary" onClick={() => setEditing({ role: "parish_priest", title: "Rev. Fr.", status: "current" })}>Add the parish priest</Button>}
        />
      ) : (
        <>
          {head && (
            <section className="clergy-hero">
              <ProfilePhoto path={`/clergy/${head.id}/photo`} name={head.name} version={head.photo_version} size={112} />
              <div>
                <span className="hero-kicker">{clergyRoleLabels[head.role].toUpperCase()}</span>
                <h2>
                  {head.title} {head.name}
                </h2>
                <p>
                  Serving since {head.start_date ? date(head.start_date) : "date not recorded"}
                  {head.congregation ? " · " + head.congregation : ""}
                  {head.registry_id ? " · Appointed by the archdiocese" : ""}
                </p>
                <div className="contact-row">
                  {head.phone && (
                    <a href={"tel:" + head.phone}>
                      <Phone size={15} /> {head.phone}
                    </a>
                  )}
                  {head.email && (
                    <a href={"mailto:" + head.email}>
                      <Mail size={15} /> {head.email}
                    </a>
                  )}
                </div>
              </div>
              <div className="button-group">
                <Button className="secondary" onClick={() => setViewing(head)}>
                  Details
                </Button>
                {manage && (
                  <Button className="secondary" onClick={() => setEditing(head)}>
                    <Pencil size={16} /> Edit
                  </Button>
                )}
              </div>
            </section>
          )}
          <div className="clergy-grid">
            {current
              .filter((c) => c !== head)
              .map((c) => (
                <article
                  key={c.id}
                  className="clergy-card panel"
                  tabIndex={0}
                  aria-label={"View details for " + c.name}
                  onClick={() => setViewing(c)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setViewing(c);
                  }}
                >
                  <Avatar path={`/clergy/${c.id}/photo`} name={c.name} version={c.photo_version} size={64} />
                  <div className="clergy-card-body">
                    <span className={"role-pill role-" + c.role}>{clergyRoleLabels[c.role]}</span>
                    {c.registry_id && <span className="appointed-pill">Appointed by the archdiocese</span>}
                    <h3>
                      {c.title} {c.name}
                    </h3>
                    <p>Since {c.start_date ? date(c.start_date) : "—"}</p>
                    {c.languages && (
                      <p>
                        <Languages size={13} /> {c.languages}
                      </p>
                    )}
                    <div className="contact-row">
                      {c.phone && (
                        <a href={"tel:" + c.phone} aria-label={"Call " + c.name}>
                          <Phone size={14} /> {c.phone}
                        </a>
                      )}
                    </div>
                    {c.ceremonies !== null && c.ceremonies !== undefined && <small>{fmt(c.ceremonies)} register ceremonies as officiant</small>}
                  </div>
                  {manage && (
                    <button
                      className="icon-button"
                      aria-label={"Edit " + c.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing(c);
                      }}
                    >
                      <Pencil size={16} />
                    </button>
                  )}
                </article>
              ))}
          </div>
          {former.length > 0 && (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>Former parish clergy</h2>
                  <p>A lasting record of every priest who served the parish.</p>
                </div>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>NAME</th>
                      <th>ROLE</th>
                      <th>PERIOD OF SERVICE</th>
                      <th>
                        <span className="sr-only">Edit</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {former.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <span className="person-cell static">
                            <Avatar path={`/clergy/${c.id}/photo`} name={c.name} version={c.photo_version} />
                            <span>
                              <strong>
                                <button className="link-button" onClick={() => setViewing(c)}>
                                  {c.title} {c.name}
                                </button>
                              </strong>
                              <small>{c.congregation}</small>
                            </span>
                          </span>
                        </td>
                        <td>{clergyRoleLabels[c.role]}</td>
                        <td>
                          {c.start_date ? new Date(c.start_date).getFullYear() : "?"} – {c.end_date ? new Date(c.end_date).getFullYear() : "?"}
                        </td>
                        <td>
                          {manage && (
                            <button className="icon-button" aria-label={"Edit " + c.name} onClick={() => setEditing(c)}>
                              <Pencil size={16} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
      {viewing && (
        <Modal title={`${viewing.title} ${viewing.name}`} subtitle={clergyRoleLabels[viewing.role] + (viewing.status === "former" ? " · former" : "")} onClose={() => setViewing(null)} wide>
          <div className="modal-body">
            <div className="profile-head">
              <ProfilePhoto path={`/clergy/${viewing.id}/photo`} name={viewing.name} version={viewing.photo_version} size={120} />
              <dl className="detail-grid">
                {[
                  ["Period of service", `${viewing.start_date ? date(viewing.start_date) : "?"} – ${viewing.end_date ? date(viewing.end_date) : viewing.status === "current" ? "present" : "?"}`],
                  ["Diocese / congregation", viewing.congregation],
                  ["Home parish", viewing.home_parish],
                  ["Ordination", viewing.ordination_date ? date(viewing.ordination_date) : ""],
                  ["Date of birth", viewing.birth_date ? `${date(viewing.birth_date)}${ageFrom(viewing.birth_date) !== null ? ` (age ${ageFrom(viewing.birth_date)})` : ""}` : ""],
                  ["Feast day", viewing.feast_day],
                  ["Languages", viewing.languages],
                  ["Phone", viewing.phone],
                  ["Email", viewing.email],
                  ["Address", viewing.address],
                  ...(viewing.ceremonies !== null && viewing.ceremonies !== undefined ? [["Ceremonies as officiant", fmt(viewing.ceremonies)]] : []),
                ].map(([l, v]) => (
                  <div key={l}>
                    <dt>{l}</dt>
                    <dd>{v || "Not recorded"}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {viewing.notes && <p className="detail-note">{viewing.notes}</p>}
          </div>
          {manage && (
            <div className="modal-actions">
              <Button
                className="primary"
                onClick={() => {
                  setEditing(viewing);
                  setViewing(null);
                }}
              >
                <Pencil size={16} /> Edit
              </Button>
            </div>
          )}
        </Modal>
      )}
      {editing && (
        <ClergyForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}
function ClergyForm({ initial, onClose, onSaved }: { initial: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>(initial);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { notify, session } = useApp();
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  const text = (k: string, label: string, props: Row = {}) => (
    <Field label={label}>
      <input value={v[k] || ""} onChange={(e) => set(k, e.target.value)} {...props} />
    </Field>
  );
  return (
    <Modal title={initial.id ? `${initial.title || ""} ${initial.name}` : "Add parish clergy"} subtitle="Appointment, contact and service details." onClose={onClose} wide>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const body: Row = {};
            for (const k of ["name", "title", "role", "congregation", "home_parish", "languages", "ordination_date", "birth_date", "feast_day", "phone", "email", "address", "start_date", "end_date", "status", "notes"])
              body[k] = v[k] ?? "";
            if (initial.id) await patch("/clergy/" + initial.id, body);
            else await post("/clergy", body);
            notify(v.role === "parish_priest" && v.status === "current" ? "Parish priest saved. Any previous parish priest moved to former clergy." : "Clergy record saved.");
            onSaved();
          } catch (err: any) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="modal-body">
          <ErrorBox error={error} />
          {initial.id && <ProfilePhoto path={`/clergy/${initial.id}/photo`} name={initial.name} version={initial.photo_version} editable />}
          <div className="form-grid">
            {text("title", "Title", { placeholder: "Rev. Fr., Msgr., Dn., Mar", list: "clergy-titles" })}
            <datalist id="clergy-titles">
              {(session.value_lists?.clergy_titles || []).map((t: string) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            {text("name", "Full name *", { required: true, maxLength: 200 })}
            <Field label="Role in the parish *">
              <select value={v.role} onChange={(e) => set("role", e.target.value)}>
                {Object.entries(clergyRoleLabels).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status">
              <select value={v.status || "current"} onChange={(e) => set("status", e.target.value)}>
                <option value="current">Currently serving</option>
                <option value="former">Former (served earlier)</option>
              </select>
            </Field>
            <Field label="Serving since">
              <input type="date" value={v.start_date || ""} onChange={(e) => set("start_date", e.target.value)} />
            </Field>
            <Field label="Served until">
              <input type="date" value={v.end_date || ""} onChange={(e) => set("end_date", e.target.value)} />
            </Field>
            {text("congregation", "Diocese / religious congregation")}
            {text("home_parish", "Home parish")}
            <Field label="Date of ordination">
              <input type="date" value={v.ordination_date || ""} onChange={(e) => set("ordination_date", e.target.value)} />
            </Field>
            <Field label="Date of birth">
              <input type="date" value={v.birth_date || ""} onChange={(e) => set("birth_date", e.target.value)} />
            </Field>
            {text("feast_day", "Feast day (name day)", { placeholder: "e.g. 3 July — St Thomas" })}
            {text("languages", "Languages", { placeholder: "Malayalam, English" })}
            {text("phone", "Phone", { type: "tel" })}
            {text("email", "Email", { type: "email" })}
          </div>
          <Field label="Address">
            <textarea rows={2} value={v.address || ""} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <Field label="Notes">
            <textarea rows={2} value={v.notes || ""} onChange={(e) => set("notes", e.target.value)} />
          </Field>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} className="primary">
            <Check size={17} /> Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- Unit president home & quick family entry ----------------
export function UnitHome() {
  const { session, navigate } = useApp();
  const { data, error, loading, reload } = useData("/unit-summary");
  const [entry, setEntry] = useState(false);
  if (loading) return <Loading />;
  const h = data?.households || {};
  const total = Object.values(h).reduce((a: number, b: any) => a + Number(b), 0) as number;
  return (
    <>
      <section className="unit-hero">
        <div>
          <span className="hero-kicker">UNIT PRESIDENT · {session.tenant?.name?.toUpperCase()}</span>
          <h1>{data?.unit?.name || session.unit?.name} unit</h1>
          <p>Welcome, {session.user.name.split(" ")[0]}. Record the families of your unit quickly — the parish office reviews and approves each household.</p>
          <div className="hero-actions">
            <Button className="coral" onClick={() => setEntry(true)}>
              <UserPlus size={17} /> Add a family
            </Button>
            <button className="text-button light" onClick={() => navigate("Households")}>
              View all households <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </section>
      <ErrorBox error={error} />
      <section className="stats-grid" aria-label="Unit statistics">
        {[
          ["Households", total, House, "green", "Households"],
          ["Members", data?.members?.total, Users, "orange", "Members"],
          ["Awaiting parish review", h.submitted || 0, Clock, "purple", "Households"],
          ["Returned for changes", h.rejected || 0, Info, "blue", "Households"],
        ].map(([label, value, Icon, color, page]: any) => (
          <button key={label} className="stat-card" onClick={() => navigate(page)}>
            <div>
              <span>{label}</span>
              <span className={"stat-icon " + color}>
                <Icon size={20} />
              </span>
            </div>
            <strong><CountUp value={value} /></strong>
          </button>
        ))}
      </section>
      <div className="dashboard-grid unit-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Recently recorded families</h2>
              <p>Drafts can be completed and submitted from Households.</p>
            </div>
          </div>
          {data?.recent?.length ? (
            <ul className="family-list">
              {data.recent.map((r: Row) => (
                <li key={r.id}>
                  <span className="family-icon">
                    <House size={18} />
                  </span>
                  <span>
                    <strong>{r.name}</strong>
                    <small>
                      {fmt(r.member_count)} {Number(r.member_count) === 1 ? "member" : "members"} · added {date(r.created_at)}
                      {r.status === "rejected" && r.review_note ? " · Returned: " + r.review_note : ""}
                    </small>
                  </span>
                  <Badge status={r.status === "submitted" ? "submitted" : r.status} label={r.status === "submitted" ? "With parish office" : undefined} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No families yet" description="Use “Add a family” to record a household and all its members in one step." icon={House} />
          )}
          <div className="panel-bottom">
            <ShieldCheck size={15} />
            <span>Baptism, marriage and other sacraments are recorded only by the parish office.</span>
          </div>
        </section>
        <CalendarWidget />
      </div>
      {entry && (
        <QuickFamilyEntry
          onClose={() => setEntry(false)}
          onSaved={() => {
            setEntry(false);
            reload();
          }}
        />
      )}
    </>
  );
}
const relations = ["head", "spouse", "son", "daughter", "father", "mother", "grandson", "granddaughter", "brother", "sister", "daughter-in-law", "son-in-law", "other"];
const blankMember = (relation = "") => ({ name: "", relation_to_head: relation, gender: "", birth_date: "", phone: "" });
/** Records a household and all its members in a single step (membership numbers are generated). */
export function QuickFamilyEntry({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { session, notify } = useApp();
  const unitLocked = Boolean(session.unit);
  const { data: units } = useData(unitLocked ? null : "/units");
  const [h, setH] = useState<Row>({ name: "", unit_id: session.unit?.id || "", address: "", place: "", state: "", contact: "" });
  const [members, setMembers] = useState<Row[]>([blankMember("head"), blankMember("spouse")]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const setM = (i: number, k: string, val: string) => setMembers((m) => m.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
  const save = async (submit: boolean) => {
    setBusy(true);
    setError("");
    try {
      const list = members.filter((m) => m.name.trim());
      if (!list.length) throw new Error("Add at least one family member.");
      const r = await post("/households/quick", {
        ...h,
        unit_id: h.unit_id || null,
        submit,
        members: list.map((m) => ({ ...m, birth_date: m.birth_date || null, phone: m.phone || null })),
      });
      notify(`${r.household.name} saved with ${r.members.length} members${submit ? " and sent to the parish office for review" : " as a draft"}.`);
      onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Add a family" subtitle="Household and members in one step. Membership numbers are assigned automatically." onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(true);
        }}
      >
        <div className="modal-body">
          <ErrorBox error={error} />
          <h3 className="form-section-title">
            <House size={16} /> Household
          </h3>
          <div className="form-grid three">
            <Field label="Family / house name *">
              <input required autoFocus maxLength={300} value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} placeholder="e.g. Puthenpurackal house" />
            </Field>
            <Field label="Unit *">
              {unitLocked ? (
                <input value={session.unit.name} disabled aria-label="Unit" />
              ) : (
                <select value={h.unit_id} onChange={(e) => setH({ ...h, unit_id: e.target.value })}>
                  <option value="">Not assigned yet</option>
                  {units?.items.map((u: Row) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Contact phone">
              <input type="tel" value={h.contact} onChange={(e) => setH({ ...h, contact: e.target.value })} />
            </Field>
            <Field label="Place">
              <input value={h.place} onChange={(e) => setH({ ...h, place: e.target.value })} />
            </Field>
            <Field label="State">
              <input value={h.state} onChange={(e) => setH({ ...h, state: e.target.value })} placeholder="Kerala" />
            </Field>
          </div>
          <Field label="Address">
            <textarea rows={2} value={h.address} onChange={(e) => setH({ ...h, address: e.target.value })} />
          </Field>
          <h3 className="form-section-title">
            <Users size={16} /> Family members
          </h3>
          <div className="member-rows">
            {members.map((m, i) => (
              <div className="member-row" key={i}>
                <span className="member-index">{i + 1}</span>
                <Field label="Full name">
                  <input value={m.name} onChange={(e) => setM(i, "name", e.target.value)} required={i === 0} />
                </Field>
                <Field label="Relation">
                  <select value={m.relation_to_head} onChange={(e) => setM(i, "relation_to_head", e.target.value)}>
                    <option value="">—</option>
                    {(session.value_lists?.relation_to_head || relations).map((r: string) => (
                      <option key={r} value={r}>
                        {r[0].toUpperCase() + r.slice(1)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Gender">
                  <select value={m.gender} onChange={(e) => setM(i, "gender", e.target.value)}>
                    <option value="">—</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </Field>
                <Field label={"Date of birth" + (m.birth_date && ageFrom(m.birth_date) !== null ? ` (age ${ageFrom(m.birth_date)})` : "")}>
                  <input type="date" max={today()} value={m.birth_date} onChange={(e) => setM(i, "birth_date", e.target.value)} />
                </Field>
                <Field label="Phone">
                  <input type="tel" value={m.phone} onChange={(e) => setM(i, "phone", e.target.value)} />
                </Field>
                <button type="button" className="icon-button" aria-label={"Remove member " + (i + 1)} disabled={members.length === 1} onClick={() => setMembers((x) => x.filter((_, j) => j !== i))}>
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
          <Button type="button" className="secondary small" onClick={() => setMembers((m) => [...m, blankMember(m.length === 1 ? "spouse" : "")])} disabled={members.length >= 30}>
            <Plus size={15} /> Add another member
          </Button>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" className="secondary" busy={busy} onClick={() => void save(false)}>
            Save as draft
          </Button>
          <Button busy={busy} className="primary" disabled={!h.unit_id}>
            <Sparkles size={16} /> Save & send for review
          </Button>
        </div>
      </form>
    </Modal>
  );
}
