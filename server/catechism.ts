import { Router, type Request } from "express";
import { z } from "zod";
import { scoped, audit, type DB } from "./db.js";
import { allowed, centralRole } from "./security.js";
import { officeScoped } from "./hierarchy.js";
import { photoRoutes } from "./parish-life.js";

/*
 * Catechism (faith formation) module. Each parish runs classes (standards 0–12, optional divisions) per
 * academic year. Students and teachers may be linked to the parish member register so their sacramental
 * milestones (baptism, First Holy Communion, confirmation, marriage) can be read from the registers.
 * catechism.manage — head teacher / parish office; catechism.teach — teachers, limited to their current classes.
 */
const router = Router();
const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const optionalDate = z
  .union([isoDate, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => v || null);
const optionalId = uuid
  .nullable()
  .optional()
  .or(z.literal(""))
  .transform((v) => v || null);
const short = (max = 300) => z.string().trim().max(max).default("");
const gender = z.enum(["", "male", "female"]).default("");
function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
function tenantOf(req: Request, permission = "catechism.view") {
  if (!req.user.tenant_id)
    fail(403, "Select an authorised parish before opening its catechism.");
  if (!allowed(req.user, permission))
    fail(403, "Your role does not permit this catechism action.");
  return req.user.tenant_id;
}
const log = (db: DB, req: Request, action: string, id: string | null, detail: object = {}) =>
  audit(db, req.user, action, "catechism", id, req.requestId, detail);
const sacramentKinds = ["baptism", "holy_communion", "confirmation", "marriage"];

type Scope = { teacherId: string | null; classes: string[] | null };
/**
 * Managers edit everything. A teacher may view every class and student of the parish, but may edit only
 * the classes they currently teach (scope.classes) and the students enrolled in them.
 */
async function scopeOf(db: DB, req: Request): Promise<Scope> {
  if (allowed(req.user, "catechism.manage")) return { teacherId: null, classes: null };
  // View-only roles (for example the auditor) see every class and can change none.
  if (!allowed(req.user, "catechism.teach")) return { teacherId: null, classes: [] };
  const teacher = (
    await db.query("SELECT id FROM catechism_teachers WHERE user_id=$1 AND status='active'", [req.user.id])
  ).rows[0];
  if (!teacher)
    fail(403, "Your login is not linked to an active catechism teacher profile. Ask the parish office.");
  const classes = (
    await db.query(
      "SELECT DISTINCT class_id FROM catechism_class_teachers WHERE teacher_id=$1 AND end_date IS NULL",
      [teacher.id],
    )
  ).rows.map((r) => r.class_id as string);
  return { teacherId: teacher.id, classes };
}
const classEditable = (scope: Scope, classId: string) => !scope.classes || scope.classes.includes(classId);
function assertClass(scope: Scope, classId: string) {
  if (!classEditable(scope, classId))
    fail(403, "You can view this class, but only its own class teacher can change it.");
}
async function studentEditable(db: DB, scope: Scope, studentId: string) {
  if (!scope.classes) return true;
  return Boolean(
    (
      await db.query(
        "SELECT 1 FROM catechism_enrollments WHERE student_id=$1 AND class_id=ANY($2::uuid[])",
        [studentId, scope.classes],
      )
    ).rowCount,
  );
}
async function assertStudent(db: DB, scope: Scope, studentId: string) {
  if (!(await studentEditable(db, scope, studentId)))
    fail(403, "You can view this student, but only the teacher of their class can change the details.");
}
async function currentYear(db: DB, requested?: unknown) {
  if (requested) {
    const y = (await db.query("SELECT * FROM catechism_years WHERE id=$1", [uuid.parse(requested)])).rows[0];
    if (!y) fail(404, "Academic year not found.");
    return y;
  }
  return (
    await db.query(
      "SELECT * FROM catechism_years ORDER BY is_current DESC,starts_on DESC NULLS LAST,created_at DESC LIMIT 1",
    )
  ).rows[0] as Record<string, any> | undefined;
}
/** Sacramental milestones from the parish registers for linked member records. Minimal, read-only. */
async function sacraments(db: DB, personIds: string[]) {
  const ids = personIds.filter(Boolean);
  if (!ids.length) return {} as Record<string, any[]>;
  const rows = (
    await db.query(
      `SELECT e.id,e.person_id,s.kind,s.label,e.event_date,e.entry_no,e.status,e.minister,e.place
       FROM entries e JOIN register_schemas s ON s.id=e.schema_id
       WHERE e.person_id=ANY($1::uuid[]) AND s.kind=ANY($2::text[]) AND e.status IN ('approved','corrected','submitted','draft')
       ORDER BY e.event_date NULLS LAST`,
      [ids, sacramentKinds],
    )
  ).rows;
  const out: Record<string, any[]> = {};
  for (const r of rows) (out[r.person_id] ||= []).push(r);
  return out;
}
export const standardLabel = (n: number) => (n === 0 ? "Nursery" : `Standard ${n}`);
const className = (c: { standard: number; division: string }) =>
  standardLabel(c.standard) + (c.division ? " " + c.division : "");

// ---- Overview across parishes (archdiocese / forane / super administrators) ----
router.get("/catechism/overview", async (req, res) => {
  if (!centralRole(req.user.role)) fail(403, "Only central offices can view catechism across parishes.");
  res.json(
    await officeScoped(req.user, async (db) => {
      const parishes = (
        await db.query(
          `SELECT t.id,t.name,t.code,f.name AS forane FROM tenants t LEFT JOIN foranes f ON f.id=t.forane_id
           WHERE ($1::uuid IS NULL OR t.archdiocese_id=$1) AND ($2::uuid IS NULL OR t.forane_id=$2) AND t.status<>'archived'
           ORDER BY f.name NULLS LAST,t.name LIMIT 500`,
          [req.user.archdiocese_id || null, req.user.forane_id || null],
        )
      ).rows;
      const items = [];
      for (const p of parishes) {
        await db.query("SELECT set_config('app.tenant_id',$1,true)", [p.id]);
        const r = (
          await db.query(`SELECT
            (SELECT label FROM catechism_years WHERE is_current LIMIT 1) AS year,
            (SELECT count(*)::int FROM catechism_students WHERE status='active') AS students,
            (SELECT count(*)::int FROM catechism_teachers WHERE status='active') AS teachers,
            (SELECT count(*)::int FROM catechism_classes c JOIN catechism_years y ON y.id=c.year_id AND y.is_current) AS classes,
            (SELECT count(*)::int FROM catechism_enrollments e JOIN catechism_years y ON y.id=e.year_id AND y.is_current WHERE NOT e.textbook_issued) AS textbooks_pending`)
        ).rows[0];
        items.push({ ...p, ...r });
      }
      await db.query("SELECT set_config('app.tenant_id','',true)");
      return {
        items,
        totals: items.reduce(
          (t, r) => ({
            students: t.students + r.students,
            teachers: t.teachers + r.teachers,
            classes: t.classes + r.classes,
          }),
          { students: 0, teachers: 0, classes: 0 },
        ),
      };
    }),
  );
});

// ---- Dashboard ----
router.get("/catechism/summary", async (req, res) => {
  const tenant = tenantOf(req);
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      const years = (await db.query("SELECT * FROM catechism_years ORDER BY label DESC")).rows;
      const year = await currentYear(db, req.query.year);
      const classes = year
        ? (
            await db.query(
              `SELECT c.*,
                (SELECT t.name FROM catechism_class_teachers a JOIN catechism_teachers t ON t.id=a.teacher_id WHERE a.class_id=c.id AND a.role='class_teacher' AND a.end_date IS NULL LIMIT 1) AS class_teacher,
                (SELECT count(*)::int FROM catechism_enrollments e WHERE e.class_id=c.id) AS students,
                (SELECT count(*)::int FROM catechism_enrollments e WHERE e.class_id=c.id AND e.textbook_issued) AS textbooks,
                ($2::uuid[] IS NULL OR c.id=ANY($2::uuid[])) AS editable
               FROM catechism_classes c WHERE c.year_id=$1
               ORDER BY ($2::uuid[] IS NOT NULL AND c.id=ANY($2::uuid[])) DESC,c.standard,c.division`,
              [year.id, scope.classes],
            )
          ).rows
        : [];
      const counts = (
        await db.query(`SELECT
          (SELECT count(*)::int FROM catechism_students WHERE status='active') AS students,
          (SELECT count(*)::int FROM catechism_teachers WHERE status='active') AS teachers,
          (SELECT count(*)::int FROM catechism_students WHERE status='active' AND gender='male') AS boys,
          (SELECT count(*)::int FROM catechism_students WHERE status='active' AND gender='female') AS girls`)
      ).rows[0];
      const exams = year
        ? (
            await db.query(
              `SELECT x.id,x.name,x.kind,x.exam_date,x.max_marks,x.pass_marks,
                count(m.*) FILTER (WHERE m.score IS NOT NULL AND NOT m.absent)::int AS written,
                count(m.*) FILTER (WHERE m.score>=x.pass_marks AND NOT m.absent)::int AS passed
               FROM catechism_exams x LEFT JOIN catechism_marks m ON m.exam_id=x.id
               LEFT JOIN catechism_enrollments e ON e.id=m.enrollment_id
               WHERE x.year_id=$1 AND ($2::uuid[] IS NULL OR e.class_id=ANY($2::uuid[]) OR m.exam_id IS NULL)
               GROUP BY x.id ORDER BY x.exam_date DESC NULLS LAST,x.created_at DESC LIMIT 6`,
              [year.id, scope.teacherId ? scope.classes : null],
            )
          ).rows
        : [];
      await log(db, req, "catechism.summary", year?.id || null);
      return {
        years,
        year: year || null,
        classes,
        counts,
        exams,
        teacher_id: scope.teacherId,
        can_manage: scope.classes === null,
        can_teach: allowed(req.user, "catechism.teach"),
      };
    }),
  );
});

