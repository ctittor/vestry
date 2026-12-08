import React, { useEffect, useMemo, useState } from "react";
import {
  Ban,
  BookHeart,
  Building2,
  CalendarClock,
  CalendarDays,
  Check,
  Church,
  CircleCheck,
  Cross,
  Download,
  Droplets,
  Flame,
  Gift,
  HandCoins,
  HandHeart,
  Heart,
  House,
  IndianRupee,
  Info,
  Landmark,
  MapPin,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Settings2,
  Sparkles,
  Star,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { api, getChangeReason, parishQuery, setParish, type Row } from "./api";
import { Button, CountUp, Empty, ErrorBox, Field, Loading, Modal, Pagination, SectionHeading, date, fmt, initials, useApp, useData } from "./ui";
import {
  bookingCategories,
  categoryLabels,
  detailFields,
  detailKeys,
  paperFormats,
  paperKeys,
  paymentModeLabels,
  paymentModes,
  stationKindLabels,
  stationKinds,
  statusLabels,
  type DetailField,
} from "../shared/bookings";

/*
 * Bookings & receipts: Holy Mass intentions, Nercha (vows), offerings, Oppees, sacraments, ceremonies and
 * functions, entered through the detail entry form. Payment is received manually and marked on the receipt.
 */
const rupees = (n: unknown) => "₹ " + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rupeesShort = (n: unknown) => "₹ " + Math.round(Number(n || 0)).toLocaleString("en-IN");
/** Writes carry a reason for the audit trail when an archdiocese or forane office acts for the parish. */
const write = (path: string, body: unknown, method = "POST", reason = "Parish bookings and receipts") =>
  api(path, { method, body: JSON.stringify(body), headers: { "X-Change-Reason": (getChangeReason() || reason).slice(0, 500) } });
export const categoryIcons: Record<string, React.ComponentType<{ size?: number }>> = {
  mass: Church,
  vow: Flame,
  offering: Gift,
  oppees: BookHeart,
  sacrament: Droplets,
  funeral: Cross,
  blessing: House,
  novena: Sparkles,
  function: Building2,
  other: HandHeart,
};
const typeIcon = (t: Row) => (t.code === "marriage" ? Heart : categoryIcons[t.category] || HandHeart);
const timeLabel = (t?: string | null) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const service = (b: Row) => (b.service_date ? `${date(b.service_date)}${b.service_time ? ", " + timeLabel(b.service_time) : ""}` : "");
function StatusBadge({ b }: { b: Row }) {
  return (
    <span className={"badge bk-" + b.status}>
      {b.status === "cancelled" && b.receipt_no ? "Cancelled (refund)" : statusLabels[b.status] || b.status}
    </span>
  );
}
/** Prints the receipt (or booking slip) on the printer chosen for the parish / sub-parish. */
export function printBooking(id: string, autoPrint = true) {
  const url = `/api/v1/bookings/${id}/pdf?print=1${parishQuery()}`;
  if (!autoPrint) return void window.open(url, "_blank", "noopener");
  document.getElementById("vestry-print-frame")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "vestry-print-frame";
  frame.title = "Receipt being printed";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
  frame.src = url;
  frame.onload = () =>
    setTimeout(() => {
      try {
        frame.contentWindow!.focus();
        frame.contentWindow!.print();
      } catch {
        window.open(url, "_blank", "noopener");
      }
    }, 350);
  document.body.appendChild(frame);
}
const pdfUrl = (id: string, download = false) => `/api/v1/bookings/${id}/pdf?x=1${download ? "&download=1" : ""}${parishQuery()}`;

// ======================================================================= parish page
export function Bookings() {
  const { data: setup, error, reload: reloadSetup } = useData("/bookings/setup");
  const [tab, setTab] = useState<"dashboard" | "list" | "settings">("dashboard");
  const [station, setStation] = useState("");
  const [creating, setCreating] = useState<Row | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  if (error) return <ErrorBox error={error} />;
  if (!setup) return <Loading />;
  const stations: Row[] = setup.stations.filter((s: Row) => s.status === "active");
  return (
    <>
      <SectionHeading
        eyebrow="PARISH OFFICE · BOOKINGS & RECEIPTS"
        title="Every offering, faithfully received."
        description="Book Holy Mass intentions, Nercha, offerings, Oppees, sacraments and functions. Mark the payment when it is received and print the receipt."
        action={
          setup.can.manage && (
            <Button className="primary" onClick={() => setCreating({})}>
              <Plus size={17} /> New booking
            </Button>
          )
        }
      />
      <div className="module-tabs" role="tablist" aria-label="Bookings sections">
        {(
          [
            ["dashboard", "Dashboard", TrendingUp],
            ["list", "All bookings", ReceiptText],
            ["settings", "Types, sub-parishes & printer", Settings2],
          ] as const
        ).map(([k, label, Icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "selected" : ""} onClick={() => setTab(k)}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>
      {tab === "dashboard" && (
        <>
          {stations.length > 0 && (
            <div className="bk-station-switch" role="tablist" aria-label="Church or sub-parish">
              {[["", "Whole parish"], ["main", "Parish church"], ...stations.map((s) => [s.id, s.name])].map(([id, name]) => (
                <button key={id} role="tab" aria-selected={station === id} className={station === id ? "selected" : ""} onClick={() => setStation(id)}>
                  {id && id !== "main" ? <MapPin size={14} /> : <Church size={14} />} {name}
                </button>
              ))}
            </div>
          )}
          <BookingDashboard key={station + tick} station={station} stations={stations} onOpen={setOpen} onList={() => setTab("list")} />
        </>
      )}
      {tab === "list" && <BookingList key={tick} setup={setup} onOpen={setOpen} />}
      {tab === "settings" && <BookingSettings setup={setup} reload={reloadSetup} />}
      {creating && (
        <BookingForm
          setup={setup}
          booking={creating}
          station={station && station !== "main" ? station : ""}
          onClose={() => setCreating(null)}
          onSaved={(b) => {
            setCreating(null);
            refresh();
            setOpen(b.id);
          }}
        />
      )}
      {open && <BookingDetail id={open} setup={setup} onClose={() => setOpen(null)} onChanged={refresh} />}
    </>
  );
}

function BookingDashboard({ station, stations, onOpen, onList }: { station: string; stations: Row[]; onOpen: (id: string) => void; onList: () => void }) {
  const { data, error } = useData(`/bookings/summary?station=${encodeURIComponent(station)}`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const t = data.totals;
  const max = Math.max(1, ...data.trend.map((m: Row) => m.collected));
  const typeMax = Math.max(1, ...data.by_type.map((m: Row) => m.collected || m.count));
  return (
    <>
      <section className="stats-grid bk-stats" aria-label="Collections">
        {[
          { label: "Received today", value: t.today, detail: `${fmt(t.today_receipts)} receipts · ${fmt(t.booked_today)} new bookings`, icon: Wallet, color: "green" },
          { label: "This month", value: t.month, detail: `${fmt(t.month_receipts)} receipts`, icon: CalendarDays, color: "blue" },
          { label: `Financial year ${data.financial_year}`, value: t.year, detail: `${fmt(t.year_receipts)} receipts since 1 April`, icon: Landmark, color: "purple" },
          { label: "Payment due", value: t.due, detail: `${fmt(t.due_count)} bookings awaiting payment`, icon: HandCoins, color: "orange" },
        ].map((s) => (
          <div key={s.label} className="stat-card static">
            <div>
              <span>{s.label}</span>
              <span className={"stat-icon " + s.color}>
                <s.icon size={20} />
              </span>
            </div>
            <strong>
              <CountUp value={s.value} format={(n) => rupeesShort(n)} />
            </strong>
            <p>{s.detail}</p>
          </div>
        ))}
      </section>
      <div className="bk-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Coming up this week</h2>
              <p>Masses, Oppees and ceremonies booked for the next seven days.</p>
            </div>
            <CalendarClock size={20} className="muted" />
          </div>
          {data.upcoming.length ? (
            <ul className="bk-upcoming">
              {data.upcoming.map((b: Row) => (
                <li key={b.id}>
                  <button onClick={() => onOpen(b.id)}>
                    <span className="bk-date">
                      <strong>{new Date(b.service_date).getDate()}</strong>
                      <small>{new Intl.DateTimeFormat("en-IN", { month: "short" }).format(new Date(b.service_date))}</small>
                    </span>
                    <span>
                      <strong>{b.type_name}</strong>
                      <small>
                        {[timeLabel(b.service_time), b.devotee_name, b.details?.intention || b.details?.departed_name || b.details?.child_name || b.details?.bride_groom]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                    <StatusBadge b={b} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Nothing booked this week" description="Bookings with a service date in the next seven days appear here." icon={CalendarClock} />
          )}
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Collections, last six months</h2>
              <p>Receipted payments (cancelled receipts excluded).</p>
            </div>
          </div>
          <div className="bk-trend" role="img" aria-label={"Collections by month: " + data.trend.map((m: Row) => `${m.month} ${rupeesShort(m.collected)}`).join(", ")}>
            {data.trend.map((m: Row) => (
              <div key={m.month} className="bk-trend-bar">
                <span className="bk-trend-value">{m.collected ? rupeesShort(m.collected).replace("₹ ", "₹") : ""}</span>
                <i style={{ height: `${Math.max(2, (m.collected / max) * 100)}%` }} />
                <small>{new Intl.DateTimeFormat("en-IN", { month: "short" }).format(new Date(m.month + "-01"))}</small>
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="bk-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>By booking type</h2>
              <p>Bookings and collections this financial year.</p>
            </div>
          </div>
          {data.by_type.length ? (
            <div className="distribution bk-types">
              {data.by_type.map((r: Row) => {
                const Icon = categoryIcons[r.category] || HandHeart;
                return (
                  <div key={r.id}>
                    <span className="bk-type-icon">
                      <Icon size={14} />
                    </span>
                    <span>
                      {r.name} <small className="muted">({fmt(r.count)})</small>
                    </span>
                    <strong>{rupeesShort(r.collected)}</strong>
                    <div className="bar-track">
                      <i style={{ width: `${((r.collected || r.count) / typeMax) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted small-pad">No bookings yet this financial year.</p>
          )}
        </section>
        {!station && stations.length > 0 ? (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>Parish church and sub-parishes</h2>
                <p>Collections this financial year at each place of worship.</p>
              </div>
            </div>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
              <table className="bk-table">
                <thead>
                  <tr>
                    <th>PLACE</th>
                    <th className="num">BOOKINGS</th>
                    <th className="num">DUE</th>
                    <th className="num">COLLECTED</th>
                  </tr>
                </thead>
                <tbody>
                  {data.by_station.map((s: Row) => (
                    <tr key={s.id || "main"}>
                      <td>
                        <strong>{s.name}</strong>
                        <div className="muted">{s.kind ? stationKindLabels[s.kind] : "Main church"}</div>
                      </td>
                      <td className="num">{fmt(s.bookings)}</td>
                      <td className="num">{fmt(s.due_count)}</td>
                      <td className="num">{rupees(s.collected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <RecentPanel items={data.recent} onOpen={onOpen} onList={onList} />
        )}
      </div>
      {!station && stations.length > 0 && <RecentPanel items={data.recent} onOpen={onOpen} onList={onList} />}
    </>
  );
}
function RecentPanel({ items, onOpen, onList }: { items: Row[]; onOpen: (id: string) => void; onList: () => void }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Latest bookings</h2>
          <p>The most recent entries at the counter.</p>
        </div>
        <button className="text-button" onClick={onList}>
          All bookings
        </button>
      </div>
      {items.length ? <BookingTable items={items} onOpen={onOpen} compact /> : <Empty title="No bookings yet" description="New bookings appear here as soon as they are saved." icon={ReceiptText} />}
    </section>
  );
}
function BookingTable({ items, onOpen, compact = false }: { items: Row[]; onOpen: (id: string) => void; compact?: boolean }) {
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="bk-table">
        <thead>
          <tr>
            <th>NUMBER</th>
            <th>DEVOTEE</th>
            <th>BOOKING</th>
            {!compact && <th>SERVICE</th>}
            <th className="num">AMOUNT</th>
            <th>STATUS</th>
          </tr>
        </thead>
        <tbody>
          {items.map((b) => {
            const Icon = categoryIcons[b.category] || HandHeart;
            return (
              <tr key={b.id} className="clickable" onClick={() => onOpen(b.id)}>
                <td>
                  <button className="link-button" onClick={(e) => (e.stopPropagation(), onOpen(b.id))} aria-label={`Open booking ${b.booking_no}`}>
                    {b.receipt_no || b.booking_no}
                  </button>
                  <div className="muted">{b.receipt_no ? b.booking_no : date(b.created_at)}</div>
                </td>
                <td>
                  <strong>{b.devotee_name}</strong>
                  {b.membership_no && <div className="muted">Member {b.membership_no}</div>}
                </td>
                <td>
                  <span className="bk-type">
                    <Icon size={14} /> {b.type_name}
                  </span>
                  {b.station_name && (
                    <div className="muted">
                      <MapPin size={11} /> {b.station_name}
                    </div>
                  )}
                </td>
                {!compact && <td>{service(b) || <span className="muted">—</span>}</td>}
                <td className="num">{rupees(b.amount)}</td>
                <td>
                  <StatusBadge b={b} />
                  {b.completed_on && <div className="muted">Offered {date(b.completed_on)}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function BookingList({ setup, onOpen }: { setup: Row; onOpen: (id: string) => void }) {
  const [f, setF] = useState<Row>({ status: "all", type_id: "", station: "", basis: "booked", from: "", to: "", q: "" });
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setF((x) => ({ ...x, q }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const qs = new URLSearchParams(Object.entries({ ...f, page: String(page) }).filter(([, v]) => v) as [string, string][]).toString();
  const { data, error, loading } = useData("/bookings?" + qs);
  const set = (k: string, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setPage(1);
  };
  return (
    <>
      <div className="bk-filters">
        <label className="report-search">
          <Search size={16} />
          <input aria-label="Search bookings" placeholder="Name, phone, booking or receipt number, intention…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="segmented" role="tablist" aria-label="Status">
          {(
            [
              ["all", "All"],
              ["booked", "Payment due"],
              ["paid", "Paid"],
              ["upcoming", "Upcoming"],
              ["cancelled", "Cancelled"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={f.status === k} className={f.status === k ? "selected" : ""} onClick={() => set("status", k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="bk-filters bk-filter-row">
        <label className="field compact">
          <span>Booking type</span>
          <select value={f.type_id} onChange={(e) => set("type_id", e.target.value)}>
            <option value="">All types</option>
            {setup.types.map((t: Row) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        {setup.stations.length > 0 && (
          <label className="field compact">
            <span>Church / sub-parish</span>
            <select value={f.station} onChange={(e) => set("station", e.target.value)}>
              <option value="">Whole parish</option>
              <option value="main">Parish church</option>
              {setup.stations.map((s: Row) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field compact">
          <span>Dates by</span>
          <select value={f.basis} onChange={(e) => set("basis", e.target.value)}>
            <option value="booked">Booking date</option>
            <option value="service">Service date</option>
            <option value="paid">Payment date</option>
          </select>
        </label>
        <label className="field compact">
          <span>From</span>
          <input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
        </label>
        <label className="field compact">
          <span>To</span>
          <input type="date" value={f.to} onChange={(e) => set("to", e.target.value)} />
        </label>
      </div>
      <ErrorBox error={error} />
      {data && (
        <div className="bk-totals" aria-live="polite">
          <span>
            <strong>{fmt(data.total)}</strong> bookings
          </span>
          <span>
            Collected <strong>{rupees(data.totals.collected)}</strong> ({fmt(data.totals.receipts)} receipts)
          </span>
          <span>
            Due <strong>{rupees(data.totals.due)}</strong> ({fmt(data.totals.due_count)})
          </span>
          {data.totals.cancelled > 0 && <span>{fmt(data.totals.cancelled)} cancelled</span>}
        </div>
      )}
      <section className="panel">
        {loading && !data ? (
          <Loading />
        ) : data?.items.length ? (
          <BookingTable items={data.items} onOpen={onOpen} />
        ) : (
          <Empty title="No bookings match" description="Change the filters, or record a new booking." icon={ReceiptText} />
        )}
        <Pagination data={data} page={page} setPage={setPage} />
      </section>
    </>
  );
}

// ======================================================================= booking form
function BookingForm({ setup, booking, station, onClose, onSaved }: { setup: Row; booking: Row; station?: string; onClose: () => void; onSaved: (b: Row) => void }) {
  const { can } = useApp();
  const editing = Boolean(booking.id);
  const types: Row[] = setup.types.filter((t: Row) => t.active || t.id === booking.type_id);
  const [v, setV] = useState<Row>(() => ({
    type_id: "",
    station_id: station || "",
    person_id: null,
    devotee_name: "",
    phone: "",
    address: "",
    details: {},
    service_date: "",
    service_time: "",
    quantity: 1,
    amount: "",
    notes: "",
    ...booking,
    ...(booking.service_date ? { service_date: String(booking.service_date).slice(0, 10) } : {}),
  }));
  const [payNow, setPayNow] = useState(false);
  const [pay, setPay] = useState<Row>({ payment_mode: "cash", payment_ref: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<Row[]>([]);
  const [same, setSame] = useState<Row | null>(null);
  const type = types.find((t) => t.id === v.type_id);
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  const setDetail = (k: string, val: string) => setV((x) => ({ ...x, details: { ...x.details, [k]: val } }));
  const receipted = Boolean(booking.receipt_no);
  useEffect(() => {
    if (search.trim().length < 2 || !can("members.view")) return setFound([]);
    const t = setTimeout(
      () =>
        api(`/persons?q=${encodeURIComponent(search.trim())}&limit=6`)
          .then((d) => setFound(d.items || []))
          .catch(() => setFound([])),
      250,
    );
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (!type || !v.service_date) return setSame(null);
    const qs = new URLSearchParams({ type_id: type.id, service_date: v.service_date, ...(v.service_time ? { service_time: v.service_time } : {}), ...(v.station_id ? { station_id: v.station_id } : {}), ...(booking.id ? { exclude: booking.id } : {}) });
    api("/bookings/check?" + qs)
      .then(setSame)
      .catch(() => setSame(null));
  }, [type?.id, v.service_date, v.service_time, v.station_id]);
  const chooseType = (t: Row) =>
    setV((x) => ({ ...x, type_id: t.id, amount: x.amount === "" || x.amount === undefined || (!editing && Number(x.amount) === Number(types.find((y) => y.id === x.type_id)?.default_amount)) ? (Number(t.default_amount) ? String(t.default_amount) : "") : x.amount }));
  if (!type)
    return (
      <Modal title="New booking" subtitle="Choose what is being booked" onClose={onClose} wide>
        <div className="modal-body">
          <div className="bk-type-grid" role="list">
            {types.map((t) => {
              const Icon = typeIcon(t);
              return (
                <button key={t.id} role="listitem" className={"bk-type-card cat-" + t.category} onClick={() => chooseType(t)}>
                  <span className="bk-type-card-icon">
                    <Icon size={22} />
                  </span>
                  <strong>{t.name}</strong>
                  <small>{Number(t.default_amount) ? rupeesShort(t.default_amount) : categoryLabels[t.category as keyof typeof categoryLabels]}</small>
                </button>
              );
            })}
          </div>
          {setup.can.settings && <p className="muted small">Booking types, suggested amounts and the details asked for can be changed under Types, sub-parishes &amp; printer.</p>}
        </div>
      </Modal>
    );
  const Icon = typeIcon(type);
  return (
    <Modal title={editing ? `Edit ${booking.booking_no}` : type.name} subtitle={editing ? type.name : "Detail entry · " + categoryLabels[type.category as keyof typeof categoryLabels]} onClose={onClose} wide>
      <form
        className="modal-body bk-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          const body: Row = {
            type_id: v.type_id,
            station_id: v.station_id || null,
            person_id: v.person_id || null,
            devotee_name: v.devotee_name,
            phone: v.phone || "",
            address: v.address || "",
            details: Object.fromEntries(Object.entries(v.details || {}).filter(([k]) => type.fields.includes(k))),
            service_date: v.service_date || null,
            service_time: v.service_time || null,
            quantity: Number(v.quantity) || 1,
            amount: Number(v.amount) || 0,
            notes: v.notes || "",
          };
          if (!editing && payNow) body.pay_now = { payment_mode: pay.payment_mode, payment_ref: pay.payment_ref, amount: Number(v.amount) || 0 };
          try {
            const saved = await write(editing ? "/bookings/" + booking.id : "/bookings", body, editing ? "PATCH" : "POST");
            onSaved(saved);
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="bk-form-type">
          <span className={"bk-type-card-icon cat-" + type.category}>
            <Icon size={20} />
          </span>
          <div>
            <strong>{type.name}</strong>
            <small>Receipt title: {type.receipt_title}</small>
          </div>
          {!receipted && (
            <button type="button" className="text-button" onClick={() => set("type_id", "")}>
              Change
            </button>
          )}
        </div>
        <fieldset className="bk-fieldset">
          <legend>Devotee</legend>
          {can("members.view") && !v.person_id && (
            <div className="team-member-search">
              <label className="report-search">
                <Search size={16} />
                <input aria-label="Find a parish member" placeholder="Find a parish member (optional)" value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              {found.length > 0 && (
                <ul className="pick-list">
                  {found.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setV((x) => ({ ...x, person_id: p.id, devotee_name: p.name, phone: x.phone || p.phone || "", address: x.address || p.household_name || "" }));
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
            <Field label="Name *" hint="Printed on the receipt. Please use English letters.">
              <input required value={v.devotee_name} maxLength={200} onChange={(e) => set("devotee_name", e.target.value)} />
            </Field>
            <Field label="Phone">
              <input type="tel" value={v.phone} maxLength={40} onChange={(e) => set("phone", e.target.value)} />
            </Field>
          </div>
          <Field label="House name / address">
            <input value={v.address} maxLength={500} onChange={(e) => set("address", e.target.value)} />
          </Field>
        </fieldset>
        <fieldset className="bk-fieldset">
          <legend>Details</legend>
          <div className="form-grid">
            {setup.stations.length > 0 && (
              <Field label="Church / sub-parish">
                <select value={v.station_id || ""} onChange={(e) => set("station_id", e.target.value)}>
                  <option value="">Parish church</option>
                  {setup.stations
                    .filter((s: Row) => s.status === "active" || s.id === booking.station_id)
                    .map((s: Row) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            <Field label={"Date of service" + (type.needs_schedule ? " *" : "")}>
              <input type="date" required={type.needs_schedule} value={v.service_date || ""} onChange={(e) => set("service_date", e.target.value)} />
            </Field>
            <Field label="Time">
              <input type="time" value={v.service_time || ""} onChange={(e) => set("service_time", e.target.value)} />
            </Field>
            {(type.category === "mass" || type.category === "novena") && (
              <Field label="Number of Masses / days">
                <input type="number" min={1} max={1000} value={v.quantity} onChange={(e) => set("quantity", e.target.value)} />
              </Field>
            )}
          </div>
          {same && same.count > 0 && (
            <p className="notice info" role="status">
              <Info size={15} /> {same.count === 1 ? "One other booking is" : `${same.count} other bookings are`} already recorded for this {type.category === "mass" ? "Mass" : "service"}
              {": "}
              {same.items
                .slice(0, 3)
                .map((x: Row) => x.devotee_name + (x.service_time ? ` (${timeLabel(x.service_time)})` : ""))
                .join(", ")}
              {same.count > 3 ? "…" : "."}
            </p>
          )}
          <div className="form-grid">
            {(type.fields as DetailField[]).map((k) => {
              const f = detailFields[k];
              if (!f) return null;
              const required = type.required.includes(k);
              const value = v.details?.[k] || "";
              return (
                <div key={k} className={"multiline" in f && f.multiline ? "span-2" : ""}>
                  <Field label={f.label + (required ? " *" : "")} hint={f.hint || undefined}>
                    {"multiline" in f && f.multiline ? (
                      <textarea rows={2} required={required} maxLength={1000} value={value} onChange={(e) => setDetail(k, e.target.value)} />
                    ) : (
                      <input required={required} maxLength={1000} value={value} onChange={(e) => setDetail(k, e.target.value)} />
                    )}
                  </Field>
                </div>
              );
            })}
          </div>
          <Field label="Office notes" hint="Not printed on the receipt.">
            <input value={v.notes} maxLength={2000} onChange={(e) => set("notes", e.target.value)} />
          </Field>
        </fieldset>
        <fieldset className="bk-fieldset">
          <legend>Amount and payment</legend>
          <div className="form-grid">
            <Field label="Amount (₹)" hint={receipted ? "The receipt has been issued; the amount cannot change." : Number(type.default_amount) ? `Suggested ${rupees(type.default_amount)}` : "Leave empty if not yet known."}>
              <input type="number" min={0} step="0.01" inputMode="decimal" disabled={receipted} value={v.amount} onChange={(e) => set("amount", e.target.value)} />
            </Field>
            {!editing && (
              <label className="bk-paynow">
                <input type="checkbox" checked={payNow} onChange={(e) => setPayNow(e.target.checked)} />
                <span>
                  <strong>Payment received now</strong>
                  <small>Issue the receipt straight away.</small>
                </span>
              </label>
            )}
          </div>
          {payNow && !editing && <PaymentFields pay={pay} setPay={setPay} />}
        </fieldset>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            {editing ? "Save changes" : payNow ? "Save and issue receipt" : "Save booking"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function PaymentFields({ pay, setPay }: { pay: Row; setPay: (fn: (x: Row) => Row) => void }) {
  const needsRef = pay.payment_mode !== "cash" && pay.payment_mode !== "other";
  return (
    <>
      <div className="bk-modes" role="radiogroup" aria-label="Payment mode">
        {paymentModes.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={pay.payment_mode === m} className={pay.payment_mode === m ? "selected" : ""} onClick={() => setPay((x) => ({ ...x, payment_mode: m }))}>
            {pay.payment_mode === m && <Check size={14} />} {paymentModeLabels[m]}
          </button>
        ))}
      </div>
      {(needsRef || pay.payment_mode === "other") && (
        <Field label={(pay.payment_mode === "cheque" ? "Cheque / DD number" : "Transaction reference") + (needsRef ? " *" : "")}>
          <input required={needsRef} maxLength={120} value={pay.payment_ref} onChange={(e) => setPay((x) => ({ ...x, payment_ref: e.target.value }))} />
        </Field>
      )}
    </>
  );
}

// ======================================================================= booking detail
function BookingDetail({ id, setup, onClose, onChanged }: { id: string; setup: Row; onClose: () => void; onChanged: () => void }) {
  const { notify } = useApp();
  const { data: b, error, reload } = useData("/bookings/" + id);
  const [mode, setMode] = useState<"" | "pay" | "cancel" | "edit">("");
  const [err, setErr] = useState("");
  const changed = (message: string) => {
    reload();
    onChanged();
    notify(message);
    setMode("");
  };
  if (error) return <Modal title="Booking" onClose={onClose}><div className="modal-body"><ErrorBox error={error} /></div></Modal>;
  if (!b) return <Modal title="Booking" onClose={onClose}><Loading /></Modal>;
  if (mode === "edit")
    return <BookingForm setup={setup} booking={b} onClose={() => setMode("")} onSaved={() => changed("Booking updated.")} />;
  const fields = (b.fields as string[]).filter((k) => b.details?.[k]);
  const auto = b.printer?.auto_print !== false;
  return (
    <Modal title={b.receipt_no ? `Receipt ${b.receipt_no}` : `Booking ${b.booking_no}`} subtitle={b.type_name + (b.station_name ? " · " + b.station_name : "")} onClose={onClose} wide>
      <div className="modal-body">
        <ErrorBox error={err} />
        <div className={"bk-detail-head status-" + b.status}>
          <div>
            <small>{b.receipt_no ? "Received with thanks from" : "Booked by"}</small>
            <strong>{b.devotee_name}</strong>
            <span className="muted">{[b.membership_no ? "Member " + b.membership_no : "", b.phone, b.address].filter(Boolean).join(" · ")}</span>
          </div>
          <div className="bk-detail-amount">
            <strong>{rupees(b.amount)}</strong>
            <StatusBadge b={b} />
          </div>
        </div>
        <dl className="bk-dl">
          <dt>Booking no.</dt>
          <dd>{b.booking_no}</dd>
          <dt>Booked on</dt>
          <dd>{date(b.created_at)}</dd>
          {b.service_date && (
            <>
              <dt>Date of service</dt>
              <dd>{service(b)}</dd>
            </>
          )}
          {b.quantity > 1 && (
            <>
              <dt>Number</dt>
              <dd>{b.quantity}</dd>
            </>
          )}
          {fields.map((k) => (
            <React.Fragment key={k}>
              <dt>{detailFields[k as DetailField]?.label || k}</dt>
              <dd>{b.details[k]}</dd>
            </React.Fragment>
          ))}
          {b.receipt_no && (
            <>
              <dt>Payment</dt>
              <dd>
                {paymentModeLabels[b.payment_mode as keyof typeof paymentModeLabels]}
                {b.payment_ref ? ` · ${b.payment_ref}` : ""} · {date(b.paid_on)} · received by {b.received_by_name}
              </dd>
            </>
          )}
          {b.completed_on && (
            <>
              <dt>Offered / completed</dt>
              <dd>{date(b.completed_on)}</dd>
            </>
          )}
          {b.status === "cancelled" && (
            <>
              <dt>Cancelled</dt>
              <dd>
                {date(b.cancelled_at)} · {b.cancel_reason}
              </dd>
            </>
          )}
          {b.notes && (
            <>
              <dt>Office notes</dt>
              <dd>{b.notes}</dd>
            </>
          )}
          <dt>Printer</dt>
          <dd>
            {b.printer?.name} · {paperFormats[b.printer?.paper as keyof typeof paperFormats]?.label} <span className="muted">({b.printer?.source})</span>
            {b.print_count > 0 && <span className="muted"> · printed {b.print_count}×</span>}
          </dd>
        </dl>
        {mode === "pay" && <PayForm b={b} onCancel={() => setMode("")} onDone={(r) => { changed(`Payment received. Receipt ${r.receipt_no} issued.`); if (auto) printBooking(r.id); }} />}
        {mode === "cancel" && <CancelForm b={b} onCancel={() => setMode("")} onDone={() => changed("Booking cancelled.")} />}
        {!mode && (
          <div className="bk-actions">
            {setup.can.manage && b.status === "booked" && (
              <Button className="primary" onClick={() => setMode("pay")}>
                <IndianRupee size={16} /> Mark payment received
              </Button>
            )}
            {setup.can.manage && (
              <Button className={b.status === "booked" ? "secondary" : "primary"} onClick={() => (printBooking(b.id, auto), setTimeout(reload, 1500))}>
                <Printer size={16} /> {b.receipt_no ? (b.print_count ? "Reprint receipt" : "Print receipt") : "Print booking slip"}
              </Button>
            )}
            <a className="button secondary" href={pdfUrl(b.id, true)}>
              <Download size={16} /> PDF
            </a>
            {setup.can.manage && b.status !== "cancelled" && (
              <Button className="secondary" onClick={() => setMode("edit")}>
                <Pencil size={16} /> Edit
              </Button>
            )}
            {setup.can.manage && b.status !== "cancelled" && b.service_date && (
              <Button
                className="secondary"
                onClick={async () => {
                  try {
                    await write(`/bookings/${b.id}/complete`, { completed_on: b.completed_on ? null : setup.today });
                    changed(b.completed_on ? "Marked as not yet offered." : "Marked as offered.");
                  } catch (e: any) {
                    setErr(e.message);
                  }
                }}
              >
                <CircleCheck size={16} /> {b.completed_on ? "Undo offered" : "Mark as offered"}
              </Button>
            )}
            {setup.can.cancel && b.status !== "cancelled" && (
              <Button className="secondary danger-text" onClick={() => setMode("cancel")}>
                <Ban size={16} /> Cancel booking
              </Button>
            )}
          </div>
        )}
        {b.history?.length > 0 && (
          <details className="bk-history">
            <summary>History ({b.history.length})</summary>
            <ol>
              {b.history.map((h: Row, i: number) => (
                <li key={i}>
                  <strong>{historyLabel(h)}</strong> · {h.actor || "System"} · {new Date(h.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </Modal>
  );
}
const historyLabel = (h: Row) =>
  ({
    "booking.create": "Booked",
    "booking.paid": `Payment received${h.detail?.receipt_no ? " · " + h.detail.receipt_no : ""}`,
    "booking.update": h.detail?.completed_on !== undefined ? (h.detail.completed_on ? "Marked as offered" : "Offered mark removed") : "Edited",
    "booking.cancel": `Cancelled · ${h.detail?.reason || ""}`,
    "booking.print": `Printed (copy ${h.detail?.copy || 1})`,
  })[h.action as string] || h.action;
function PayForm({ b, onCancel, onDone }: { b: Row; onCancel: () => void; onDone: (r: Row) => void }) {
  const [pay, setPay] = useState<Row>({ payment_mode: "cash", payment_ref: "", paid_on: "", amount: Number(b.amount) ? String(b.amount) : "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <form
      className="bk-inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          onDone(await write(`/bookings/${b.id}/pay`, { payment_mode: pay.payment_mode, payment_ref: pay.payment_ref, paid_on: pay.paid_on || null, amount: Number(pay.amount) || 0 }));
        } catch (e: any) {
          setErr(e.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>
        <Wallet size={17} /> Payment received
      </h3>
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Amount received (₹) *">
          <input type="number" min={0.01} step="0.01" required inputMode="decimal" value={pay.amount} onChange={(e) => setPay((x) => ({ ...x, amount: e.target.value }))} />
        </Field>
        <Field label="Date received" hint="Today if left empty.">
          <input type="date" value={pay.paid_on} onChange={(e) => setPay((x) => ({ ...x, paid_on: e.target.value }))} />
        </Field>
      </div>
      <PaymentFields pay={pay} setPay={setPay} />
      <div className="modal-actions">
        <Button type="button" className="secondary" onClick={onCancel}>
          Back
        </Button>
        <Button className="primary" busy={busy}>
          <ReceiptText size={16} /> Issue receipt
        </Button>
      </div>
    </form>
  );
}
function CancelForm({ b, onCancel, onDone }: { b: Row; onCancel: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <form
      className="bk-inline-form danger"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await write(`/bookings/${b.id}/cancel`, { reason });
          onDone();
        } catch (e: any) {
          setErr(e.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>
        <Ban size={17} /> Cancel this booking
      </h3>
      <p className="muted">
        {b.receipt_no
          ? `Receipt ${b.receipt_no} stays in the books marked CANCELLED and is left out of collections. Return the money to the devotee if it was refunded.`
          : "The booking stays in the records, marked cancelled. It cannot be reopened."}
      </p>
      <ErrorBox error={err} />
      <Field label="Reason *">
        <input required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered twice, devotee withdrew the request" />
      </Field>
      <div className="modal-actions">
        <Button type="button" className="secondary" onClick={onCancel}>
          Keep booking
        </Button>
        <Button className="danger" busy={busy}>
          Cancel booking
        </Button>
      </div>
    </form>
  );
}

// ======================================================================= settings
function BookingSettings({ setup, reload }: { setup: Row; reload: () => void }) {
  const { notify } = useApp();
  const [type, setType] = useState<Row | null>(null);
  const [station, setStation] = useState<Row | null>(null);
  const printer = setup.printer;
  return (
    <>
      <section className="panel bk-printer-card">
        <span className="bk-printer-icon">
          <Printer size={24} />
        </span>
        <div>
          <p className="eyebrow">RECEIPT PRINTER</p>
          <h2>{printer.name}</h2>
          <p>
            {paperFormats[printer.paper as keyof typeof paperFormats]?.label}
            {printer.copies > 1 ? ` · ${printer.copies} copies` : ""}
            {printer.device ? ` · ${printer.device}` : ""} · <span className="muted">{printer.source}</span>
          </p>
          <p className="muted small">
            The super administrator chooses the printer for each parish and sub-parish. Receipts are laid out for this paper; in the print window choose this printer (or set it as
            the computer’s default printer for one-click printing).
          </p>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Booking types</h2>
            <p>What the office can book, the receipt title, the suggested amount and the details asked for.</p>
          </div>
          {setup.can.settings && (
            <Button className="secondary" onClick={() => setType({ category: "other", fields: ["intention"], required: [], needs_schedule: true, active: true, default_amount: 0, sort_order: 500 })}>
              <Plus size={16} /> Add type
            </Button>
          )}
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
          <table className="bk-table">
            <thead>
              <tr>
                <th>TYPE</th>
                <th>RECEIPT TITLE</th>
                <th>DETAILS ASKED</th>
                <th className="num">SUGGESTED</th>
                <th>STATUS</th>
                {setup.can.settings && <th />}
              </tr>
            </thead>
            <tbody>
              {setup.types.map((t: Row) => {
                const Icon = typeIcon(t);
                return (
                  <tr key={t.id} className={t.active ? "" : "inactive"}>
                    <td>
                      <span className="bk-type">
                        <Icon size={14} /> <strong>{t.name}</strong>
                      </span>
                      <div className="muted">{categoryLabels[t.category as keyof typeof categoryLabels]}</div>
                    </td>
                    <td>{t.receipt_title}</td>
                    <td className="muted">
                      {[t.needs_schedule ? "Date" : "", ...t.fields.map((f: string) => detailFields[f as DetailField]?.label + (t.required.includes(f) ? "*" : ""))].filter(Boolean).join(", ")}
                    </td>
                    <td className="num">{Number(t.default_amount) ? rupees(t.default_amount) : "—"}</td>
                    <td>
                      <span className={"badge " + (t.active ? "active" : "void")}>{t.active ? "Offered" : "Not offered"}</span>
                    </td>
                    {setup.can.settings && (
                      <td>
                        <Button className="secondary small" aria-label={"Edit " + t.name} onClick={() => setType(t)}>
                          <Pencil size={14} /> Edit
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Sub-parishes, chapels and mission stations</h2>
            <p>Each keeps its own bookings and dashboard, and can have its own receipt printer.</p>
          </div>
          {setup.can.settings && (
            <Button className="secondary" onClick={() => setStation({ kind: "sub_parish", status: "active", sort_order: 0 })}>
              <Plus size={16} /> Add sub-parish
            </Button>
          )}
        </div>
        {setup.stations.length ? (
          <div className="bk-station-grid">
            {setup.stations.map((s: Row) => (
              <article key={s.id} className={"bk-station" + (s.status === "active" ? "" : " inactive")}>
                <MapPin size={18} />
                <div>
                  <strong>{s.name}</strong>
                  <small>
                    {stationKindLabels[s.kind]}
                    {s.place ? ` · ${s.place}` : ""}
                    {s.status !== "active" ? " · inactive" : ""}
                  </small>
                  <small>
                    {fmt(s.bookings)} bookings · <Printer size={11} /> {setup.station_printers?.[s.id]?.name}
                  </small>
                </div>
                {setup.can.settings && (
                  <Button className="secondary small" aria-label={"Edit " + s.name} onClick={() => setStation(s)}>
                    <Pencil size={14} />
                  </Button>
                )}
              </article>
            ))}
          </div>
        ) : (
          <Empty title="No sub-parishes yet" description="Add chapels, sub-parishes or mission stations that take their own bookings." icon={MapPin} />
        )}
      </section>
      {type && (
        <TypeForm
          type={type}
          onClose={() => setType(null)}
          onSaved={() => {
            setType(null);
            reload();
            notify("Booking type saved.");
          }}
        />
      )}
      {station && (
        <StationForm
          station={station}
          onClose={() => setStation(null)}
          onSaved={() => {
            setStation(null);
            reload();
            notify("Sub-parish saved.");
          }}
        />
      )}
    </>
  );
}
function TypeForm({ type, onClose, onSaved }: { type: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>({ name: "", receipt_title: "", ...type, default_amount: Number(type.default_amount) || "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  const toggle = (k: string, list: "fields" | "required") =>
    setV((x) => {
      const has = x[list].includes(k);
      const next = has ? x[list].filter((f: string) => f !== k) : [...x[list], k];
      return list === "fields" && has ? { ...x, fields: next, required: x.required.filter((f: string) => f !== k) } : list === "required" && !has ? { ...x, required: next, fields: x.fields.includes(k) ? x.fields : [...x.fields, k] } : { ...x, [list]: next };
    });
  return (
    <Modal title={type.id ? `Edit ${type.name}` : "New booking type"} subtitle="Bookings & receipts" onClose={onClose} wide>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await write(type.id ? "/bookings/types/" + type.id : "/bookings/types", { ...v, default_amount: Number(v.default_amount) || 0, sort_order: Number(v.sort_order) || 0 }, type.id ? "PATCH" : "POST");
            onSaved();
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="form-grid">
          <Field label="Name *">
            <input required maxLength={120} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Feast Prasudhenthi" />
          </Field>
          <Field label="Receipt title *" hint="Printed in the receipt heading.">
            <input required maxLength={120} value={v.receipt_title} onChange={(e) => set("receipt_title", e.target.value)} />
          </Field>
          <Field label="Kind">
            <select value={v.category} onChange={(e) => set("category", e.target.value)}>
              {bookingCategories.map((c) => (
                <option key={c} value={c}>
                  {categoryLabels[c]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Suggested amount (₹)" hint="Filled in automatically; the office can change it.">
            <input type="number" min={0} step="0.01" value={v.default_amount} onChange={(e) => set("default_amount", e.target.value)} />
          </Field>
          <Field label="Order in the list">
            <input type="number" min={0} max={9999} value={v.sort_order} onChange={(e) => set("sort_order", e.target.value)} />
          </Field>
          <label className="bk-paynow">
            <input type="checkbox" checked={v.needs_schedule} onChange={(e) => set("needs_schedule", e.target.checked)} />
            <span>
              <strong>Needs a date</strong>
              <small>The date of the Mass, ceremony or function is required.</small>
            </span>
          </label>
          <label className="bk-paynow">
            <input type="checkbox" checked={v.active} onChange={(e) => set("active", e.target.checked)} />
            <span>
              <strong>Offered</strong>
              <small>Turn off to stop new bookings of this type. Old bookings stay.</small>
            </span>
          </label>
        </div>
        <h3 className="bk-subhead">Details asked on the booking</h3>
        <div className="bk-field-picks">
          {detailKeys.map((k) => (
            <div key={k} className={"bk-field-pick" + (v.fields.includes(k) ? " on" : "")}>
              <label>
                <input type="checkbox" checked={v.fields.includes(k)} onChange={() => toggle(k, "fields")} /> {detailFields[k].label}
              </label>
              <label className="muted">
                <input type="checkbox" checked={v.required.includes(k)} onChange={() => toggle(k, "required")} /> required
              </label>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            Save type
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function StationForm({ station, onClose, onSaved }: { station: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>({ name: "", place: "", contact: "", ...station });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  return (
    <Modal title={station.id ? `Edit ${station.name}` : "Add a sub-parish"} subtitle="Sub-parishes, chapels and mission stations" onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await write(station.id ? "/stations/" + station.id : "/stations", { name: v.name, kind: v.kind, place: v.place, contact: v.contact, status: v.status, sort_order: Number(v.sort_order) || 0 }, station.id ? "PATCH" : "POST");
            onSaved();
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="form-grid">
          <Field label="Name *">
            <input required maxLength={200} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. St. Joseph's Chapel" />
          </Field>
          <Field label="Kind">
            <select value={v.kind} onChange={(e) => set("kind", e.target.value)}>
              {stationKinds.map((k) => (
                <option key={k} value={k}>
                  {stationKindLabels[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Place">
            <input maxLength={300} value={v.place} onChange={(e) => set("place", e.target.value)} />
          </Field>
          <Field label="Contact">
            <input maxLength={200} value={v.contact} onChange={(e) => set("contact", e.target.value)} placeholder="Person in charge, phone" />
          </Field>
          <Field label="Order in the list">
            <input type="number" min={0} max={9999} value={v.sort_order} onChange={(e) => set("sort_order", e.target.value)} />
          </Field>
          {station.id && (
            <Field label="Status">
              <select value={v.status} onChange={(e) => set("status", e.target.value)}>
                <option value="active">Active</option>
                <option value="inactive">Inactive (no new bookings)</option>
              </select>
            </Field>
          )}
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ======================================================================= parish overview widget
export function BookingsWidget() {
  const { navigate, can } = useApp();
  const { data, error } = useData("/bookings/summary");
  if (error) return null;
  return (
    <section className="panel bk-widget" aria-label="Bookings and receipts">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">BOOKINGS & RECEIPTS</p>
          <h2>Offerings at the parish office</h2>
        </div>
        <button className="text-button" onClick={() => navigate("Bookings & receipts")}>
          {can("bookings.manage") ? "New booking" : "Open"} <Plus size={15} />
        </button>
      </div>
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="bk-widget-stats">
            <div>
              <small>Today</small>
              <strong>{rupeesShort(data.totals.today)}</strong>
              <span>{fmt(data.totals.today_receipts)} receipts</span>
            </div>
            <div>
              <small>This month</small>
              <strong>{rupeesShort(data.totals.month)}</strong>
              <span>{fmt(data.totals.month_receipts)} receipts</span>
            </div>
            <div>
              <small>Payment due</small>
              <strong>{fmt(data.totals.due_count)}</strong>
              <span>{rupeesShort(data.totals.due)}</span>
            </div>
          </div>
          {data.upcoming.length > 0 ? (
            <ul className="bk-upcoming compact">
              {data.upcoming.slice(0, 4).map((b: Row) => (
                <li key={b.id}>
                  <button onClick={() => navigate("Bookings & receipts")}>
                    <span className="bk-date">
                      <strong>{new Date(b.service_date).getDate()}</strong>
                      <small>{new Intl.DateTimeFormat("en-IN", { month: "short" }).format(new Date(b.service_date))}</small>
                    </span>
                    <span>
                      <strong>{b.type_name}</strong>
                      <small>{[timeLabel(b.service_time), b.devotee_name].filter(Boolean).join(" · ")}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small-pad">No Masses or ceremonies booked for the coming week.</p>
          )}
        </>
      )}
    </section>
  );
}

// ======================================================================= archdiocese / forane view
export function CentralBookings({ compact = false, foraneId = "" }: { compact?: boolean; foraneId?: string }) {
  const { session, refresh, navigate } = useApp();
  const fyStart = useMemo(() => {
    const d = new Date();
    const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return `${y}-04-01`;
  }, []);
  const [f, setF] = useState<Row>({ forane_id: foraneId, parish_id: "", category: "", status: "all", from: fyStart, to: "", q: "" });
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const qs = new URLSearchParams(Object.entries({ ...f, page: String(page) }).filter(([, v]) => v) as [string, string][]).toString();
  const { data, error, loading } = useData("/central/bookings?" + qs);
  const { data: foranes } = useData(!compact && session.user.role !== "forane_admin" ? "/foranes" : null);
  const set = (k: string, v: string) => {
    setF((x) => ({ ...x, [k]: v, ...(k === "forane_id" ? { parish_id: "" } : {}) }));
    setPage(1);
  };
  const openParish = (id: string) => {
    setParish(id);
    refresh();
    navigate("Bookings & receipts");
  };
  if (error) return <ErrorBox error={error} />;
  const t = data?.totals;
  const cats = data?.by_category || [];
  const catMax = Math.max(1, ...cats.map((c: Row) => c.collected || c.bookings));
  if (compact)
    return (
      <section className="panel bk-widget" aria-label="Bookings and collections">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">BOOKINGS & RECEIPTS · FY FROM {date(fyStart).toUpperCase()}</p>
            <h2>Collections across your parishes</h2>
          </div>
          <button className="text-button" onClick={() => navigate("Bookings & receipts")}>
            Open
          </button>
        </div>
        {!data ? (
          <Loading />
        ) : (
          <div className="bk-widget-stats">
            <div>
              <small>Collected</small>
              <strong>{rupeesShort(t.collected)}</strong>
              <span>{fmt(t.receipts)} receipts</span>
            </div>
            <div>
              <small>Payment due</small>
              <strong>{rupeesShort(t.due)}</strong>
              <span>{fmt(t.due_count)} bookings</span>
            </div>
            <div>
              <small>Parishes</small>
              <strong>{fmt(t.parishes)}</strong>
              <span>with bookings</span>
            </div>
          </div>
        )}
      </section>
    );
  return (
    <>
      <SectionHeading
        eyebrow={session.user.role === "forane_admin" ? "FORANE · BOOKINGS & RECEIPTS" : "ARCHDIOCESE · BOOKINGS & RECEIPTS"}
        title="Offerings and collections in every parish."
        description="Bookings, receipts and dues of each parish and sub-parish in your jurisdiction. Open a parish to see its full booking register."
      />
      <div className="bk-filters bk-filter-row">
        {foranes?.items && (
          <label className="field compact">
            <span>Forane</span>
            <select value={f.forane_id} onChange={(e) => set("forane_id", e.target.value)}>
              <option value="">All foranes</option>
              {foranes.items
                .filter((x: Row) => x.status === "active")
                .map((x: Row) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label className="field compact">
          <span>Parish</span>
          <select value={f.parish_id} onChange={(e) => set("parish_id", e.target.value)}>
            <option value="">All parishes</option>
            {(data?.by_parish || []).map((p: Row) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field compact">
          <span>Kind</span>
          <select value={f.category} onChange={(e) => set("category", e.target.value)}>
            <option value="">All kinds</option>
            {bookingCategories.map((c) => (
              <option key={c} value={c}>
                {categoryLabels[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="field compact">
          <span>Status</span>
          <select value={f.status} onChange={(e) => set("status", e.target.value)}>
            <option value="all">All</option>
            <option value="paid">Paid</option>
            <option value="booked">Payment due</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
        <label className="field compact">
          <span>Booked from</span>
          <input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
        </label>
        <label className="field compact">
          <span>To</span>
          <input type="date" value={f.to} onChange={(e) => set("to", e.target.value)} />
        </label>
      </div>
      {loading && !data ? (
        <Loading />
      ) : (
        data && (
          <>
            <section className="stats-grid bk-stats" aria-label="Totals">
              {[
                { label: "Collected", value: t.collected, detail: `${fmt(t.receipts)} receipts`, icon: Wallet, color: "green", money: true },
                { label: "Payment due", value: t.due, detail: `${fmt(t.due_count)} bookings`, icon: HandCoins, color: "orange", money: true },
                { label: "Bookings", value: t.count, detail: `${fmt(t.cancelled)} cancelled`, icon: ReceiptText, color: "blue", money: false },
                { label: "Parishes", value: t.parishes, detail: "with bookings in this period", icon: Church, color: "purple", money: false },
              ].map((s) => (
                <div key={s.label} className="stat-card static">
                  <div>
                    <span>{s.label}</span>
                    <span className={"stat-icon " + s.color}>
                      <s.icon size={20} />
                    </span>
                  </div>
                  <strong>
                    <CountUp value={s.value} format={s.money ? rupeesShort : undefined} />
                  </strong>
                  <p>{s.detail}</p>
                </div>
              ))}
            </section>
            <div className="bk-grid wide-left">
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>By parish</h2>
                    <p>Select a parish to see its church and sub-parishes.</p>
                  </div>
                </div>
                {data.by_parish.length ? (
                  <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
                    <table className="bk-table">
                      <thead>
                        <tr>
                          <th>PARISH</th>
                          <th className="num">BOOKINGS</th>
                          <th className="num">DUE</th>
                          <th className="num">COLLECTED</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {data.by_parish.map((p: Row) => (
                          <React.Fragment key={p.id}>
                            <tr className="clickable" onClick={() => setExpanded(expanded === p.id ? null : p.id)}>
                              <td>
                                <button className="link-button" aria-expanded={expanded === p.id} onClick={(e) => (e.stopPropagation(), setExpanded(expanded === p.id ? null : p.id))}>
                                  {p.name}
                                </button>
                                <div className="muted">{[p.forane, p.last_booking ? "last booking " + date(p.last_booking) : ""].filter(Boolean).join(" · ")}</div>
                              </td>
                              <td className="num">{fmt(p.bookings)}</td>
                              <td className="num">
                                {fmt(p.due_count)}
                                <div className="muted">{rupeesShort(p.due)}</div>
                              </td>
                              <td className="num">
                                <strong>{rupees(p.collected)}</strong>
                              </td>
                              <td>
                                <Button className="secondary small" onClick={(e) => (e.stopPropagation(), openParish(p.id))}>
                                  Open parish
                                </Button>
                              </td>
                            </tr>
                            {expanded === p.id &&
                              data.by_station
                                .filter((s: Row) => s.parish_id === p.id)
                                .map((s: Row) => (
                                  <tr key={p.id + (s.id || "main")} className="bk-subrow">
                                    <td>
                                      <MapPin size={12} /> {s.name}
                                      <span className="muted"> · {s.kind ? stationKindLabels[s.kind] : "Main church"}</span>
                                    </td>
                                    <td className="num">{fmt(s.bookings)}</td>
                                    <td className="num">{fmt(s.due_count)}</td>
                                    <td className="num">{rupees(s.collected)}</td>
                                    <td />
                                  </tr>
                                ))}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty title="No bookings in this period" description="Parish bookings appear here as soon as they are recorded." icon={ReceiptText} />
                )}
              </section>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>By kind</h2>
                    <p>Bookings and receipted collections.</p>
                  </div>
                </div>
                {cats.length ? (
                  <div className="distribution bk-types">
                    {cats.map((c: Row) => {
                      const Icon = categoryIcons[c.category] || HandHeart;
                      return (
                        <div key={c.category}>
                          <span className="bk-type-icon">
                            <Icon size={14} />
                          </span>
                          <span>
                            {c.label} <small className="muted">({fmt(c.bookings)})</small>
                          </span>
                          <strong>{rupeesShort(c.collected)}</strong>
                          <div className="bar-track">
                            <i style={{ width: `${((c.collected || c.bookings) / catMax) * 100}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="muted small-pad">Nothing yet.</p>
                )}
              </section>
            </div>
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>Recent bookings</h2>
                  <p>Every booking in the period, newest first.</p>
                </div>
              </div>
              {data.recent.length ? (
                <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
                  <table className="bk-table">
                    <thead>
                      <tr>
                        <th>NUMBER</th>
                        <th>PARISH</th>
                        <th>DEVOTEE</th>
                        <th>BOOKING</th>
                        <th className="num">AMOUNT</th>
                        <th>STATUS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent.map((b: Row) => {
                        const Icon = categoryIcons[b.category] || HandHeart;
                        return (
                          <tr key={b.id}>
                            <td>
                              <strong>{b.receipt_no || b.booking_no}</strong>
                              <div className="muted">{date(b.created_at)}</div>
                            </td>
                            <td>
                              {b.parish}
                              {b.station && (
                                <div className="muted">
                                  <MapPin size={11} /> {b.station}
                                </div>
                              )}
                            </td>
                            <td>{b.devotee_name}</td>
                            <td>
                              <span className="bk-type">
                                <Icon size={14} /> {b.type_name}
                              </span>
                            </td>
                            <td className="num">{rupees(b.amount)}</td>
                            <td>
                              <StatusBadge b={b} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="No bookings" description="Nothing matches these filters." icon={ReceiptText} />
              )}
              <Pagination data={{ total: t.count, limit: 25 }} page={page} setPage={setPage} />
            </section>
          </>
        )
      )}
    </>
  );
}

// ======================================================================= super administrator: printers
const centralSend = (path: string, body: unknown, method = "POST") => write(path, body, method, "Receipt printer settings by the super administrator");
export function PrinterSettings() {
  const { notify, session } = useApp();
  const ro = Boolean(session.read_only);
  const { data, error, reload } = useData("/printers");
  const [editing, setEditing] = useState<Row | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data: parishes, reload: reloadParishes } = useData(`/printers/parishes?q=${encodeURIComponent(query)}`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const profiles: Row[] = data.profiles;
  const assigned = (scope: string, id: string) =>
    data.assignments.find((a: Row) => a.scope === scope && ({ archdiocese: a.archdiocese_id, forane: a.forane_id, parish: a.parish_id, station: a.station_id } as Row)[scope] === id)?.profile_id || "";
  const assign = async (scope: string, target_id: string, profile_id: string) => {
    setErr("");
    try {
      await centralSend("/printers/assignments", { scope, target_id, profile_id: profile_id || null }, "PUT");
      reload();
      reloadParishes();
      notify(profile_id ? "Printer chosen." : "Printer removed; the next level applies.");
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const Picker = ({ scope, id, label, inherit }: { scope: string; id: string; label: string; inherit: string }) => (
    <select aria-label={label} disabled={ro} value={assigned(scope, id)} onChange={(e) => assign(scope, id, e.target.value)}>
      <option value="">{inherit}</option>
      {profiles.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <SectionHeading
        eyebrow="SUPER ADMINISTRATOR · RECEIPT PRINTERS"
        title="The right receipt for every counter."
        description="Keep the receipt printers used in the archdiocese and choose the default for each archdiocese, forane, parish and sub-parish. The most specific choice applies."
        action={
          !ro && (
            <Button className="primary" onClick={() => setEditing({ paper: "thermal_80", copies: 1, auto_print: true, show_logo: true, is_default: false })}>
              <Plus size={17} /> Add printer
            </Button>
          )
        }
      />
      <ErrorBox error={err} />
      <p className="notice info">
        <Info size={15} /> Order of choice: sub-parish → parish → forane → archdiocese → system default. Receipts are laid out for the chosen paper. Browsers ask which printer to use; set
        the counter printer as the computer’s default printer so staff only press Print.
      </p>
      <div className="bk-printer-grid">
        {profiles.map((p) => (
          <article key={p.id} className={"bk-printer" + (p.is_default ? " default" : "")}>
            <div className={"bk-paper paper-" + p.paper} aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <div>
              <h3>
                {p.name} {p.is_default && <span className="badge active">System default</span>}
              </h3>
              <p>{paperFormats[p.paper as keyof typeof paperFormats]?.label}</p>
              <small className="muted">
                {[p.device, p.copies > 1 ? `${p.copies} copies` : "", p.auto_print ? "prints directly" : "opens for preview", `used in ${fmt(p.assigned)} place${p.assigned === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
              </small>
              <div className="bk-printer-actions">
                <a className="button secondary small" href={`/api/v1/printers/${p.id}/sample`} target="_blank" rel="noopener">
                  <ReceiptText size={14} /> Sample receipt
                </a>
                <a className="button secondary small" href={`/api/v1/printers/${p.id}/sample?kind=slip`} target="_blank" rel="noopener">
                  Booking slip
                </a>
                {!ro && (
                  <Button className="secondary small" onClick={() => setEditing(p)}>
                    <Pencil size={14} /> Edit
                  </Button>
                )}
                {!p.is_default && !ro && (
                  <Button
                    className={"small " + (confirm === p.id ? "danger" : "secondary")}
                    onClick={async () => {
                      if (confirm !== p.id) return setConfirm(p.id);
                      try {
                        await centralSend("/printers/" + p.id, {}, "DELETE");
                        setConfirm("");
                        reload();
                        reloadParishes();
                        notify("Printer removed.");
                      } catch (e: any) {
                        setErr(e.message);
                      }
                    }}
                  >
                    {confirm === p.id ? "Click to confirm" : "Remove"}
                  </Button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
      <div className="bk-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Archdiocese defaults</h2>
              <p>Used by every parish of the archdiocese unless a forane or parish has its own.</p>
            </div>
          </div>
          <div className="bk-assign-list scroll" tabIndex={0} role="region" aria-label="Archdioceses">
            {data.archdioceses.map((a: Row) => (
              <label key={a.id} className="bk-assign">
                <span>
                  <Landmark size={15} /> {a.name}
                </span>
                <Picker scope="archdiocese" id={a.id} label={"Printer for " + a.name} inherit="System default" />
              </label>
            ))}
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Foranes</h2>
              <p>A forane's printer applies to its parishes without their own.</p>
            </div>
          </div>
          <div className="bk-assign-list scroll" tabIndex={0} role="region" aria-label="Foranes">
            {data.foranes.map((fo: Row) => (
              <label key={fo.id} className="bk-assign">
                <span>
                  <Star size={15} /> {fo.name}
                </span>
                <Picker scope="forane" id={fo.id} label={"Printer for " + fo.name} inherit="Archdiocese default" />
              </label>
            ))}
            {!data.foranes.length && <p className="muted small-pad">No foranes yet.</p>}
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Parishes and sub-parishes</h2>
            <p>Find a parish to choose its printer and the printers of its sub-parishes and chapels.</p>
          </div>
          <label className="report-search">
            <Search size={16} />
            <input aria-label="Find a parish" placeholder="Parish name or code" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        {!parishes ? (
          <Loading />
        ) : parishes.items.length ? (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
            <table className="bk-table">
              <thead>
                <tr>
                  <th>PARISH / SUB-PARISH</th>
                  <th>PRINTER IN USE</th>
                  <th>CHOOSE PRINTER</th>
                </tr>
              </thead>
              <tbody>
                {parishes.items.map((p: Row) => (
                  <React.Fragment key={p.id}>
                    <tr>
                      <td>
                        <strong>{p.name}</strong>
                        <div className="muted">{[p.code, p.forane].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td>
                        {p.printer.name}
                        <div className="muted">{p.printer.source}</div>
                      </td>
                      <td>
                        <Picker scope="parish" id={p.id} label={"Printer for " + p.name} inherit="Use forane / archdiocese printer" />
                      </td>
                    </tr>
                    {p.stations.map((s: Row) => (
                      <tr key={s.id} className="bk-subrow">
                        <td>
                          <MapPin size={12} /> {s.name}
                          <span className="muted"> · {stationKindLabels[s.kind]}</span>
                        </td>
                        <td>
                          {s.printer.name}
                          <div className="muted">{s.printer.source}</div>
                        </td>
                        <td>
                          <Picker scope="station" id={s.id} label={"Printer for " + s.name} inherit="Use the parish printer" />
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No parish found" description="Try another name or parish code." icon={Church} />
        )}
      </section>
      {editing && (
        <PrinterForm
          printer={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
            reloadParishes();
            notify("Printer saved.");
          }}
        />
      )}
    </>
  );
}
function PrinterForm({ printer, onClose, onSaved }: { printer: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>({ name: "", device: "", header_note: "", footer_note: "", notes: "", ...printer });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  return (
    <Modal title={printer.id ? `Edit ${printer.name}` : "Add a receipt printer"} subtitle="Receipt printers" onClose={onClose} wide>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          const body = Object.fromEntries(["name", "device", "paper", "copies", "auto_print", "show_logo", "header_note", "footer_note", "is_default", "notes"].map((k) => [k, v[k]]));
          body.copies = Number(body.copies) || 1;
          try {
            await centralSend(printer.id ? "/printers/" + printer.id : "/printers", body, printer.id ? "PATCH" : "POST");
            onSaved();
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBox error={err} />
        <div className="form-grid">
          <Field label="Name *" hint="As the office knows it, e.g. Counter thermal printer.">
            <input required maxLength={120} value={v.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field label="Printer model / location">
            <input maxLength={200} value={v.device} onChange={(e) => set("device", e.target.value)} placeholder="e.g. TVS RP 3220 at the parish office" />
          </Field>
        </div>
        <div className="bk-paper-pick" role="radiogroup" aria-label="Paper">
          {paperKeys.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={v.paper === k} className={v.paper === k ? "selected" : ""} onClick={() => set("paper", k)}>
              <span className={"bk-paper paper-" + k} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>{paperFormats[k].label}</span>
            </button>
          ))}
        </div>
        <div className="form-grid">
          {v.paper !== "a4_duplicate" && (
            <Field label="Copies of each receipt" hint="E.g. devotee copy and office copy.">
              <select value={v.copies} onChange={(e) => set("copies", Number(e.target.value))}>
                <option value={1}>1 copy</option>
                <option value={2}>2 copies (devotee + office)</option>
                <option value={3}>3 copies (devotee + office + accounts)</option>
              </select>
            </Field>
          )}
          <Field label="Line under the parish name">
            <input maxLength={200} value={v.header_note} onChange={(e) => set("header_note", e.target.value)} placeholder="e.g. Marian pilgrim centre" />
          </Field>
          <Field label="Footer message">
            <input maxLength={300} value={v.footer_note} onChange={(e) => set("footer_note", e.target.value)} placeholder="e.g. Thank you. May God bless you." />
          </Field>
          <label className="bk-paynow">
            <input type="checkbox" checked={v.auto_print} onChange={(e) => set("auto_print", e.target.checked)} />
            <span>
              <strong>Print directly</strong>
              <small>Open the print window straight away (otherwise the receipt opens for preview).</small>
            </span>
          </label>
          <label className="bk-paynow">
            <input type="checkbox" checked={v.show_logo} onChange={(e) => set("show_logo", e.target.checked)} />
            <span>
              <strong>Print the parish emblem</strong>
              <small>The IHS mark beside the parish name.</small>
            </span>
          </label>
          <label className="bk-paynow">
            <input type="checkbox" checked={v.is_default} onChange={(e) => set("is_default", e.target.checked)} />
            <span>
              <strong>System default</strong>
              <small>Used wherever no printer has been chosen.</small>
            </span>
          </label>
        </div>
        <Field label="Notes">
          <textarea rows={2} maxLength={1000} value={v.notes} onChange={(e) => set("notes", e.target.value)} />
        </Field>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary" busy={busy}>
            Save printer
          </Button>
        </div>
      </form>
    </Modal>
  );
}
