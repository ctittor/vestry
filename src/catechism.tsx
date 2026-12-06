import React, { useEffect, useMemo, useState } from "react";
import {
  GraduationCap,
  Users,
  UserRound,
  BookMarked,
  ClipboardList,
  Plus,
  Pencil,
  Search,
  Check,
  ChevronRight,
  Printer,
  CalendarCheck,
  Award,
  ArrowUpRight,
  Link2,
  Info,
  Phone,
  Mail,
  BookOpen,
  School,
  RefreshCw,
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
  Pagination,
  ProfilePhoto,
  Avatar,
  fmt,
  date,
  ageFrom,
  CountUp,
} from "./ui";

export const standardLabel = (n: number) => (n === 0 ? "Nursery" : `Standard ${n}`);
const className = (c: Row) => (c.standard === null || c.standard === undefined ? "Not enrolled" : standardLabel(c.standard) + (c.division ? " " + c.division : ""));
const isoToday = () => new Date().toISOString().slice(0, 10);
const genderLabel = (g: string) => (g === "male" ? "Boy" : g === "female" ? "Girl" : "—");
const milestoneKinds = [
  ["baptism", "Baptism", "B"],
  ["holy_communion", "First Holy Communion", "HC"],
  ["confirmation", "Confirmation", "C"],
];
/** Sacramental milestones read from the parish registers (approved = completed). */
function Sacraments({ person, items, compact = false }: { person?: string | null; items: Row[]; compact?: boolean }) {
  if (!person)
    return compact ? (
      <span className="sacrament-badges muted" title="Not linked to the parish member register">
        Not linked
      </span>
    ) : (
      <div className="notice">
        <Link2 size={18} />
        <p>Link this profile to the parish member register to see baptism, First Holy Communion and confirmation records.</p>
      </div>
    );
  const state = (kind: string) => {
    const list = items.filter((i) => i.kind === kind);
    const done = list.find((i) => ["approved", "corrected"].includes(i.status));
    return done ? { s: "done", e: done } : list.length ? { s: "pending", e: list[0] } : { s: "missing", e: null };
  };
  if (compact)
    return (
      <span className="sacrament-badges">
        {milestoneKinds.map(([k, label, abbr]) => {
          const st = state(k);
          return (
            <span key={k} className={"sacrament-badge " + st.s} title={`${label}: ${st.s === "done" ? "recorded " + (st.e?.event_date || "") : st.s === "pending" ? "awaiting approval" : "not found in this parish register"}`}>
              {abbr}
              {st.s === "done" ? "✓" : st.s === "pending" ? "…" : ""}
            </span>
          );
        })}
      </span>
    );
  return (
    <div className="sacrament-timeline">
      {milestoneKinds.map(([k, label]) => {
        const st = state(k);
        return (
          <div key={k} className={"sacrament-step " + st.s}>
            <span className="sacrament-dot">{st.s === "done" ? <Check size={14} /> : null}</span>
            <div>
              <strong>{label}</strong>
              <small>
                {st.s === "done"
                  ? `${st.e!.event_date || "Date not recorded"} · ${st.e!.entry_no}${st.e!.minister ? " · " + st.e!.minister : ""}`
                  : st.s === "pending"
                    ? "Entry awaiting approval in the parish register"
                    : "Not found in this parish’s registers"}
              </small>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------- Cross-parish overview for central offices ----------------
function CatechismOverview() {
  const { data, error, loading } = useData("/catechism/overview");
  return (
    <>
      <SectionHeading eyebrow="CATECHISM · ACROSS PARISHES" title="Faith formation overview" description="Students, teachers and classes in every parish within your scope. Select a parish from the directory to open its catechism." />
      <ErrorBox error={error} />
      {loading ? (
        <Loading />
      ) : (
        <>
          <section className="stats-grid">
            {[
              ["Students", data?.totals.students, GraduationCap, "green"],
              ["Teachers", data?.totals.teachers, UserRound, "orange"],
              ["Classes this year", data?.totals.classes, School, "blue"],
              ["Parishes", data?.items.length, BookOpen, "purple"],
            ].map(([l, v, I, c]: any) => (
              <div key={l} className="stat-card static">
                <div>
                  <span>{l}</span>
                  <span className={"stat-icon " + c}>
                    <I size={20} />
                  </span>
                </div>
                <strong><CountUp value={v} /></strong>
              </div>
            ))}
          </section>
          <section className="panel">
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>PARISH</th>
                    <th>FORANE</th>
                    <th>YEAR</th>
                    <th>STUDENTS</th>
                    <th>TEACHERS</th>
                    <th>CLASSES</th>
                    <th>TEXTBOOKS PENDING</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.items.map((p: Row) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.name}</strong>
                      </td>
                      <td>{p.forane || "—"}</td>
                      <td>{p.year || "Not set up"}</td>
                      <td>{fmt(p.students)}</td>
                      <td>{fmt(p.teachers)}</td>
                      <td>{fmt(p.classes)}</td>
                      <td>{p.textbooks_pending ? <span className="badge submitted">{fmt(p.textbooks_pending)}</span> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}

// ---------------- Parish catechism workspace ----------------
const tabs = [
  ["overview", "Overview", GraduationCap],
  ["classes", "Classes", School],
  ["students", "Students", Users],
  ["teachers", "Teachers", UserRound],
  ["exams", "Exams & results", Award],
  ["profile", "My profile", UserRound],
] as const;
export function Catechism() {
  const { session } = useApp();
  if (!session.tenant) return <CatechismOverview />;
  return <ParishCatechism />;
}
function ParishCatechism() {
  const [tab, setTab] = useState<string>("overview");
  const [yearId, setYearId] = useState("");
  const [openClass, setOpenClass] = useState<string | null>(null);
  const [openStudent, setOpenStudent] = useState<string | null>(null);
  const [yearForm, setYearForm] = useState<Row | null>(null);
  const { data, error, loading, reload } = useData("/catechism/summary" + (yearId ? "?year=" + yearId : ""));
  const year = data?.year;
  const manage = Boolean(data?.can_manage);
  if (loading && !data) return <Loading />;
  return (
    <>
      <SectionHeading
        eyebrow="CATECHISM · FAITH FORMATION"
        title={manage ? "Catechism" : "My catechism classes"}
        description={manage ? "Classes, students, teachers, examinations, textbooks and attendance — linked to the parish registers." : "Record attendance, marks and textbooks for your class. Other classes of the parish are open to view."}
        action={
          <div className="heading-actions">
            {data?.years?.length > 0 && (
              <select aria-label="Academic year" value={year?.id || ""} onChange={(e) => setYearId(e.target.value)}>
                {data!.years.map((y: Row) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                    {y.is_current ? " (current)" : ""}
                  </option>
                ))}
              </select>
            )}
            {manage && (
              <Button className="secondary" onClick={() => setYearForm({ is_current: !data?.years?.length })}>
                <Plus size={16} /> Academic year
              </Button>
            )}
          </div>
        }
      />
      <ErrorBox error={error} />
      {!data?.years?.length ? (
        <Empty
          title="Set up the catechism"
          description={manage ? "Create the current academic year to begin adding classes, teachers and students." : "The parish office has not set up the catechism yet."}
          icon={GraduationCap}
          action={manage && <Button className="primary" onClick={() => setYearForm({ is_current: true, label: `${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(2)}` })}>Create academic year</Button>}
        />
      ) : (
        <>
          <div className="module-tabs" role="tablist" aria-label="Catechism sections">
            {tabs
              .filter(([k]) => (manage ? k !== "profile" || data?.teacher_id : k !== "teachers" && (k !== "profile" || data?.teacher_id)))
              .map(([k, label, Icon]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "selected" : ""} onClick={() => setTab(k)}>
                  <Icon size={16} /> {label}
                </button>
              ))}
          </div>
          {tab === "overview" && <CatechismHome data={data!} onClass={setOpenClass} onTab={setTab} />}
          {tab === "classes" && <ClassList data={data!} year={year} onClass={setOpenClass} reload={reload} />}
          {tab === "students" && <StudentList data={data!} year={year} onStudent={setOpenStudent} />}
          {tab === "teachers" && manage && <TeacherList />}
          {tab === "exams" && <ExamList data={data!} year={year} />}
          {tab === "profile" && data?.teacher_id && <TeacherSelf />}
        </>
      )}
      {openClass && <ClassDetail id={openClass} years={data?.years || []} onClose={() => { setOpenClass(null); reload(); }} onStudent={setOpenStudent} />}
      {openStudent && <StudentProfile id={openStudent} onClose={() => setOpenStudent(null)} />}
      {yearForm && (
        <YearForm
          initial={yearForm}
          onClose={() => setYearForm(null)}
          onSaved={(id) => {
            setYearForm(null);
            setYearId(id);
            reload();
          }}
        />
      )}
    </>
  );
}
function YearForm({ initial, onClose, onSaved }: { initial: Row; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState<Row>(initial);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <Modal title="Academic year" subtitle="Catechism years usually run June to March." onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = initial.id ? await patch("/catechism/years/" + initial.id, v) : await post("/catechism/years", v);
            onSaved(r.id);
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
            <Field label="Label *">
              <input required value={v.label || ""} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="2026-27" />
            </Field>
            <Field label="Starts">
              <input type="date" value={v.starts_on || ""} onChange={(e) => setV({ ...v, starts_on: e.target.value })} />
            </Field>
            <Field label="Ends">
              <input type="date" value={v.ends_on || ""} onChange={(e) => setV({ ...v, ends_on: e.target.value })} />
            </Field>
          </div>
          <label className="inline-check">
            <input type="checkbox" checked={Boolean(v.is_current)} onChange={(e) => setV({ ...v, is_current: e.target.checked })} /> This is the current academic year
          </label>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} className="primary">
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function ClassCard({ c, onClass }: { c: Row; onClass: (id: string) => void }) {
  return (
    <button className={"class-card" + (c.editable ? "" : " view-only")} onClick={() => onClass(c.id)}>
      <span className="class-std">{c.standard === 0 ? "N" : c.standard}</span>
      <span className="class-info">
        <strong>
          {className(c)} {c.editable === true && c.mine && <span className="mine-pill">My class</span>}
        </strong>
        <small>{c.class_teacher ? "Class teacher: " + c.class_teacher : "No class teacher assigned"}</small>
        <span className="progress" aria-label={`${c.textbooks} of ${c.students} textbooks issued`}>
          <i style={{ width: (c.students ? (c.textbooks / c.students) * 100 : 0) + "%" }} />
        </span>
        <small>
          {fmt(c.students)} students · {fmt(c.textbooks)} textbooks
        </small>
      </span>
      <ChevronRight size={16} />
    </button>
  );
}
function CatechismHome({ data, onClass, onTab }: { data: Row; onClass: (id: string) => void; onTab: (t: string) => void }) {
  const teacher = !data.can_manage;
  const mine: Row[] = teacher ? data.classes.filter((c: Row) => c.editable).map((c: Row) => ({ ...c, mine: true })) : [];
  const counted: Row[] = teacher ? mine : data.classes;
  const students = counted.reduce((a: number, c: Row) => a + c.students, 0);
  const books = counted.reduce((a: number, c: Row) => a + c.textbooks, 0);
  return (
    <>
      <section className="stats-grid" aria-label="Catechism statistics">
        {[
          [teacher ? "Students in my class" : "Enrolled this year", students, GraduationCap, "green", "students", teacher ? "Students you teach this year" : `${fmt(data.counts.boys)} boys · ${fmt(data.counts.girls)} girls`],
          teacher
            ? ["My classes", mine.length, UserRound, "orange", "classes", mine.length ? mine.map(className).join(", ") : "No class assigned yet"]
            : ["Teachers", data.counts.teachers, UserRound, "orange", "teachers", "Active catechism teachers"],
          ["Classes in the parish", data.classes.length, School, "blue", "classes", data.year?.label],
          ["Textbooks distributed", `${fmt(books)} / ${fmt(students)}`, BookMarked, "purple", "students", students - books ? `${fmt(students - books)} still to receive` : "Every student has a textbook"],
        ].map(([l, v, I, c, t, d]: any) => (
          <button key={l} className="stat-card" onClick={() => onTab(t)}>
            <div>
              <span>{l}</span>
              <span className={"stat-icon " + c}>
                <I size={20} />
              </span>
            </div>
            <strong>{typeof v === "number" ? <CountUp value={v} /> : v}</strong>
            <p>{d}</p>
          </button>
        ))}
      </section>
      <div className="dashboard-grid">
        <section className="panel">
          {teacher && (
            <>
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">IN YOUR CHARGE</p>
                  <h2>My classes · {data.year?.label}</h2>
                  <p>View and update students, attendance, marks and textbooks.</p>
                </div>
              </div>
              <div className="class-grid">
                {mine.map((c: Row) => (
                  <ClassCard key={c.id} c={c} onClass={onClass} />
                ))}
                {!mine.length && <Empty title="No class assigned" description="The catechism office has not assigned you to a class this year." icon={School} />}
              </div>
            </>
          )}
          <div className="panel-heading">
            <div>
              {teacher && <p className="eyebrow">VIEW ONLY</p>}
              <h2>{teacher ? "Other classes in the parish" : `Classes · ${data.year?.label}`}</h2>
              <p>{teacher ? "Open any class to view its students. Changes are made by that class’s teacher." : "Open a class for its roster, attendance, marks and textbooks."}</p>
            </div>
          </div>
          <div className="class-grid">
            {data.classes
              .filter((c: Row) => !teacher || !c.editable)
              .map((c: Row) => (
                <ClassCard key={c.id} c={c} onClass={onClass} />
              ))}
            {!data.classes.length && <Empty title="No classes yet" description="Add classes for this academic year from the Classes tab." icon={School} />}
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">EXAMINATIONS</p>
              <h2>Results at a glance</h2>
            </div>
          </div>
          {data.exams.length ? (
            <ul className="exam-summary">
              {data.exams.map((x: Row) => {
                const rate = x.written ? Math.round((x.passed / x.written) * 100) : 0;
                return (
                  <li key={x.id}>
                    <span className="exam-ring" style={{ ["--p" as any]: rate }}>
                      <b>{x.written ? rate + "%" : "—"}</b>
                    </span>
                    <span>
                      <strong>{x.name}</strong>
                      <small>
                        {x.exam_date ? date(x.exam_date) + " · " : ""}
                        {fmt(x.passed)} passed of {fmt(x.written)} written
                      </small>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted">No examinations recorded for this year.</p>
          )}
          <Button className="secondary full" onClick={() => onTab("exams")}>
            Open exams & results
          </Button>
        </section>
      </div>
    </>
  );
}
function ClassList({ data, year, onClass, reload }: { data: Row; year: Row; onClass: (id: string) => void; reload: () => void }) {
  const [form, setForm] = useState<Row | null>(null);
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Classes · {year?.label}</h2>
          <p>Standards and divisions with their class teachers.</p>
        </div>
        {data.can_manage && (
          <Button className="primary" onClick={() => setForm({ year_id: year.id, standard: 1, division: "" })}>
            <Plus size={16} /> Add class
          </Button>
        )}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>CLASS</th>
              <th>CLASS TEACHER</th>
              <th>STUDENTS</th>
              <th>TEXTBOOKS</th>
              <th>SCHEDULE / ROOM</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.classes.map((c: Row) => (
              <tr key={c.id}>
                <td>
                  <button className="link-button" onClick={() => onClass(c.id)}>
                    <strong>{className(c)}</strong>
                  </button>
                  {!data.can_manage && c.editable && <span className="mine-pill">My class</span>}
                </td>
                <td>{c.class_teacher || <span className="muted">Not assigned</span>}</td>
                <td>
                  {fmt(c.students)}
                  {c.capacity ? ` / ${c.capacity}` : ""}
                </td>
                <td>
                  {fmt(c.textbooks)} / {fmt(c.students)}
                </td>
                <td>{[c.schedule, c.room].filter(Boolean).join(" · ") || "—"}</td>
                <td className="row-actions">
                  {data.can_manage && (
                    <button className="icon-button" aria-label={"Edit " + className(c)} onClick={() => setForm(c)}>
                      <Pencil size={16} />
                    </button>
                  )}
                  <button className="icon-button" aria-label={"Open " + className(c)} onClick={() => onClass(c.id)}>
                    <ChevronRight size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.classes.length && <Empty title="No classes" description="Add standards and divisions for this academic year." icon={School} />}
      {form && (
        <ClassForm
          initial={form}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
          }}
        />
      )}
    </section>
  );
}
function ClassForm({ initial, onClose, onSaved }: { initial: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>(initial);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <Modal title={initial.id ? "Edit class" : "Add a class"} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const body = { year_id: v.year_id, standard: Number(v.standard), division: v.division || "", room: v.room || "", schedule: v.schedule || "", capacity: v.capacity || null };
            if (initial.id) await patch("/catechism/classes/" + initial.id, body);
            else await post("/catechism/classes", body);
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
            <Field label="Standard *">
              <select value={v.standard} onChange={(e) => setV({ ...v, standard: e.target.value })}>
                {Array.from({ length: 13 }, (_, i) => (
                  <option key={i} value={i}>
                    {standardLabel(i)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Division" hint="A, B, C… leave blank if there is one division.">
              <input maxLength={10} value={v.division || ""} onChange={(e) => setV({ ...v, division: e.target.value.toUpperCase() })} />
            </Field>
            <Field label="Schedule">
              <input value={v.schedule || ""} onChange={(e) => setV({ ...v, schedule: e.target.value })} placeholder="Sunday 08:30–09:45" />
            </Field>
            <Field label="Room">
              <input value={v.room || ""} onChange={(e) => setV({ ...v, room: e.target.value })} />
            </Field>
            <Field label="Capacity">
              <input type="number" min={1} max={500} value={v.capacity || ""} onChange={(e) => setV({ ...v, capacity: e.target.value })} />
            </Field>
          </div>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} className="primary">
            Save class
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- Class detail ----------------
function ClassDetail({ id, years, onClose, onStudent }: { id: string; years: Row[]; onClose: () => void; onStudent: (id: string) => void }) {
  const { data: c, error, loading, reload } = useData("/catechism/classes/" + id);
  const [view, setView] = useState("roster");
  const [assign, setAssign] = useState(false);
  const [enroll, setEnroll] = useState(false);
  const { notify } = useApp();
  const current = c?.teachers?.filter((t: Row) => !t.end_date) || [];
  const history = c?.teachers?.filter((t: Row) => t.end_date) || [];
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => setSelected([]), [c]);
  const books = async (issued: boolean) => {
    try {
      const r = await post(`/catechism/classes/${id}/textbooks`, { enrollment_ids: selected, issued });
      notify(`${r.updated} textbook records updated.`);
      reload();
    } catch (err: any) {
      notify(err.message);
    }
  };
  return (
    <Modal title={c?.name || "Class"} subtitle={c ? `${c.year_label}${c.schedule ? " · " + c.schedule : ""}${c.room ? " · " + c.room : ""}` : undefined} onClose={onClose} wide>
      {loading && !c ? (
        <Loading />
      ) : (
        <div className="modal-body">
          <ErrorBox error={error} />
          {c && (
            <>
              <div className="teacher-strip">
                {current.length ? (
                  current.map((t: Row) => (
                    <span key={t.id} className="teacher-chip">
                      <Avatar path={`/catechism/teachers/${t.teacher_id}/photo`} name={t.name} version={t.photo_version} size={32} />
                      <span>
                        <strong>{t.name}</strong>
                        <small>
                          {t.role === "class_teacher" ? "Class teacher" : "Assistant"} since {date(t.start_date)}
                        </small>
                      </span>
                      {c.can_manage && (
                        <button
                          className="text-button"
                          onClick={async () => {
                            if (!confirm(`End ${t.name}'s assignment to this class today?`)) return;
                            await post(`/catechism/assignments/${t.id}/end`, {});
                            reload();
                          }}
                        >
                          End
                        </button>
                      )}
                    </span>
                  ))
                ) : (
                  <span className="muted">No teacher in charge yet.</span>
                )}
                {c.can_manage && (
                  <Button className="secondary small" onClick={() => setAssign(true)}>
                    <RefreshCw size={15} /> {current.some((t: Row) => t.role === "class_teacher") ? "Change class teacher" : "Assign teacher"}
                  </Button>
                )}
              </div>
              {history.length > 0 && (
                <details className="history-details">
                  <summary>Previous teachers ({history.length})</summary>
                  <ul>
                    {history.map((t: Row) => (
                      <li key={t.id}>
                        {t.name} — {t.role === "class_teacher" ? "class teacher" : "assistant"}, {date(t.start_date)} to {date(t.end_date)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="segmented" role="group" aria-label="Class sections">
                {[
                  ["roster", "Students"],
                  ["attendance", "Attendance"],
                  ["marks", "Marks"],
                  ...(c.can_manage ? [["promote", "Year-end promotion"]] : []),
                ].map(([k, l]) => (
                  <button key={k} className={view === k ? "selected" : ""} aria-pressed={view === k} onClick={() => setView(k)}>
                    {l}
                  </button>
                ))}
              </div>
              {view === "roster" && (
                <>
                  <div className="list-toolbar">
                    <span className="muted">
                      {fmt(c.students.length)} students · {fmt(c.students.filter((s: Row) => s.textbook_issued).length)} textbooks issued
                    </span>
                    <div className="toolbar-actions">
                      {c.can_edit && selected.length > 0 && (
                        <>
                          <Button className="secondary small" onClick={() => books(true)}>
                            <BookMarked size={15} /> Mark textbook issued ({selected.length})
                          </Button>
                          <Button className="secondary small" onClick={() => books(false)}>
                            Not issued
                          </Button>
                        </>
                      )}
                      {c.can_manage && (
                        <Button className="secondary small" onClick={() => setEnroll(true)}>
                          <Plus size={15} /> Enrol student
                        </Button>
                      )}
                      <Button className="secondary small" onClick={() => window.print()}>
                        <Printer size={15} /> Print
                      </Button>
                    </div>
                  </div>
                  {!c.can_edit && (
                    <div className="notice">
                      <Info size={18} />
                      <p>You are viewing another teacher’s class. Only its class teacher or the catechism office can make changes.</p>
                    </div>
                  )}
                  <div className="table-scroll print-area">
                    <table className="roster-table">
                      <thead>
                        <tr>
                          <th className={c.can_edit ? "" : "sr-only"}>
                            <input
                              disabled={!c.can_edit}
                              type="checkbox"
                              aria-label="Select all students"
                              checked={selected.length > 0 && selected.length === c.students.length}
                              onChange={(e) => setSelected(e.target.checked ? c.students.map((s: Row) => s.enrollment_id) : [])}
                            />
                          </th>
                          <th>ROLL</th>
                          <th>STUDENT</th>
                          <th>AGE</th>
                          <th>PARENT / GUARDIAN</th>
                          <th>SACRAMENTS</th>
                          <th>TEXTBOOK</th>
                          <th>ATTENDANCE</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.students.map((s: Row) => (
                          <tr key={s.enrollment_id}>
                            <td className={c.can_edit ? "" : "sr-only"}>
                              <input
                                disabled={!c.can_edit}
                                type="checkbox"
                                aria-label={"Select " + s.name}
                                checked={selected.includes(s.enrollment_id)}
                                onChange={(e) => setSelected((x) => (e.target.checked ? [...x, s.enrollment_id] : x.filter((y) => y !== s.enrollment_id)))}
                              />
                            </td>
                            <td>
                              {c.can_edit ? (
                                <input
                                  className="roll-input"
                                  aria-label={"Roll number for " + s.name}
                                  defaultValue={s.roll_no}
                                  maxLength={20}
                                  onBlur={async (e) => {
                                    if (e.target.value === s.roll_no) return;
                                    try {
                                      await patch("/catechism/enrollments/" + s.enrollment_id, { roll_no: e.target.value });
                                      notify("Roll number saved.");
                                    } catch (err: any) {
                                      notify(err.message);
                                    }
                                  }}
                                />
                              ) : (
                                s.roll_no || "—"
                              )}
                            </td>
                            <td>
                              <button className="person-cell" onClick={() => onStudent(s.id)}>
                                <Avatar path={`/catechism/students/${s.id}/photo`} name={s.name} version={s.photo_version} />
                                <span>
                                  <strong>{s.name}</strong>
                                  <small>
                                    {genderLabel(s.gender)}
                                    {s.unit_name ? " · " + s.unit_name : ""}
                                  </small>
                                </span>
                              </button>
                            </td>
                            <td>{ageFrom(s.birth_date) ?? "—"}</td>
                            <td>
                              {s.guardian_name || "—"}
                              {s.contact_phone && <small className="block">{s.contact_phone}</small>}
                            </td>
                            <td>
                              <Sacraments person={s.person_id} items={s.sacraments} compact />
                            </td>
                            <td>
                              {s.textbook_issued ? (
                                <span className="badge approved">Issued {s.textbook_issued_on ? date(s.textbook_issued_on) : ""}</span>
                              ) : (
                                <span className="badge draft">Pending</span>
                              )}
                            </td>
                            <td>{s.attendance_pct === null ? "—" : s.attendance_pct + "%"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!c.students.length && <Empty title="No students yet" description="Enrol students in this class." icon={Users} />}
                  <p className="legend muted">
                    <Info size={13} /> Sacrament badges read the parish registers: B baptism, HC First Holy Communion, C confirmation. ✓ recorded · … awaiting approval.
                  </p>
                </>
              )}
              {view === "attendance" && <Attendance classId={id} />}
              {view === "marks" && <MarksEntry classId={id} yearId={c.year_id} />}
              {view === "promote" && <Promotion cls={c} years={years} onDone={reload} />}
            </>
          )}
        </div>
      )}
      {assign && c && (
        <AssignTeacher
          classId={id}
          onClose={() => setAssign(false)}
          onSaved={() => {
            setAssign(false);
            reload();
            notify("Class teacher updated. The previous assignment is kept in the history.");
          }}
        />
      )}
      {enroll && c && (
        <EnrollStudent
          cls={c}
          onClose={() => setEnroll(false)}
          onSaved={() => {
            setEnroll(false);
            reload();
          }}
        />
      )}
    </Modal>
  );
}
function AssignTeacher({ classId, onClose, onSaved }: { classId: string; onClose: () => void; onSaved: () => void }) {
  const { data } = useData("/catechism/teachers?status=active");
  const [v, setV] = useState<Row>({ role: "class_teacher", start_date: isoToday() });
  const [error, setError] = useState("");
  return (
    <Modal title="Assign a teacher" subtitle="A new class teacher replaces the current one from the chosen date." onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await post(`/catechism/classes/${classId}/teachers`, v);
            onSaved();
          } catch (err: any) {
            setError(err.message);
          }
        }}
      >
        <div className="modal-body">
          <ErrorBox error={error} />
          <Field label="Teacher *">
            <select required value={v.teacher_id || ""} onChange={(e) => setV({ ...v, teacher_id: e.target.value })}>
              <option value="">Choose a teacher</option>
              {data?.items.map((t: Row) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.classes ? ` — now: ${t.classes}` : ""}
                </option>
              ))}
            </select>
          </Field>
          <div className="form-grid">
            <Field label="Responsibility">
              <select value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>
                <option value="class_teacher">Class teacher (in charge)</option>
                <option value="assistant">Assistant teacher</option>
              </select>
            </Field>
            <Field label="From">
              <input type="date" value={v.start_date} onChange={(e) => setV({ ...v, start_date: e.target.value })} />
            </Field>
          </div>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary">Assign</Button>
        </div>
      </form>
    </Modal>
  );
}
function EnrollStudent({ cls, onClose, onSaved }: { cls: Row; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState("");
  const { data } = useData(`/catechism/students?status=unenrolled&year=${cls.year_id}&q=${encodeURIComponent(q)}&limit=20`);
  const [create, setCreate] = useState(false);
  const [error, setError] = useState("");
  if (create) return <StudentForm initial={{ class_id: cls.id }} classes={[{ ...cls }]} onClose={onClose} onSaved={onSaved} />;
  return (
    <Modal title={"Enrol in " + cls.name} subtitle="Choose an existing student without a class this year, or add a new student." onClose={onClose}>
      <div className="modal-body">
        <ErrorBox error={error} />
        <div className="input-icon">
          <Search size={17} />
          <input autoFocus aria-label="Search students" placeholder="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ul className="pick-list">
          {data?.items.map((s: Row) => (
            <li key={s.id}>
              <button
                onClick={async () => {
                  try {
                    await post("/catechism/enrollments", { student_id: s.id, class_id: cls.id });
                    onSaved();
                  } catch (err: any) {
                    setError(err.message);
                  }
                }}
              >
                <Avatar path={`/catechism/students/${s.id}/photo`} name={s.name} version={s.photo_version} />
                <span>
                  <strong>{s.name}</strong>
                  <small>{[s.house_name, s.guardian_name].filter(Boolean).join(" · ")}</small>
                </span>
                <Plus size={16} />
              </button>
            </li>
          ))}
          {data && !data.items.length && <li className="muted">No unenrolled students match.</li>}
        </ul>
      </div>
      <div className="modal-actions">
        <Button className="primary" onClick={() => setCreate(true)}>
          <Plus size={16} /> New student
        </Button>
      </div>
    </Modal>
  );
}
function Attendance({ classId }: { classId: string }) {
  const [day, setDay] = useState(isoToday());
  const { data, loading, reload } = useData(`/catechism/classes/${classId}/attendance?date=${day}`);
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const { notify } = useApp();
  useEffect(() => {
    if (data) setMarks(Object.fromEntries(data.items.map((i: Row) => [i.enrollment_id, i.present ?? true])));
  }, [data]);
  const present = Object.values(marks).filter(Boolean).length;
  return (
    <div className="attendance">
      <div className="list-toolbar">
        <Field label="Class day">
          <input type="date" max={isoToday()} value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <span className="attendance-count">
          <CalendarCheck size={16} /> {present} present · {Object.keys(marks).length - present} absent
        </span>
        {data?.can_edit !== false && (
        <div className="toolbar-actions">
          <Button className="secondary small" onClick={() => setMarks(Object.fromEntries(Object.keys(marks).map((k) => [k, true])))}>
            All present
          </Button>
          <Button
            className="primary small"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/catechism/classes/${classId}/attendance`, {
                  method: "PUT",
                  body: JSON.stringify({ date: day, records: Object.entries(marks).map(([enrollment_id, p]) => ({ enrollment_id, present: p })) }),
                });
                notify("Attendance saved.");
                reload();
              } catch (err: any) {
                notify(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Check size={15} /> Save attendance
          </Button>
        </div>
        )}
      </div>
      {loading ? (
        <Loading />
      ) : (
        <div className="attendance-grid">
          {data?.items.map((i: Row) => (
            <button key={i.enrollment_id} disabled={data?.can_edit === false} className={"attendance-card " + (i.present === null && data?.can_edit === false ? "unrecorded" : marks[i.enrollment_id] ? "present" : "absent")} aria-pressed={marks[i.enrollment_id]} onClick={() => setMarks((m) => ({ ...m, [i.enrollment_id]: !m[i.enrollment_id] }))}>
              <span className="roll">{i.roll_no || "•"}</span>
              <span>{i.name}</span>
              <b>{i.present === null && data?.can_edit === false ? "Not recorded" : marks[i.enrollment_id] ? "Present" : "Absent"}</b>
            </button>
          ))}
        </div>
      )}
      {data?.sessions?.length > 0 && (
        <p className="muted">
          Recent class days: {data!.sessions.map((s: Row) => `${date(s.date)} (${s.present}/${s.total})`).join(" · ")}
        </p>
      )}
    </div>
  );
}
function MarksEntry({ classId, yearId }: { classId: string; yearId: string }) {
  const { data: exams } = useData("/catechism/exams?year=" + yearId);
  const [examId, setExamId] = useState("");
  const exam = examId || exams?.items?.[exams.items.length - 1]?.id || "";
  const { data, loading, reload } = useData(exam ? `/catechism/exams/${exam}/marks?class_id=${classId}` : null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const { notify } = useApp();
  useEffect(() => {
    if (data) setRows(data.items.map((i: Row) => ({ ...i, score: i.score === null ? "" : Number(i.score) })));
  }, [data]);
  if (exams && !exams.items.length) return <Empty title="No examinations yet" description="The catechism office adds examinations under Exams & results." icon={Award} />;
  const max = Number(data?.exam?.max_marks || 100),
    pass = Number(data?.exam?.pass_marks || 0);
  return (
    <div>
      <div className="list-toolbar">
        <Field label="Examination">
          <select value={exam} onChange={(e) => setExamId(e.target.value)}>
            {exams?.items.map((x: Row) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        {data && (
          <span className="muted">
            Maximum {max} · Pass {pass}
          </span>
        )}
        {data?.can_edit !== false && <Button
          className="primary small"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/catechism/exams/${exam}/marks`, {
                method: "PUT",
                body: JSON.stringify({ class_id: classId, marks: rows.map((r) => ({ enrollment_id: r.enrollment_id, score: r.score === "" ? null : Number(r.score), absent: Boolean(r.absent), remarks: r.remarks || "" })) }),
              });
              notify("Marks saved.");
              reload();
            } catch (err: any) {
              notify(err.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Check size={15} /> Save marks
        </Button>}
      </div>
      {loading ? (
        <Loading />
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>ROLL</th>
                <th>STUDENT</th>
                <th>SCORE</th>
                <th>ABSENT</th>
                <th>RESULT</th>
                <th>REMARKS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const result = r.absent ? "absent" : r.score === "" ? "" : Number(r.score) >= pass ? "pass" : "fail";
                return (
                  <tr key={r.enrollment_id}>
                    <td>{r.roll_no || "—"}</td>
                    <td>{r.name}</td>
                    <td>
                      <input
                        className="score-input"
                        type="number"
                        min={0}
                        max={max}
                        step="0.5"
                        aria-label={"Score for " + r.name}
                        disabled={r.absent || data?.can_edit === false}
                        value={r.score}
                        onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, score: e.target.value } : y)))}
                      />
                    </td>
                    <td>
                      <input type="checkbox" disabled={data?.can_edit === false} aria-label={r.name + " absent"} checked={Boolean(r.absent)} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, absent: e.target.checked, score: "" } : y)))} />
                    </td>
                    <td>{result === "pass" ? <span className="badge approved">Passed</span> : result === "fail" ? <span className="badge rejected">Not passed</span> : result === "absent" ? <span className="badge draft">Absent</span> : "—"}</td>
                    <td>
                      <input disabled={data?.can_edit === false} aria-label={"Remarks for " + r.name} value={r.remarks || ""} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, remarks: e.target.value } : y)))} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
function Promotion({ cls, years, onDone }: { cls: Row; years: Row[]; onDone: () => void }) {
  const next = years.filter((y) => y.id !== cls.year_id);
  const [target, setTarget] = useState(next[0]?.id || "");
  const { data: exams } = useData("/catechism/exams?year=" + cls.year_id);
  const final = exams?.items?.find((x: Row) => x.kind === "final") || exams?.items?.[exams.items.length - 1];
  const { data: marks } = useData(final ? `/catechism/exams/${final.id}/marks?class_id=${cls.id}` : null);
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { notify } = useApp();
  useEffect(() => {
    const byEnrollment = Object.fromEntries((marks?.items || []).map((m: Row) => [m.enrollment_id, m]));
    setDecisions(
      Object.fromEntries(
        cls.students
          .filter((s: Row) => s.enrollment_status === "enrolled")
          .map((s: Row) => {
            const m = byEnrollment[s.enrollment_id];
            const passed = m && !m.absent && m.score !== null && Number(m.score) >= Number(final?.pass_marks || 0);
            return [s.enrollment_id, cls.standard >= 12 ? (passed || !m ? "completed" : "retained") : passed || !m ? "promoted" : "retained"];
          }),
      ),
    );
  }, [marks, cls]);
  if (!next.length) return <Empty title="Add the next academic year" description="Create the next academic year and its classes, then return here to promote students." icon={ArrowUpRight} />;
  const pending = cls.students.filter((s: Row) => s.enrollment_status === "enrolled");
  return (
    <div>
      <div className="notice">
        <Info size={18} />
        <p>
          Suggestions use {final ? `“${final.name}”` : "no exam (all promoted)"}: students who passed move to {standardLabel(Math.min(12, cls.standard + 1))} in the chosen year, others repeat. Adjust any decision before confirming.
        </p>
      </div>
      <ErrorBox error={error} />
      <div className="list-toolbar">
        <Field label="Move to academic year">
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            {next.map((y) => (
              <option key={y.id} value={y.id}>
                {y.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {pending.length ? (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>STUDENT</th>
                  <th>DECISION</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((s: Row) => (
                  <tr key={s.enrollment_id}>
                    <td>{s.name}</td>
                    <td>
                      <select aria-label={"Decision for " + s.name} value={decisions[s.enrollment_id] || "promoted"} onChange={(e) => setDecisions((d) => ({ ...d, [s.enrollment_id]: e.target.value }))}>
                        {cls.standard < 12 && <option value="promoted">Promote to next standard</option>}
                        <option value="retained">Repeat this standard</option>
                        <option value="completed">Completed catechism</option>
                        <option value="transferred">Transferred to another parish</option>
                        <option value="discontinued">Discontinued</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            className="primary"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const r = await post(`/catechism/classes/${cls.id}/promote`, { target_year_id: target, decisions: Object.entries(decisions).map(([enrollment_id, decision]) => ({ enrollment_id, decision })) });
                notify(`Promotion recorded: ${r.promoted} promoted, ${r.retained} repeating, ${r.completed} completed.`);
                onDone();
              } catch (err: any) {
                setError(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <ArrowUpRight size={16} /> Confirm promotion
          </Button>
        </>
      ) : (
        <p className="muted">Every student in this class already has a year-end decision.</p>
      )}
    </div>
  );
}

// ---------------- Students ----------------
function StudentList({ data, year, onStudent }: { data: Row; year: Row; onStudent: (id: string) => void }) {
  const [f, setF] = useState<Row>({ q: "", class_id: "", gender: "", status: "", textbook: "", unit_id: "", mine: data.can_manage ? "" : "1" });
  const [page, setPage] = useState(1);
  const [create, setCreate] = useState(false);
  const qs = new URLSearchParams({ ...f, year: year?.id || "", page: String(page) }).toString();
  const { data: list, error, loading, reload } = useData("/catechism/students?" + qs);
  const set = (k: string, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setPage(1);
  };
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Students</h2>
          <p>{list ? `${fmt(list.total)} matching students` : "Loading…"}</p>
        </div>
        {data.can_manage && (
          <Button className="primary" onClick={() => setCreate(true)}>
            <Plus size={16} /> Add student
          </Button>
        )}
      </div>
      <div className="list-toolbar filters">
        <div className="input-icon">
          <Search size={17} />
          <input aria-label="Search students" placeholder="Name, admission no., parent or house" value={f.q} onChange={(e) => set("q", e.target.value)} />
        </div>
        <select aria-label="Class" value={f.class_id} onChange={(e) => set("class_id", e.target.value)}>
          <option value="">All classes</option>
          {data.classes.map((c: Row) => (
            <option key={c.id} value={c.id}>
              {className(c)}
            </option>
          ))}
        </select>
        {!data.can_manage && (
          <div className="segmented" role="group" aria-label="Which students">
            <button className={f.mine ? "selected" : ""} aria-pressed={Boolean(f.mine)} onClick={() => set("mine", "1")}>
              My class
            </button>
            <button className={!f.mine ? "selected" : ""} aria-pressed={!f.mine} onClick={() => set("mine", "")}>
              Whole parish
            </button>
          </div>
        )}
        <select aria-label="Gender" value={f.gender} onChange={(e) => set("gender", e.target.value)}>
          <option value="">Boys & girls</option>
          <option value="male">Boys</option>
          <option value="female">Girls</option>
        </select>
        <select aria-label="Textbook" value={f.textbook} onChange={(e) => set("textbook", e.target.value)}>
          <option value="">Any textbook status</option>
          <option value="issued">Textbook issued</option>
          <option value="pending">Textbook pending</option>
        </select>
        {data.can_manage && (
          <select aria-label="Student status" value={f.status} onChange={(e) => set("status", e.target.value)}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="unenrolled">Active, not enrolled this year</option>
            <option value="completed">Completed</option>
            <option value="transferred">Transferred</option>
            <option value="discontinued">Discontinued</option>
          </select>
        )}
      </div>
      <ErrorBox error={error} />
      {loading && !list ? (
        <Loading />
      ) : list?.items.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>STUDENT</th>
                <th>CLASS</th>
                <th>AGE</th>
                <th>PARENT / GUARDIAN</th>
                <th>HOUSE · UNIT</th>
                <th>TEXTBOOK</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((s: Row) => (
                <tr key={s.id}>
                  <td>
                    <button className="person-cell" onClick={() => onStudent(s.id)}>
                      <Avatar path={`/catechism/students/${s.id}/photo`} name={s.name} version={s.photo_version} />
                      <span>
                        <strong>{s.name}</strong>
                        <small>
                          {genderLabel(s.gender)}
                          {s.admission_no ? " · " + s.admission_no : ""}
                          {s.status !== "active" ? " · " + s.status : ""}
                          {!data.can_manage && !s.can_edit ? " · view only" : ""}
                        </small>
                      </span>
                    </button>
                  </td>
                  <td>{s.class_name ? <span className="register-tag">{s.class_name}</span> : <span className="muted">Not enrolled</span>}</td>
                  <td>{ageFrom(s.birth_date) ?? "—"}</td>
                  <td>
                    {s.guardian_name || "—"}
                    {s.contact_phone && <small className="block">{s.contact_phone}</small>}
                  </td>
                  <td>
                    {s.house_name || "—"}
                    {s.unit_name && <small className="block">{s.unit_name}</small>}
                  </td>
                  <td>{s.enrollment_id ? s.textbook_issued ? <span className="badge approved">Issued</span> : <span className="badge draft">Pending</span> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No students found" description="Adjust the filters or add a student." icon={GraduationCap} />
      )}
      <Pagination data={list} page={page} setPage={setPage} />
      {create && (
        <StudentForm
          initial={{}}
          classes={data.classes}
          onClose={() => setCreate(false)}
          onSaved={() => {
            setCreate(false);
            reload();
          }}
        />
      )}
    </section>
  );
}
/** Search the parish member register and pre-fill catechism profiles from a member and household. */
function MemberLink({ onPick }: { onPick: (m: Row) => void }) {
  const [q, setQ] = useState("");
  const { data } = useData(q.trim().length >= 2 ? "/catechism/member-lookup?q=" + encodeURIComponent(q) : null);
  return (
    <div className="member-link">
      <Field label="Link to parish member register" hint="Fills details from the member and household, and connects sacrament records.">
        <div className="input-icon">
          <Link2 size={16} />
          <input placeholder="Search by member name or membership number" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </Field>
      {data?.items?.length > 0 && (
        <ul className="pick-list">
          {data!.items.map((m: Row) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(m);
                  setQ("");
                }}
              >
                <span>
                  <strong>{m.name}</strong>
                  <small>{[m.membership_no, m.household_name, m.unit_name].filter(Boolean).join(" · ")}</small>
                </span>
                <Link2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
function StudentForm({ initial, classes, onClose, onSaved, limited = false }: { initial: Row; classes: Row[]; onClose: () => void; onSaved: () => void; limited?: boolean }) {
  const { session } = useApp();
  const [v, setV] = useState<Row>({ gender: "", status: "active", ...initial });
  const [linked, setLinked] = useState<string>(initial.member_name || "");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  const t = (k: string, label: string, props: Row = {}) => (
    <Field label={label}>
      <input value={v[k] || ""} onChange={(e) => set(k, e.target.value)} {...props} />
    </Field>
  );
  return (
    <Modal title={initial.id ? "Edit student" : "Add a student"} subtitle="Student, parent and contact details." onClose={onClose} wide>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const body: Row = {};
            for (const k of ["name", "person_id", "unit_id", "admission_no", "gender", "birth_date", "guardian_name", "guardian_relation", "contact_phone", "house_name", "address", "status", "notes"]) body[k] = v[k] ?? "";
            if (initial.id) await patch("/catechism/students/" + initial.id, body);
            else await post("/catechism/students", { ...body, class_id: v.class_id || null, roll_no: v.roll_no || "" });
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
          {initial.id && <ProfilePhoto path={`/catechism/students/${initial.id}/photo`} name={initial.name} version={initial.photo_version} editable />}
          {limited ? (
            <div className="notice">
              <Info size={17} />
              <p>As class teacher you can correct the student’s details. Enrolment status and the member-register link are managed by the catechism office.</p>
            </div>
          ) : v.person_id ? (
            <div className="notice success">
              <Link2 size={17} /> Linked to parish member <strong>{linked || "record"}</strong>.
              <button type="button" className="text-button" onClick={() => set("person_id", null)}>
                Unlink
              </button>
            </div>
          ) : (
            <MemberLink
              onPick={(m) => {
                setLinked(m.name);
                setV((x) => ({
                  ...x,
                  person_id: m.id,
                  name: x.name || m.name,
                  gender: x.gender || m.gender || "",
                  birth_date: x.birth_date || (m.date_precision === "exact" ? m.birth_date : ""),
                  house_name: x.house_name || m.household_name || "",
                  address: x.address || m.address || "",
                  unit_id: x.unit_id || m.unit_id || "",
                  contact_phone: x.contact_phone || m.contact || m.phone || "",
                  guardian_name: x.guardian_name || m.guardians || "",
                }));
              }}
            />
          )}
          <div className="form-grid">
            {t("name", "Student name *", { required: true, maxLength: 200 })}
            <Field label="Gender">
              <select value={v.gender} onChange={(e) => set("gender", e.target.value)}>
                <option value="">—</option>
                <option value="male">Boy</option>
                <option value="female">Girl</option>
              </select>
            </Field>
            <Field label={"Date of birth" + (ageFrom(v.birth_date) !== null ? ` (age ${ageFrom(v.birth_date)})` : "")}>
              <input type="date" max={isoToday()} value={v.birth_date || ""} onChange={(e) => set("birth_date", e.target.value)} />
            </Field>
            {t("admission_no", "Admission number")}
            {t("guardian_name", "Parent / guardian name")}
            <Field label="Relationship">
              <select value={v.guardian_relation || ""} onChange={(e) => set("guardian_relation", e.target.value)}>
                <option value="">—</option>
                {(session.value_lists?.guardian_relations || ["Father", "Mother", "Guardian", "Grandparent", "Other"]).map((r: string) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </Field>
            {t("contact_phone", "Contact number", { type: "tel" })}
            {t("house_name", "House name")}
            {!initial.id && (
              <Field label="Class this year">
                <select value={v.class_id || ""} onChange={(e) => set("class_id", e.target.value)}>
                  <option value="">Enrol later</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {className(c)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!initial.id && v.class_id && t("roll_no", "Roll number")}
            {initial.id && !limited && (
              <Field label="Status">
                <select value={v.status} onChange={(e) => set("status", e.target.value)}>
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                  <option value="transferred">Transferred</option>
                  <option value="discontinued">Discontinued</option>
                </select>
              </Field>
            )}
          </div>
          <Field label="Address / location">
            <textarea rows={2} value={v.address || ""} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <UnitSelect value={v.unit_id || ""} onChange={(id) => set("unit_id", id)} />
          <Field label="Notes">
            <textarea rows={2} value={v.notes || ""} onChange={(e) => set("notes", e.target.value)} />
          </Field>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} className="primary">
            <Check size={16} /> Save student
          </Button>
        </div>
      </form>
    </Modal>
  );
}
/** Parish units for catechism profiles. */
function UnitSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data } = useData("/catechism/units");
  if (!data?.items) return null;
  return (
    <Field label="Unit">
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not recorded</option>
        {data.items.map((u: Row) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
function StudentProfile({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: s, error, loading, reload } = useData("/catechism/students/" + id);
  const [edit, setEdit] = useState(false);
  const { can, navigate } = useApp();
  if (edit && s) return <StudentForm initial={s} classes={[]} limited={!s.can_manage} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />;
  return (
    <Modal title={s?.name || "Student"} subtitle={s ? [s.admission_no, s.enrollments?.[0]?.class_name, s.enrollments?.[0]?.year_label].filter(Boolean).join(" · ") : undefined} onClose={onClose} wide>
      {loading && !s ? (
        <Loading />
      ) : (
        <div className="modal-body">
          <ErrorBox error={error} />
          {s && (
            <>
              <div className="profile-head">
                <ProfilePhoto path={`/catechism/students/${id}/photo`} name={s.name} version={s.photo_version} editable={s.can_edit} onSaved={reload} />
                <dl className="detail-grid">
                  {[
                    ["Age", ageFrom(s.birth_date) !== null ? `${ageFrom(s.birth_date)} years (${date(s.birth_date)})` : "—"],
                    ["Gender", genderLabel(s.gender)],
                    ["Parent / guardian", [s.guardian_name, s.guardian_relation && `(${s.guardian_relation})`].filter(Boolean).join(" ") || "—"],
                    ["Contact", s.contact_phone || "—"],
                    ["House name", s.house_name || "—"],
                    ["Unit", s.unit_name || "—"],
                    ["Address", s.address || "—"],
                    ["Status", s.status],
                    ["Member register", s.member_name ? `${s.member_name} · ${s.membership_no}` : "Not linked"],
                  ].map(([l, v]) => (
                    <div key={l}>
                      <dt>{l}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <h3 className="form-section-title">Sacraments in the parish register</h3>
              <Sacraments person={s.person_id} items={s.sacraments} />
              {s.person_id && can("registers.view") && (
                <button className="text-button" onClick={() => { onClose(); navigate("Registers"); }}>
                  Open the parish registers <ChevronRight size={14} />
                </button>
              )}
              <h3 className="form-section-title">Catechism history</h3>
              {s.enrollments.length ? (
                <div className="timeline">
                  {s.enrollments.map((e: Row) => (
                    <div key={e.id}>
                      <span className="timeline-mark" />
                      <strong>
                        {e.year_label} · {e.class_name} <Badge status={e.status === "enrolled" ? "draft" : e.status === "promoted" || e.status === "completed" ? "approved" : "submitted"} label={e.status} />
                      </strong>
                      <p>
                        {e.class_teacher ? "Class teacher " + e.class_teacher + " · " : ""}
                        Textbook {e.textbook_issued ? "issued" + (e.textbook_issued_on ? " " + date(e.textbook_issued_on) : "") : "not issued"}
                        {e.attendance_pct !== null ? ` · Attendance ${e.attendance_pct}%` : ""}
                      </p>
                      {e.marks.length > 0 && (
                        <div className="mark-chips">
                          {e.marks.map((m: Row, i: number) => (
                            <span key={i} className={"mark-chip " + (m.absent ? "absent" : m.passed ? "pass" : "fail")}>
                              {m.exam}: {m.absent ? "Absent" : `${Number(m.score)}/${Number(m.max)}`}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">Not enrolled in any class yet.</p>
              )}
            </>
          )}
        </div>
      )}
      {s?.can_edit ? (
        <div className="modal-actions">
          <Button className="primary" onClick={() => setEdit(true)}>
            <Pencil size={16} /> Edit student
          </Button>
        </div>
      ) : s ? (
        <div className="modal-actions">
          <span className="muted">View only — this student is in another teacher’s class.</span>
        </div>
      ) : null}
    </Modal>
  );
}

// ---------------- Teachers ----------------
function TeacherList() {
  const [q, setQ] = useState(""),
    [status, setStatus] = useState("active");
  const { data, error, loading, reload } = useData(`/catechism/teachers?q=${encodeURIComponent(q)}&status=${status}`);
  const [open, setOpen] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Teachers</h2>
          <p>Catechism teachers, their classes and contact details.</p>
        </div>
        <Button className="primary" onClick={() => setCreate(true)}>
          <Plus size={16} /> Add teacher
        </Button>
      </div>
      <div className="list-toolbar">
        <div className="input-icon">
          <Search size={17} />
          <input aria-label="Search teachers" placeholder="Search teachers" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select aria-label="Teacher status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="">All</option>
        </select>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : (
        <div className="teacher-grid">
          {data?.items.map((t: Row) => (
            <button key={t.id} className="teacher-card" onClick={() => setOpen(t.id)}>
              <Avatar path={`/catechism/teachers/${t.id}/photo`} name={t.name} version={t.photo_version} size={56} />
              <span>
                <strong>{t.name}</strong>
                <small>{t.classes || "No class assigned"}</small>
                <small>
                  {t.phone || "No phone"}
                  {t.joining_year ? " · since " + t.joining_year : ""}
                </small>
              </span>
              {t.has_login && <span className="login-pill">Login</span>}
            </button>
          ))}
          {data && !data.items.length && <Empty title="No teachers" description="Add catechism teachers to assign them to classes." icon={UserRound} />}
        </div>
      )}
      {open && <TeacherProfile id={open} onClose={() => { setOpen(null); reload(); }} />}
      {create && <TeacherForm initial={{ status: "active", gender: "" }} onClose={() => setCreate(false)} onSaved={() => { setCreate(false); reload(); }} />}
    </section>
  );
}
function TeacherForm({ initial, onClose, onSaved }: { initial: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>(initial);
  const [linked, setLinked] = useState(initial.member_name || "");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  const t = (k: string, label: string, props: Row = {}) => (
    <Field label={label}>
      <input value={v[k] || ""} onChange={(e) => set(k, e.target.value)} {...props} />
    </Field>
  );
  return (
    <Modal title={initial.id ? "Edit teacher" : "Add a teacher"} onClose={onClose} wide>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const body: Row = {};
            for (const k of ["name", "person_id", "unit_id", "gender", "birth_date", "phone", "email", "address", "house_name", "qualification", "joining_year", "status", "notes"]) body[k] = v[k] ?? "";
            if (initial.id) await patch("/catechism/teachers/" + initial.id, body);
            else await post("/catechism/teachers", body);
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
          {initial.id && <ProfilePhoto path={`/catechism/teachers/${initial.id}/photo`} name={initial.name} version={initial.photo_version} editable />}
          {v.person_id ? (
            <div className="notice success">
              <Link2 size={17} /> Linked to parish member <strong>{linked || "record"}</strong>.
              <button type="button" className="text-button" onClick={() => set("person_id", null)}>
                Unlink
              </button>
            </div>
          ) : (
            <MemberLink
              onPick={(m) => {
                setLinked(m.name);
                setV((x) => ({ ...x, person_id: m.id, name: x.name || m.name, gender: x.gender || m.gender || "", birth_date: x.birth_date || (m.date_precision === "exact" ? m.birth_date : ""), phone: x.phone || m.phone || "", email: x.email || m.email || "", house_name: x.house_name || m.household_name || "", address: x.address || m.address || "", unit_id: x.unit_id || m.unit_id || "" }));
              }}
            />
          )}
          <div className="form-grid">
            {t("name", "Name *", { required: true, maxLength: 200 })}
            <Field label="Gender">
              <select value={v.gender} onChange={(e) => set("gender", e.target.value)}>
                <option value="">—</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </Field>
            <Field label={"Date of birth" + (ageFrom(v.birth_date) !== null ? ` (age ${ageFrom(v.birth_date)})` : "")}>
              <input type="date" max={isoToday()} value={v.birth_date || ""} onChange={(e) => set("birth_date", e.target.value)} />
            </Field>
            {t("phone", "Phone", { type: "tel" })}
            {t("email", "Email", { type: "email" })}
            {t("joining_year", "Joining year", { type: "number", min: 1900, max: 2200 })}
            {t("qualification", "Qualification / training")}
            {t("house_name", "House name")}
            <Field label="Status">
              <select value={v.status} onChange={(e) => set("status", e.target.value)}>
                <option value="active">Active</option>
                <option value="inactive">Inactive (ends class assignments)</option>
              </select>
            </Field>
          </div>
          <Field label="Address">
            <textarea rows={2} value={v.address || ""} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <UnitSelect value={v.unit_id || ""} onChange={(id) => set("unit_id", id)} />
          <Field label="Notes">
            <textarea rows={2} value={v.notes || ""} onChange={(e) => set("notes", e.target.value)} />
          </Field>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} className="primary">
            <Check size={16} /> Save teacher
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function TeacherProfile({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: t, error, loading, reload } = useData("/catechism/teachers/" + id);
  const [edit, setEdit] = useState(false);
  const { can, notify } = useApp();
  if (edit && t) return <TeacherForm initial={t} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />;
  return (
    <Modal title={t?.name || "Teacher"} subtitle={t ? (t.status === "active" ? "Active catechism teacher" : "Inactive") + (t.joining_year ? " · joined " + t.joining_year : "") : undefined} onClose={onClose} wide>
      {loading && !t ? (
        <Loading />
      ) : (
        <div className="modal-body">
          <ErrorBox error={error} />
          {t && (
            <>
              <div className="profile-head">
                <ProfilePhoto path={`/catechism/teachers/${id}/photo`} name={t.name} version={t.photo_version} editable={t.can_manage} onSaved={reload} />
                <dl className="detail-grid">
                  {[
                    ["Age", ageFrom(t.birth_date) ?? "—"],
                    ["Gender", t.gender ? t.gender[0].toUpperCase() + t.gender.slice(1) : "—"],
                    ["Phone", t.phone || "—"],
                    ["Email", t.email || "—"],
                    ["House name", t.house_name || "—"],
                    ["Unit", t.unit_name || "—"],
                    ["Address", t.address || "—"],
                    ["Qualification", t.qualification || "—"],
                    ["Login", t.login_email ? `${t.login_email}${t.login_active ? "" : " (invitation pending)"}` : "No login yet"],
                  ].map(([l, v]) => (
                    <div key={l as string}>
                      <dt>{l}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="contact-row">
                {t.phone && (
                  <a className="button secondary small" href={"tel:" + t.phone}>
                    <Phone size={15} /> Call
                  </a>
                )}
                {t.email && (
                  <a className="button secondary small" href={"mailto:" + t.email}>
                    <Mail size={15} /> Email
                  </a>
                )}
                {!t.user_id && t.email && can("users.manage") && (
                  <Button
                    className="secondary small"
                    onClick={async () => {
                      try {
                        const r = await post("/invitations", { name: t.name, email: t.email, role: "catechism_teacher", catechism_teacher_id: t.id });
                        notify(r.setup_url ? "Teacher login created. Development setup link: " + r.setup_url : "Teacher login invitation prepared.");
                        reload();
                      } catch (err: any) {
                        notify(err.message);
                      }
                    }}
                  >
                    <ClipboardList size={15} /> Create teacher login
                  </Button>
                )}
              </div>
              <h3 className="form-section-title">Classes in charge</h3>
              {t.assignments.length ? (
                <div className="timeline">
                  {t.assignments.map((a: Row) => (
                    <div key={a.id}>
                      <span className="timeline-mark" />
                      <strong>
                        {a.year_label} · {a.class_name} — {a.role === "class_teacher" ? "Class teacher" : "Assistant"}
                      </strong>
                      <p>
                        {date(a.start_date)} – {a.end_date ? date(a.end_date) : "present"}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">Not assigned to a class yet.</p>
              )}
              <h3 className="form-section-title">Sacraments in the parish register</h3>
              <Sacraments person={t.person_id} items={t.sacraments} />
            </>
          )}
        </div>
      )}
      {t?.can_manage && (
        <div className="modal-actions">
          <Button className="primary" onClick={() => setEdit(true)}>
            <Pencil size={16} /> Edit teacher
          </Button>
        </div>
      )}
    </Modal>
  );
}

// ---------------- Exams ----------------
function ExamList({ data, year }: { data: Row; year: Row }) {
  const { data: exams, reload, error } = useData("/catechism/exams?year=" + year.id);
  const [form, setForm] = useState<Row | null>(null);
  const [open, setOpen] = useState<Row | null>(null);
  const [cls, setCls] = useState(data.classes[0]?.id || "");
  return (
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Examinations · {year.label}</h2>
            <p>Unit tests, term, final and diocesan examinations.</p>
          </div>
          {data.can_manage && (
            <Button className="primary" onClick={() => setForm({ year_id: year.id, kind: "term", max_marks: 100, pass_marks: 40 })}>
              <Plus size={16} /> Add exam
            </Button>
          )}
        </div>
        <ErrorBox error={error} />
        {exams?.items.length ? (
          <ul className="exam-list">
            {exams.items.map((x: Row) => (
              <li key={x.id} className={open?.id === x.id ? "selected" : ""}>
                <button onClick={() => setOpen(x)}>
                  <Award size={18} />
                  <span>
                    <strong>{x.name}</strong>
                    <small>
                      {({ unit_test: "Unit test", term: "Term exam", final: "Final exam", diocesan: "Diocesan exam" } as Row)[x.kind]}
                      {x.exam_date ? " · " + date(x.exam_date) : ""} · pass {Number(x.pass_marks)}/{Number(x.max_marks)}
                      {x.standard !== null ? " · " + standardLabel(x.standard) + " only" : ""}
                    </small>
                  </span>
                  {data.can_manage && (
                    <span
                      role="button"
                      tabIndex={0}
                      className="icon-button"
                      aria-label={"Edit " + x.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        setForm(x);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") setForm(x);
                      }}
                    >
                      <Pencil size={15} />
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No examinations" description="Add the examinations for this academic year." icon={Award} />
        )}
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Enter marks</h2>
            <p>Choose a class to record or review marks.</p>
          </div>
        </div>
        <Field label="Class">
          <select value={cls} onChange={(e) => setCls(e.target.value)}>
            {data.classes.map((c: Row) => (
              <option key={c.id} value={c.id}>
                {className(c)}
              </option>
            ))}
          </select>
        </Field>
        {cls ? <MarksEntry key={cls + (open?.id || "")} classId={cls} yearId={year.id} /> : <p className="muted">No classes.</p>}
      </section>
      {form && (
        <ExamForm
          initial={form}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
          }}
        />
      )}
    </div>
  );
}
function ExamForm({ initial, onClose, onSaved }: { initial: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>({ ...initial, max_marks: Number(initial.max_marks), pass_marks: Number(initial.pass_marks) });
  const [error, setError] = useState("");
  return (
    <Modal title={initial.id ? "Edit examination" : "Add an examination"} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const body = { year_id: v.year_id, name: v.name, kind: v.kind, exam_date: v.exam_date || null, max_marks: Number(v.max_marks), pass_marks: Number(v.pass_marks), standard: v.standard === "" || v.standard === null || v.standard === undefined ? null : Number(v.standard) };
            if (initial.id) await patch("/catechism/exams/" + initial.id, body);
            else await post("/catechism/exams", body);
            onSaved();
          } catch (err: any) {
            setError(err.message);
          }
        }}
      >
        <div className="modal-body">
          <ErrorBox error={error} />
          <div className="form-grid">
            <Field label="Name *">
              <input required value={v.name || ""} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Annual examination" />
            </Field>
            <Field label="Type">
              <select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>
                <option value="unit_test">Unit test</option>
                <option value="term">Term examination</option>
                <option value="final">Final / annual examination</option>
                <option value="diocesan">Diocesan examination</option>
              </select>
            </Field>
            <Field label="Date">
              <input type="date" value={v.exam_date || ""} onChange={(e) => setV({ ...v, exam_date: e.target.value })} />
            </Field>
            <Field label="Maximum marks">
              <input type="number" min={1} value={v.max_marks} onChange={(e) => setV({ ...v, max_marks: e.target.value })} />
            </Field>
            <Field label="Pass marks">
              <input type="number" min={0} value={v.pass_marks} onChange={(e) => setV({ ...v, pass_marks: e.target.value })} />
            </Field>
            <Field label="Applies to">
              <select value={v.standard ?? ""} onChange={(e) => setV({ ...v, standard: e.target.value })}>
                <option value="">All standards</option>
                {Array.from({ length: 13 }, (_, i) => (
                  <option key={i} value={i}>
                    {standardLabel(i)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>
        <div className="modal-actions">
          <Button type="button" className="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button className="primary">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- A teacher's own profile ----------------
function TeacherSelf() {
  const { data: t, error, loading, reload } = useData("/catechism/me");
  const [v, setV] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const { notify } = useApp();
  useEffect(() => {
    if (t) setV(t);
  }, [t]);
  if (loading && !t) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!t || !v) return null;
  const set = (k: string, val: unknown) => setV((x) => ({ ...x!, [k]: val }));
  const current = t.assignments.filter((a: Row) => !a.end_date);
  const past = t.assignments.filter((a: Row) => a.end_date);
  return (
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">MY PROFILE</p>
            <h2>{t.name}</h2>
            <p>Keep your contact details up to date for the parish office and parents.</p>
          </div>
        </div>
        <form
          className="panel-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setErr("");
            try {
              await patch("/catechism/me", {
                name: v.name,
                gender: v.gender || "",
                birth_date: v.birth_date || "",
                phone: v.phone || "",
                email: v.email || "",
                address: v.address || "",
                house_name: v.house_name || "",
                qualification: v.qualification || "",
              });
              notify("Your profile has been updated.");
              reload();
            } catch (e: any) {
              setErr(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <ErrorBox error={err} />
          <ProfilePhoto path={`/catechism/teachers/${t.id}/photo`} name={t.name} version={t.photo_version} editable size={104} />
          <div className="form-grid">
            <Field label="Name *">
              <input required maxLength={200} value={v.name || ""} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <Field label="Gender">
              <select value={v.gender || ""} onChange={(e) => set("gender", e.target.value)}>
                <option value="">—</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </Field>
            <Field label={"Date of birth" + (ageFrom(v.birth_date) !== null ? ` (age ${ageFrom(v.birth_date)})` : "")}>
              <input type="date" max={isoToday()} value={v.birth_date || ""} onChange={(e) => set("birth_date", e.target.value)} />
            </Field>
            <Field label="Phone">
              <input type="tel" value={v.phone || ""} onChange={(e) => set("phone", e.target.value)} />
            </Field>
            <Field label="Email">
              <input type="email" value={v.email || ""} onChange={(e) => set("email", e.target.value)} />
            </Field>
            <Field label="House name">
              <input value={v.house_name || ""} onChange={(e) => set("house_name", e.target.value)} />
            </Field>
            <Field label="Qualification / training">
              <input value={v.qualification || ""} onChange={(e) => set("qualification", e.target.value)} />
            </Field>
          </div>
          <Field label="Address">
            <textarea rows={2} value={v.address || ""} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <dl className="detail-grid">
            {[
              ["Unit", t.unit_name || "—"],
              ["Joining year", t.joining_year || "—"],
              ["Status", t.status],
              ["Member register", t.member_name ? `${t.member_name} · ${t.membership_no}` : "Not linked"],
            ].map(([l, val]) => (
              <div key={l}>
                <dt>{l}</dt>
                <dd>{val}</dd>
              </div>
            ))}
          </dl>
          <p className="muted">Unit, joining year, status and the member-register link are updated by the catechism office.</p>
          <Button busy={busy} className="primary">
            <Check size={16} /> Save my details
          </Button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">CLASSES</p>
            <h2>In my charge</h2>
          </div>
        </div>
        <div className="panel-pad">
          {current.length ? (
            <ul className="exam-summary">
              {current.map((a: Row) => (
                <li key={a.id}>
                  <span className="class-std">{a.standard === 0 ? "N" : a.standard}</span>
                  <span>
                    <strong>
                      {a.class_name} · {a.year_label}
                    </strong>
                    <small>
                      {a.role === "class_teacher" ? "Class teacher" : "Assistant"} since {date(a.start_date)} · {fmt(a.students)} students
                      {a.schedule ? " · " + a.schedule : ""}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">You are not assigned to a class right now.</p>
          )}
          {past.length > 0 && (
            <details className="history-details">
              <summary>Earlier classes ({past.length})</summary>
              <ul>
                {past.map((a: Row) => (
                  <li key={a.id}>
                    {a.year_label} · {a.class_name} — {date(a.start_date)} to {date(a.end_date)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <h3 className="form-section-title">My sacraments in the parish register</h3>
          <Sacraments person={t.person_id} items={t.sacraments} />
        </div>
      </section>
    </div>
  );
}