// ---- Academic years ----
const yearSchema = z.object({
  label: z.string().trim().min(1).max(40),
  starts_on: optionalDate,
  ends_on: optionalDate,
  is_current: z.boolean().default(false),
});
router.post("/catechism/years", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const v = yearSchema.parse(req.body);
  res.status(201).json(
    await scoped(tenant, async (db) => {
      const first = !(await db.query("SELECT 1 FROM catechism_years LIMIT 1")).rowCount;
      if (v.is_current || first) await db.query("UPDATE catechism_years SET is_current=false WHERE is_current");
      const row = (
        await db.query(
          "INSERT INTO catechism_years(tenant_id,label,starts_on,ends_on,is_current) VALUES($1,$2,$3,$4,$5) RETURNING *",
          [tenant, v.label, v.starts_on, v.ends_on, v.is_current || first],
        )
      ).rows[0];
      await log(db, req, "catechism.year_create", row.id, { label: row.label });
      return row;
    }),
  );
});
router.patch("/catechism/years/:id", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const id = uuid.parse(req.params.id);
  const v = yearSchema.parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      if (v.is_current) await db.query("UPDATE catechism_years SET is_current=false WHERE is_current AND id<>$1", [id]);
      const row = (
        await db.query(
          "UPDATE catechism_years SET label=$2,starts_on=$3,ends_on=$4,is_current=$5 WHERE id=$1 RETURNING *",
          [id, v.label, v.starts_on, v.ends_on, v.is_current],
        )
      ).rows[0];
      if (!row) fail(404, "Academic year not found.");
      await log(db, req, "catechism.year_update", id, { is_current: v.is_current });
      return row;
    }),
  );
});

// ---- Classes ----
const classSchema = z.object({
  year_id: uuid,
  standard: z.coerce.number().int().min(0).max(12),
  division: z.string().trim().toUpperCase().max(10).default(""),
  room: short(120),
  schedule: short(200),
  capacity: z.coerce.number().int().min(1).max(500).nullable().optional().or(z.literal("")).transform((v) => (v === "" ? null : v ?? null)),
});
router.post("/catechism/classes", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const v = classSchema.parse(req.body);
  res.status(201).json(
    await scoped(tenant, async (db) => {
      const row = (
        await db.query(
          "INSERT INTO catechism_classes(tenant_id,year_id,standard,division,room,schedule,capacity) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
          [tenant, v.year_id, v.standard, v.division, v.room, v.schedule, v.capacity],
        )
      ).rows[0];
      await log(db, req, "catechism.class_create", row.id, { class: className(row) });
      return row;
    }),
  );
});
router.patch("/catechism/classes/:id", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const id = uuid.parse(req.params.id);
  const v = classSchema.omit({ year_id: true }).parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const row = (
        await db.query(
          "UPDATE catechism_classes SET standard=$2,division=$3,room=$4,schedule=$5,capacity=$6 WHERE id=$1 RETURNING *",
          [id, v.standard, v.division, v.room, v.schedule, v.capacity],
        )
      ).rows[0];
      if (!row) fail(404, "Class not found.");
      await log(db, req, "catechism.class_update", id);
      return row;
    }),
  );
});
router.get("/catechism/classes/:id", async (req, res) => {
  const tenant = tenantOf(req);
  const id = uuid.parse(req.params.id);
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      const cls = (
        await db.query(
          "SELECT c.*,y.label AS year_label,y.is_current FROM catechism_classes c JOIN catechism_years y ON y.id=c.year_id WHERE c.id=$1",
          [id],
        )
      ).rows[0];
      if (!cls) fail(404, "Class not found.");
      const students = (
        await db.query(
          `SELECT e.id AS enrollment_id,e.roll_no,e.status AS enrollment_status,e.textbook_issued,e.textbook_issued_on,e.textbook_note,e.remarks,
             s.id,s.name,s.gender,s.birth_date,s.guardian_name,s.contact_phone,s.house_name,s.person_id,s.photo_version,s.status,u.name AS unit_name,
             (SELECT round(100.0*count(*) FILTER (WHERE a.present)/nullif(count(*),0)) FROM catechism_attendance a WHERE a.enrollment_id=e.id)::int AS attendance_pct
           FROM catechism_enrollments e JOIN catechism_students s ON s.id=e.student_id LEFT JOIN parish_units u ON u.id=s.unit_id
           WHERE e.class_id=$1 ORDER BY nullif(regexp_replace(e.roll_no,'\\D','','g'),'')::int NULLS LAST,s.name`,
          [id],
        )
      ).rows;
      const milestones = await sacraments(db, students.map((s) => s.person_id));
      const teachers = (
        await db.query(
          `SELECT a.id,a.role,a.start_date,a.end_date,t.id AS teacher_id,t.name,t.phone,t.photo_version
           FROM catechism_class_teachers a JOIN catechism_teachers t ON t.id=a.teacher_id WHERE a.class_id=$1
           ORDER BY a.end_date IS NOT NULL,a.role,a.start_date DESC`,
          [id],
        )
      ).rows;
      await log(db, req, "catechism.class_view", id);
      return {
        ...cls,
        name: className(cls),
        students: students.map((s) => ({ ...s, sacraments: milestones[s.person_id] || [] })),
        teachers,
        can_manage: scope.classes === null,
        can_edit: classEditable(scope, id),
      };
    }),
  );
});
router.post("/catechism/classes/:id/teachers", async (req, res) => {
  // Assigning a new class teacher closes the previous assignment, preserving the history.
  const tenant = tenantOf(req, "catechism.manage");
  const id = uuid.parse(req.params.id);
  const v = z
    .object({
      teacher_id: uuid,
      role: z.enum(["class_teacher", "assistant"]).default("class_teacher"),
      start_date: optionalDate,
    })
    .parse(req.body);
  const start = v.start_date || new Date().toISOString().slice(0, 10);
  res.status(201).json(
    await scoped(tenant, async (db) => {
      const teacher = (await db.query("SELECT status FROM catechism_teachers WHERE id=$1", [v.teacher_id])).rows[0];
      if (!teacher) fail(404, "Teacher not found.");
      if (teacher.status !== "active") fail(409, "Only active teachers can take charge of a class.");
      if (v.role === "class_teacher")
        await db.query(
          "UPDATE catechism_class_teachers SET end_date=greatest(start_date,$2::date - 1) WHERE class_id=$1 AND role='class_teacher' AND end_date IS NULL",
          [id, start],
        );
      else
        await db.query(
          "UPDATE catechism_class_teachers SET end_date=greatest(start_date,$3::date - 1) WHERE class_id=$1 AND teacher_id=$2 AND end_date IS NULL",
          [id, v.teacher_id, start],
        );
      const row = (
        await db.query(
          "INSERT INTO catechism_class_teachers(tenant_id,class_id,teacher_id,role,start_date) VALUES($1,$2,$3,$4,$5) RETURNING *",
          [tenant, id, v.teacher_id, v.role, start],
        )
      ).rows[0];
      await log(db, req, "catechism.teacher_assign", id, { teacher: v.teacher_id, role: v.role });
      return row;
    }),
  );
});
router.post("/catechism/assignments/:id/end", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const id = uuid.parse(req.params.id);
  res.json(
    await scoped(tenant, async (db) => {
      const row = (
        await db.query(
          "UPDATE catechism_class_teachers SET end_date=greatest(start_date,current_date) WHERE id=$1 AND end_date IS NULL RETURNING *",
          [id],
        )
      ).rows[0];
      if (!row) fail(404, "Active assignment not found.");
      await log(db, req, "catechism.teacher_unassign", row.class_id, { assignment: id });
      return row;
    }),
  );
});

router.get("/catechism/units", async (req, res) => {
  const tenant = tenantOf(req);
  res.json(
    await scoped(tenant, async (db) => ({
      items: (await db.query("SELECT id,name FROM parish_units ORDER BY name")).rows,
    })),
  );
});
// ---- Parish member lookup (link catechism profiles to the member register) ----
router.get("/catechism/member-lookup", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const q = String(req.query.q || "").trim().slice(0, 100);
  if (q.length < 2) return res.json({ items: [] });
  res.json(
    await scoped(tenant, async (db) => {
      const items = (
        await db.query(
          `SELECT p.id,p.name,p.membership_no,p.birth_date,p.date_precision,p.gender,p.phone,p.email,
             coalesce(p.address,h.address) AS address,h.name AS household_name,h.unit_id,u.name AS unit_name,h.contact,
             (SELECT string_agg(o.name,', ') FROM persons o WHERE o.household_id=p.household_id AND o.id<>p.id AND o.relation_to_head IN ('head','father','mother','spouse','self')) AS guardians
           FROM persons p LEFT JOIN households h ON h.id=p.household_id LEFT JOIN parish_units u ON u.id=h.unit_id
           WHERE p.merged_into IS NULL AND (p.name ILIKE $1 OR p.membership_no ILIKE $1) ORDER BY p.name LIMIT 15`,
          ["%" + q + "%"],
        )
      ).rows;
      await log(db, req, "catechism.member_lookup", null, { query: q });
      return { items };
    }),
  );
});

// ---- Teachers ----
const teacherSchema = z.object({
  name: z.string().trim().min(1).max(200),
  person_id: optionalId,
  unit_id: optionalId,
  gender,
  birth_date: optionalDate,
  phone: short(60),
  email: z.union([z.email(), z.literal("")]).default(""),
  address: short(1000),
  house_name: short(200),
  qualification: short(300),
  joining_year: z.coerce.number().int().min(1900).max(2200).nullable().optional().or(z.literal("")).transform((v) => (v === "" ? null : v ?? null)),
  status: z.enum(["active", "inactive"]).default("active"),
  notes: short(4000),
});
router.get("/catechism/teachers", async (req, res) => {
  const tenant = tenantOf(req);
  const q = String(req.query.q || "").slice(0, 100);
  const status = z.enum(["", "active", "inactive"]).parse(req.query.status || "");
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      const items = (
        await db.query(
          `SELECT t.id,t.name,t.gender,t.birth_date,t.phone,t.email,t.house_name,t.joining_year,t.status,t.photo_version,t.person_id,t.user_id IS NOT NULL AS has_login,
             u.name AS unit_name,
             (SELECT string_agg(CASE WHEN c.standard=0 THEN 'Nursery' ELSE 'Std '||c.standard END || CASE WHEN c.division<>'' THEN ' '||c.division ELSE '' END || CASE WHEN a.role='assistant' THEN ' (asst.)' ELSE '' END, ', ' ORDER BY c.standard)
                FROM catechism_class_teachers a JOIN catechism_classes c ON c.id=a.class_id WHERE a.teacher_id=t.id AND a.end_date IS NULL) AS classes
           FROM catechism_teachers t LEFT JOIN parish_units u ON u.id=t.unit_id
           WHERE t.name ILIKE $1 AND ($2='' OR t.status=$2) AND ($3::uuid IS NULL OR t.id=$3)
           ORDER BY t.status,t.name LIMIT 500`,
          ["%" + q + "%", status, scope.teacherId],
        )
      ).rows;
      await log(db, req, "catechism.teachers_list", null);
      return { items, can_manage: scope.classes === null };
    }),
  );
});
async function saveTeacher(req: Request, id?: string) {
  const tenant = tenantOf(req, "catechism.manage");
  const v = teacherSchema.parse(req.body);
  return scoped(tenant, async (db) => {
    const cols = Object.keys(v) as (keyof typeof v)[];
    const values = cols.map((k) => v[k]);
    const row = id
      ? (await db.query(`UPDATE catechism_teachers SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1 RETURNING *`, [id, ...values])).rows[0]
      : (await db.query(`INSERT INTO catechism_teachers(tenant_id,${cols.join(",")}) VALUES($1,${cols.map((_, i) => "$" + (i + 2)).join(",")}) RETURNING *`, [tenant, ...values])).rows[0];
    if (!row) fail(404, "Teacher not found.");
    if (v.status === "inactive")
      await db.query("UPDATE catechism_class_teachers SET end_date=greatest(start_date,current_date) WHERE teacher_id=$1 AND end_date IS NULL", [row.id]);
    await log(db, req, id ? "catechism.teacher_update" : "catechism.teacher_create", row.id);
    return row;
  });
}
router.post("/catechism/teachers", async (req, res) => res.status(201).json(await saveTeacher(req)));
router.patch("/catechism/teachers/:id", async (req, res) => res.json(await saveTeacher(req, uuid.parse(req.params.id))));
router.get("/catechism/teachers/:id", async (req, res) => {
  const tenant = tenantOf(req);
  const id = uuid.parse(req.params.id);
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      if (scope.teacherId && scope.teacherId !== id) fail(403, "Teachers can open only their own profile.");
      const t = (
        await db.query(
          "SELECT t.*,u.name AS unit_name,p.name AS member_name,p.membership_no,usr.email AS login_email,usr.active AS login_active FROM catechism_teachers t LEFT JOIN parish_units u ON u.id=t.unit_id LEFT JOIN persons p ON p.id=t.person_id LEFT JOIN users usr ON usr.id=t.user_id WHERE t.id=$1",
          [id],
        )
      ).rows[0];
      if (!t) fail(404, "Teacher not found.");
      const assignments = (
        await db.query(
          `SELECT a.*,c.standard,c.division,y.label AS year_label FROM catechism_class_teachers a
           JOIN catechism_classes c ON c.id=a.class_id JOIN catechism_years y ON y.id=c.year_id
           WHERE a.teacher_id=$1 ORDER BY a.end_date IS NOT NULL,a.start_date DESC`,
          [id],
        )
      ).rows.map((a) => ({ ...a, class_name: className(a) }));
      const milestones = t.person_id ? (await sacraments(db, [t.person_id]))[t.person_id] || [] : [];
      await log(db, req, "catechism.teacher_view", id);
      return { ...t, assignments, sacraments: milestones, can_manage: scope.classes === null };
    }),
  );
});
photoRoutes(
  router,
  "catechism/teachers",
  "teacher",
  "catechism_teachers",
  "catechism.view",
  "catechism.teach",
  async (db, req, id) => {
    if (req.method === "GET") return;
    const scope = await scopeOf(db, req);
    if (scope.teacherId && scope.teacherId !== id) fail(403, "Teachers can change only their own photo.");
  },
);

// ---- A teacher's own profile ----
const selfSchema = teacherSchema.pick({
  name: true,
  gender: true,
  birth_date: true,
  phone: true,
  email: true,
  address: true,
  house_name: true,
  qualification: true,
});
async function ownTeacher(db: DB, req: Request) {
  const t = (
    await db.query(
      "SELECT t.*,u.name AS unit_name,p.name AS member_name,p.membership_no FROM catechism_teachers t LEFT JOIN parish_units u ON u.id=t.unit_id LEFT JOIN persons p ON p.id=t.person_id WHERE t.user_id=$1",
      [req.user.id],
    )
  ).rows[0];
  if (!t) fail(404, "Your login is not linked to a catechism teacher profile. Ask the parish office.");
  return t;
}
router.get("/catechism/me", async (req, res) => {
  const tenant = tenantOf(req);
  res.json(
    await scoped(tenant, async (db) => {
      const t = await ownTeacher(db, req);
      const assignments = (
        await db.query(
          `SELECT a.*,c.standard,c.division,c.schedule,c.room,y.label AS year_label,
             (SELECT count(*)::int FROM catechism_enrollments e WHERE e.class_id=c.id) AS students
           FROM catechism_class_teachers a JOIN catechism_classes c ON c.id=a.class_id JOIN catechism_years y ON y.id=c.year_id
           WHERE a.teacher_id=$1 ORDER BY a.end_date IS NOT NULL,a.start_date DESC`,
          [t.id],
        )
      ).rows.map((a) => ({ ...a, class_name: className(a) }));
      const milestones = t.person_id ? (await sacraments(db, [t.person_id]))[t.person_id] || [] : [];
      await log(db, req, "catechism.teacher_self_view", t.id);
      return { ...t, assignments, sacraments: milestones };
    }),
  );
});
router.patch("/catechism/me", async (req, res) => {
  // Teachers keep their own contact and personal details current; status, unit, joining year and the
  // member-register link are managed by the catechism office.
  const tenant = tenantOf(req);
  const v = selfSchema.parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const t = await ownTeacher(db, req);
      const cols = Object.keys(v) as (keyof typeof v)[];
      const row = (
        await db.query(
          `UPDATE catechism_teachers SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1 RETURNING *`,
          [t.id, ...cols.map((k) => v[k])],
        )
      ).rows[0];
      await log(db, req, "catechism.teacher_self_update", t.id, { changed: cols });
      return row;
    }),
  );
});

// ---- Students ----
const studentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  person_id: optionalId,
  unit_id: optionalId,
  admission_no: short(60),
  gender,
  birth_date: optionalDate,
  guardian_name: short(200),
  guardian_relation: short(60),
  contact_phone: short(60),
  house_name: short(200),
  address: short(1000),
  status: z.enum(["active", "completed", "transferred", "discontinued"]).default("active"),
  notes: short(4000),
});
router.get("/catechism/students", async (req, res) => {
  const tenant = tenantOf(req);
  const f = z
    .object({
      q: z.string().max(100).default(""),
      class_id: z.union([uuid, z.literal("")]).default(""),
      standard: z.union([z.coerce.number().int().min(0).max(12), z.literal("")]).default(""),
      unit_id: z.union([uuid, z.literal("")]).default(""),
      gender: z.enum(["", "male", "female"]).default(""),
      status: z.enum(["", "active", "completed", "transferred", "discontinued", "unenrolled"]).default(""),
      textbook: z.enum(["", "issued", "pending"]).default(""),
      mine: z.enum(["", "1"]).default(""),
      page: z.coerce.number().int().min(1).max(100000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(25),
    })
    .parse(req.query);
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      const year = await currentYear(db, req.query.year);
      const params = [
        "%" + f.q + "%",
        year?.id || null,
        f.class_id || null,
        f.standard === "" ? null : f.standard,
        f.unit_id || null,
        f.gender,
        f.status,
        f.textbook,
        f.mine && scope.classes ? scope.classes : null,
      ];
      const where = `FROM catechism_students s
        LEFT JOIN catechism_enrollments e ON e.student_id=s.id AND e.year_id=$2
        LEFT JOIN catechism_classes c ON c.id=e.class_id LEFT JOIN parish_units u ON u.id=s.unit_id
        WHERE (s.name ILIKE $1 OR s.admission_no ILIKE $1 OR s.guardian_name ILIKE $1 OR s.house_name ILIKE $1)
          AND ($3::uuid IS NULL OR e.class_id=$3) AND ($4::int IS NULL OR c.standard=$4) AND ($5::uuid IS NULL OR s.unit_id=$5)
          AND ($6='' OR s.gender=$6) AND ($7='' OR ($7='unenrolled' AND e.id IS NULL AND s.status='active') OR s.status=$7)
          AND ($8='' OR ($8='issued' AND e.textbook_issued) OR ($8='pending' AND e.id IS NOT NULL AND NOT e.textbook_issued))
          AND ($9::uuid[] IS NULL OR e.class_id=ANY($9::uuid[]))`;
      const total = Number((await db.query(`SELECT count(*) ${where}`, params)).rows[0].count);
      const items = (
        await db.query(
          `SELECT s.id,s.name,s.gender,s.birth_date,s.guardian_name,s.contact_phone,s.house_name,s.status,s.photo_version,s.person_id,s.admission_no,
             u.name AS unit_name,e.id AS enrollment_id,e.roll_no,e.textbook_issued,e.status AS enrollment_status,c.id AS class_id,c.standard,c.division
           ${where} ORDER BY c.standard NULLS LAST,c.division,s.name LIMIT $10 OFFSET $11`,
          [...params, f.limit, (f.page - 1) * f.limit],
        )
      ).rows.map((r) => ({
        ...r,
        class_name: r.class_id ? className(r) : null,
        can_edit: !scope.classes || (r.class_id && scope.classes.includes(r.class_id)),
      }));
      await log(db, req, "catechism.students_list", null, { filters: f });
      return { items, total, page: f.page, limit: f.limit, year: year || null, can_manage: scope.classes === null, teacher: Boolean(scope.teacherId) };
    }),
  );
});
router.post("/catechism/students", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const v = studentSchema.extend({ class_id: optionalId, roll_no: short(20) }).parse(req.body);
  const { class_id, roll_no, ...student } = v;
  res.status(201).json(
    await scoped(tenant, async (db) => {
      const cols = Object.keys(student) as (keyof typeof student)[];
      const row = (
        await db.query(
          `INSERT INTO catechism_students(tenant_id,${cols.join(",")}) VALUES($1,${cols.map((_, i) => "$" + (i + 2)).join(",")}) RETURNING *`,
          [tenant, ...cols.map((k) => student[k])],
        )
      ).rows[0];
      if (class_id) await enroll(db, tenant, row.id, class_id, roll_no);
      await log(db, req, "catechism.student_create", row.id, { class_id });
      return row;
    }),
  );
});
router.patch("/catechism/students/:id", async (req, res) => {
  // Class teachers may correct the details of students in their own classes; enrolment status and the
  // member-register link stay with the catechism office.
  const tenant = tenantOf(req, "catechism.teach");
  const id = uuid.parse(req.params.id);
  const v = studentSchema.parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      if (scope.classes) {
        await assertStudent(db, scope, id);
        const current = (await db.query("SELECT status,person_id FROM catechism_students WHERE id=$1", [id])).rows[0];
        if (!current) fail(404, "Student not found.");
        v.status = current.status;
        v.person_id = current.person_id;
      }
      const cols = Object.keys(v) as (keyof typeof v)[];
      const row = (
        await db.query(
          `UPDATE catechism_students SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(",")},updated_at=now() WHERE id=$1 RETURNING *`,
          [id, ...cols.map((k) => v[k])],
        )
      ).rows[0];
      if (!row) fail(404, "Student not found.");
      await log(db, req, "catechism.student_update", id);
      return row;
    }),
  );
});
router.get("/catechism/students/:id", async (req, res) => {
  const tenant = tenantOf(req);
  const id = uuid.parse(req.params.id);
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      const s = (
        await db.query(
          "SELECT s.*,u.name AS unit_name,p.name AS member_name,p.membership_no FROM catechism_students s LEFT JOIN parish_units u ON u.id=s.unit_id LEFT JOIN persons p ON p.id=s.person_id WHERE s.id=$1",
          [id],
        )
      ).rows[0];
      if (!s) fail(404, "Student not found.");
      const enrollments = (
        await db.query(
          `SELECT e.*,c.standard,c.division,y.label AS year_label,y.is_current,
             (SELECT t.name FROM catechism_class_teachers a JOIN catechism_teachers t ON t.id=a.teacher_id WHERE a.class_id=c.id AND a.role='class_teacher' AND a.end_date IS NULL LIMIT 1) AS class_teacher,
             (SELECT round(100.0*count(*) FILTER (WHERE a.present)/nullif(count(*),0)) FROM catechism_attendance a WHERE a.enrollment_id=e.id)::int AS attendance_pct,
             (SELECT coalesce(json_agg(json_build_object('exam',x.name,'kind',x.kind,'score',m.score,'absent',m.absent,'max',x.max_marks,'pass',x.pass_marks,'passed',NOT m.absent AND m.score>=x.pass_marks) ORDER BY x.exam_date NULLS LAST),'[]')
                FROM catechism_marks m JOIN catechism_exams x ON x.id=m.exam_id WHERE m.enrollment_id=e.id) AS marks
           FROM catechism_enrollments e JOIN catechism_classes c ON c.id=e.class_id JOIN catechism_years y ON y.id=e.year_id
           WHERE e.student_id=$1 ORDER BY y.label DESC`,
          [id],
        )
      ).rows.map((e) => ({ ...e, class_name: className(e) }));
      const milestones = s.person_id ? (await sacraments(db, [s.person_id]))[s.person_id] || [] : [];
      await log(db, req, "catechism.student_view", id);
      return {
        ...s,
        enrollments,
        sacraments: milestones,
        can_manage: scope.classes === null,
        can_edit: await studentEditable(db, scope, id),
      };
    }),
  );
});
photoRoutes(
  router,
  "catechism/students",
  "student",
  "catechism_students",
  "catechism.view",
  "catechism.teach",
  async (db, req, id) => {
    if (req.method !== "GET") await assertStudent(db, await scopeOf(db, req), id);
  },
);

// ---- Enrolment, textbooks and attendance ----
async function enroll(db: DB, tenant: string, studentId: string, classId: string, rollNo = "") {
  const cls = (await db.query("SELECT id,year_id,capacity FROM catechism_classes WHERE id=$1", [classId])).rows[0];
  if (!cls) fail(404, "Class not found.");
  if (cls.capacity) {
    const n = Number((await db.query("SELECT count(*) FROM catechism_enrollments WHERE class_id=$1", [classId])).rows[0].count);
    if (n >= cls.capacity) fail(409, "This class has reached its capacity.");
  }
  const existing = (await db.query("SELECT id FROM catechism_enrollments WHERE student_id=$1 AND year_id=$2", [studentId, cls.year_id])).rows[0];
  if (existing) fail(409, "This student is already enrolled in a class for that academic year.");
  return (
    await db.query(
      "INSERT INTO catechism_enrollments(tenant_id,student_id,class_id,year_id,roll_no) VALUES($1,$2,$3,$4,$5) RETURNING *",
      [tenant, studentId, classId, cls.year_id, rollNo],
    )
  ).rows[0];
}
router.post("/catechism/enrollments", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const v = z.object({ student_id: uuid, class_id: uuid, roll_no: short(20) }).parse(req.body);
  res.status(201).json(
    await scoped(tenant, async (db) => {
      if (!(await db.query("SELECT 1 FROM catechism_students WHERE id=$1", [v.student_id])).rowCount) fail(404, "Student not found.");
      const row = await enroll(db, tenant, v.student_id, v.class_id, v.roll_no);
      await log(db, req, "catechism.enroll", v.student_id, { class_id: v.class_id });
      return row;
    }),
  );
});
router.patch("/catechism/enrollments/:id", async (req, res) => {
  const tenant = tenantOf(req, "catechism.teach");
  const id = uuid.parse(req.params.id);
  const v = z
    .object({
      roll_no: z.string().trim().max(20).optional(),
      class_id: uuid.optional(),
      status: z.enum(["enrolled", "promoted", "retained", "completed", "transferred", "discontinued"]).optional(),
      textbook_issued: z.boolean().optional(),
      textbook_issued_on: optionalDate,
      textbook_note: z.string().trim().max(500).optional(),
      remarks: z.string().trim().max(2000).optional(),
    })
    .parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      const e = (await db.query("SELECT * FROM catechism_enrollments WHERE id=$1 FOR UPDATE", [id])).rows[0];
      if (!e) fail(404, "Enrolment not found.");
      assertClass(scope, e.class_id);
      if (scope.classes && (v.class_id || v.status))
        fail(403, "Only the catechism office can move students or change enrolment status.");
      if (v.class_id && v.class_id !== e.class_id) {
        const target = (await db.query("SELECT year_id FROM catechism_classes WHERE id=$1", [v.class_id])).rows[0];
        if (!target) fail(404, "Class not found.");
        if (target.year_id !== e.year_id) fail(409, "Move students only between classes of the same academic year.");
      }
      const issued = v.textbook_issued ?? e.textbook_issued;
      const row = (
        await db.query(
          `UPDATE catechism_enrollments SET roll_no=$2,class_id=$3,status=$4,textbook_issued=$5,
             textbook_issued_on=CASE WHEN $5 THEN coalesce($6::date,textbook_issued_on,current_date) ELSE NULL END,
             textbook_note=$7,remarks=$8,updated_at=now() WHERE id=$1 RETURNING *`,
          [
            id,
            v.roll_no ?? e.roll_no,
            v.class_id ?? e.class_id,
            v.status ?? e.status,
            issued,
            v.textbook_issued_on,
            v.textbook_note ?? e.textbook_note,
            v.remarks ?? e.remarks,
          ],
        )
      ).rows[0];
      await log(db, req, "catechism.enrollment_update", e.student_id, { enrollment: id, changed: Object.keys(v) });
      return row;
    }),
  );
});
router.post("/catechism/classes/:id/textbooks", async (req, res) => {
  const tenant = tenantOf(req, "catechism.teach");
  const id = uuid.parse(req.params.id);
  const v = z.object({ enrollment_ids: z.array(uuid).min(1).max(500), issued: z.boolean(), issued_on: optionalDate }).parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      assertClass(await scopeOf(db, req), id);
      const r = await db.query(
        `UPDATE catechism_enrollments SET textbook_issued=$3,textbook_issued_on=CASE WHEN $3 THEN coalesce($4::date,textbook_issued_on,current_date) ELSE NULL END,updated_at=now()
         WHERE class_id=$1 AND id=ANY($2::uuid[])`,
        [id, v.enrollment_ids, v.issued, v.issued_on],
      );
      await log(db, req, "catechism.textbooks", id, { issued: v.issued, count: r.rowCount });
      return { updated: r.rowCount };
    }),
  );
});
router.get("/catechism/classes/:id/attendance", async (req, res) => {
  const tenant = tenantOf(req);
  const id = uuid.parse(req.params.id);
  const day = isoDate.parse(req.query.date || new Date().toISOString().slice(0, 10));
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      const items = (
        await db.query(
          `SELECT e.id AS enrollment_id,e.roll_no,s.name,a.present FROM catechism_enrollments e JOIN catechism_students s ON s.id=e.student_id
           LEFT JOIN catechism_attendance a ON a.enrollment_id=e.id AND a.session_date=$2
           WHERE e.class_id=$1 ORDER BY nullif(regexp_replace(e.roll_no,'\\D','','g'),'')::int NULLS LAST,s.name`,
          [id, day],
        )
      ).rows;
      const sessions = (
        await db.query(
          `SELECT a.session_date AS date,count(*) FILTER (WHERE a.present)::int AS present,count(*)::int AS total
           FROM catechism_attendance a JOIN catechism_enrollments e ON e.id=a.enrollment_id WHERE e.class_id=$1
           GROUP BY a.session_date ORDER BY a.session_date DESC LIMIT 12`,
          [id],
        )
      ).rows;
      return { date: day, items, sessions, can_edit: classEditable(scope, id) };
    }),
  );
});
router.put("/catechism/classes/:id/attendance", async (req, res) => {
  const tenant = tenantOf(req, "catechism.teach");
  const id = uuid.parse(req.params.id);
  const v = z
    .object({ date: isoDate, records: z.array(z.object({ enrollment_id: uuid, present: z.boolean() })).max(500) })
    .parse(req.body);
  if (v.date > new Date(Date.now() + 86400000).toISOString().slice(0, 10)) fail(400, "Attendance cannot be recorded for a future date.");
  res.json(
    await scoped(tenant, async (db) => {
      assertClass(await scopeOf(db, req), id);
      const valid = new Set(
        (await db.query("SELECT id FROM catechism_enrollments WHERE class_id=$1", [id])).rows.map((r) => r.id),
      );
      for (const r of v.records) {
        if (!valid.has(r.enrollment_id)) fail(400, "A student in this list is not enrolled in the class.");
        await db.query(
          `INSERT INTO catechism_attendance(tenant_id,enrollment_id,session_date,present,recorded_by) VALUES($1,$2,$3,$4,$5)
           ON CONFLICT(enrollment_id,session_date) DO UPDATE SET present=EXCLUDED.present,recorded_by=EXCLUDED.recorded_by,updated_at=now()`,
          [tenant, r.enrollment_id, v.date, r.present, req.user.id],
        );
      }
      await log(db, req, "catechism.attendance", id, { date: v.date, count: v.records.length });
      return { saved: v.records.length };
    }),
  );
});

// ---- Exams and marks ----
const examSchema = z.object({
  year_id: uuid,
  name: z.string().trim().min(1).max(120),
  kind: z.enum(["unit_test", "term", "final", "diocesan"]).default("term"),
  exam_date: optionalDate,
  max_marks: z.coerce.number().positive().max(1000).default(100),
  pass_marks: z.coerce.number().min(0).max(1000).default(40),
  standard: z.union([z.coerce.number().int().min(0).max(12), z.literal(""), z.null()]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
});
router.get("/catechism/exams", async (req, res) => {
  const tenant = tenantOf(req);
  res.json(
    await scoped(tenant, async (db) => {
      const year = await currentYear(db, req.query.year);
      const items = year
        ? (await db.query("SELECT * FROM catechism_exams WHERE year_id=$1 ORDER BY exam_date NULLS LAST,created_at", [year.id])).rows
        : [];
      return { items, year: year || null };
    }),
  );
});
async function saveExam(req: Request, id?: string) {
  const tenant = tenantOf(req, "catechism.manage");
  const v = examSchema.parse(req.body);
  if (v.pass_marks > v.max_marks) fail(400, "Pass marks cannot exceed the maximum marks.");
  return scoped(tenant, async (db) => {
    const row = id
      ? (await db.query("UPDATE catechism_exams SET name=$2,kind=$3,exam_date=$4,max_marks=$5,pass_marks=$6,standard=$7 WHERE id=$1 RETURNING *", [id, v.name, v.kind, v.exam_date, v.max_marks, v.pass_marks, v.standard])).rows[0]
      : (await db.query("INSERT INTO catechism_exams(tenant_id,year_id,name,kind,exam_date,max_marks,pass_marks,standard) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *", [tenant, v.year_id, v.name, v.kind, v.exam_date, v.max_marks, v.pass_marks, v.standard])).rows[0];
    if (!row) fail(404, "Exam not found.");
    await log(db, req, id ? "catechism.exam_update" : "catechism.exam_create", row.id);
    return row;
  });
}
router.post("/catechism/exams", async (req, res) => res.status(201).json(await saveExam(req)));
router.patch("/catechism/exams/:id", async (req, res) => res.json(await saveExam(req, uuid.parse(req.params.id))));
router.get("/catechism/exams/:id/marks", async (req, res) => {
  const tenant = tenantOf(req);
  const id = uuid.parse(req.params.id);
  const classId = uuid.parse(req.query.class_id);
  res.json(
    await scoped(tenant, async (db) => {
      const scope = await scopeOf(db, req);
      const exam = (await db.query("SELECT * FROM catechism_exams WHERE id=$1", [id])).rows[0];
      if (!exam) fail(404, "Exam not found.");
      const items = (
        await db.query(
          `SELECT e.id AS enrollment_id,e.roll_no,s.name,m.score,m.absent,m.remarks FROM catechism_enrollments e
           JOIN catechism_students s ON s.id=e.student_id LEFT JOIN catechism_marks m ON m.enrollment_id=e.id AND m.exam_id=$1
           WHERE e.class_id=$2 AND e.year_id=$3 ORDER BY nullif(regexp_replace(e.roll_no,'\\D','','g'),'')::int NULLS LAST,s.name`,
          [id, classId, exam.year_id],
        )
      ).rows;
      return { exam, items, can_edit: classEditable(scope, classId) };
    }),
  );
});
router.put("/catechism/exams/:id/marks", async (req, res) => {
  const tenant = tenantOf(req, "catechism.teach");
  const id = uuid.parse(req.params.id);
  const v = z
    .object({
      class_id: uuid,
      marks: z
        .array(
          z.object({
            enrollment_id: uuid,
            score: z.union([z.coerce.number().min(0), z.literal(""), z.null()]).transform((s) => (s === "" ? null : s)),
            absent: z.boolean().default(false),
            remarks: z.string().trim().max(300).default(""),
          }),
        )
        .max(500),
    })
    .parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      assertClass(await scopeOf(db, req), v.class_id);
      const exam = (await db.query("SELECT * FROM catechism_exams WHERE id=$1", [id])).rows[0];
      if (!exam) fail(404, "Exam not found.");
      const valid = new Set(
        (await db.query("SELECT id FROM catechism_enrollments WHERE class_id=$1 AND year_id=$2", [v.class_id, exam.year_id])).rows.map((r) => r.id),
      );
      for (const m of v.marks) {
        if (!valid.has(m.enrollment_id)) fail(400, "A student in this list is not enrolled in the class.");
        if (m.score !== null && m.score > Number(exam.max_marks)) fail(400, `Scores cannot exceed ${Number(exam.max_marks)}.`);
        await db.query(
          `INSERT INTO catechism_marks(tenant_id,exam_id,enrollment_id,score,absent,remarks,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT(exam_id,enrollment_id) DO UPDATE SET score=EXCLUDED.score,absent=EXCLUDED.absent,remarks=EXCLUDED.remarks,recorded_by=EXCLUDED.recorded_by,updated_at=now()`,
          [tenant, id, m.enrollment_id, m.absent ? null : m.score, m.absent, m.remarks, req.user.id],
        );
      }
      await log(db, req, "catechism.marks", id, { class_id: v.class_id, count: v.marks.length });
      return { saved: v.marks.length };
    }),
  );
});

// ---- Year-end promotion ----
router.post("/catechism/classes/:id/promote", async (req, res) => {
  const tenant = tenantOf(req, "catechism.manage");
  const id = uuid.parse(req.params.id);
  const v = z
    .object({
      target_year_id: uuid,
      decisions: z
        .array(
          z.object({
            enrollment_id: uuid,
            decision: z.enum(["promoted", "retained", "completed", "transferred", "discontinued"]),
            target_class_id: optionalId,
          }),
        )
        .min(1)
        .max(500),
    })
    .parse(req.body);
  res.json(
    await scoped(tenant, async (db) => {
      const cls = (await db.query("SELECT * FROM catechism_classes WHERE id=$1", [id])).rows[0];
      if (!cls) fail(404, "Class not found.");
      if (cls.year_id === v.target_year_id) fail(400, "Choose the next academic year as the destination.");
      const targets = (await db.query("SELECT * FROM catechism_classes WHERE year_id=$1", [v.target_year_id])).rows;
      const pick = (standard: number, explicit: string | null) =>
        (explicit && targets.find((t) => t.id === explicit)) ||
        targets.find((t) => t.standard === standard && t.division === cls.division) ||
        targets.find((t) => t.standard === standard);
      const result = { promoted: 0, retained: 0, completed: 0, left: 0 };
      for (const d of v.decisions) {
        const e = (await db.query("SELECT * FROM catechism_enrollments WHERE id=$1 AND class_id=$2 FOR UPDATE", [d.enrollment_id, id])).rows[0];
        if (!e) fail(400, "A student in this list is not enrolled in the class.");
        await db.query("UPDATE catechism_enrollments SET status=$2,updated_at=now() WHERE id=$1", [e.id, d.decision]);
        if (d.decision === "promoted" || d.decision === "retained") {
          const standard = d.decision === "promoted" ? cls.standard + 1 : cls.standard;
          if (standard > 12) fail(400, "Standard 12 students should be marked as completed.");
          const target = pick(standard, d.target_class_id);
          if (!target) fail(409, `Create ${standardLabel(standard)} in the destination year before promoting.`);
          const already = (await db.query("SELECT 1 FROM catechism_enrollments WHERE student_id=$1 AND year_id=$2", [e.student_id, v.target_year_id])).rowCount;
          if (!already)
            await db.query(
              "INSERT INTO catechism_enrollments(tenant_id,student_id,class_id,year_id,roll_no) VALUES($1,$2,$3,$4,'')",
              [tenant, e.student_id, target.id, v.target_year_id],
            );
          result[d.decision]++;
        } else {
          await db.query("UPDATE catechism_students SET status=$2,updated_at=now() WHERE id=$1", [
            e.student_id,
            d.decision === "completed" ? "completed" : d.decision,
          ]);
          if (d.decision === "completed") result.completed++;
          else result.left++;
        }
      }
      await log(db, req, "catechism.promote", id, { target_year: v.target_year_id, ...result });
      return result;
    }),
  );
});
export default router;
