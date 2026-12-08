/**
 * Development / training seed.
 *
 * 1. The first archdiocese becomes the Archeparchy of Thrissur, and the real church directory is loaded for
 *    Thrissur, Irinjalakuda and Ernakulam–Angamaly (server/seed-directory.ts, data/directory/*.json).
 * 2. Two real parishes are prepared as training parishes:
 *      Our Lady of Lourdes Metropolitan Cathedral, Thrissur (TCR-47, Thrissur Cathedral forane)
 *      Basilica of Our Lady of Dolours (Puthenpally), Thrissur (TCR-73, Thrissur Basilica forane)
 *    Their profile, clergy and Mass timings are real. Their members, families, units, registers, bookings,
 *    trustees and catechism records are SAMPLE (dummy) data so every module can be tried; the parish
 *    dashboard says so. No real person's private data is used.
 * 3. Training logins for every role (see DUMMY_LOGIN_CREDENTIALS.md). Password: SEED_PASSWORD from .env.
 *
 * Idempotent. Never run in production.
 */
import "dotenv/config";
import { ensureTypes, nextNumber } from "./bookings.js";
import { hash } from "@node-rs/argon2";
import { pool, scoped } from "./db.js";
import { officeScoped } from "./hierarchy.js";
import { initialChecklist } from "../shared/forane.js";
import { DUMMY_PREFIX, loadDirectories, seedDirectory } from "./seed-directory.js";
if (process.env.NODE_ENV === "production") throw new Error("Synthetic seed is forbidden in production.");
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 14) throw new Error("Set a private SEED_PASSWORD with at least 14 characters.");
const passwordHash = await hash(password);

const SAMPLE_NOTE = "Sample record (dummy) for training – not a real person or event.";
type Training = {
  key: "cathedral" | "basilica";
  code: string;
  domain: string;
  prefix: string;
  short: string;
  foraneCode: string;
  foraneEmail: string;
  units: string[];
  houses: [string, string[]][];
  stations: [string, string, string][];
};
const TRAINING: Training[] = [
  {
    key: "cathedral",
    code: "TCR-47",
    domain: "lourdescathedral.example",
    prefix: "LC",
    short: "Lourdes Cathedral",
    foraneCode: "TCR-F16",
    foraneEmail: "forane@thrissur-cathedral-forane.example",
    units: ["St. Alphonsa Family Unit", "St. Chavara Family Unit", "St. Euphrasia Family Unit", "St. Mariam Thresia Family Unit", "Little Flower Family Unit", "St. Sebastian Family Unit"],
    houses: [
      ["Chiramel", ["Joseph Chiramel", "Mary Joseph", "Ann Maria Joseph"]],
      ["Thattil", ["Antony Thattil", "Rosily Antony", "Jerin Antony"]],
      ["Alappatt", ["Varghese Alappatt", "Lissy Varghese", "Neha Varghese"]],
      ["Kolengaden", ["Davis Kolengaden", "Jincy Davis", "Alan Davis"]],
      ["Pulikkottil", ["Thomas Pulikkottil", "Sheeba Thomas", "Tessa Thomas"]],
      ["Neelankavil", ["Paul Neelankavil", "Annie Paul", "Joel Paul"]],
    ],
    stations: [
      ["Underground Shrine (Crypt)", "chapel", "Beneath the cathedral – the shrine built as a replica of the Lourdes grotto"],
      ["Cemetery Chapel", "chapel", "Parish cemetery (chapel blessed in 1998)"],
    ],
  },
  {
    key: "basilica",
    code: "TCR-73",
    domain: "doloursbasilica.example",
    prefix: "DB",
    short: "Dolours Basilica",
    foraneCode: "TCR-F01",
    foraneEmail: "forane@thrissur-basilica-forane.example",
    units: ["Holy Family Unit", "St. Joseph Family Unit", "St. Thomas Family Unit", "St. Antony Family Unit", "Our Lady of Dolours Unit", "St. George Family Unit"],
    houses: [
      ["Chittilappilly", ["George Chittilappilly", "Elsy George", "Ashwin George"]],
      ["Ollukkaran", ["Francis Ollukkaran", "Mercy Francis", "Diya Francis"]],
      ["Kakkassery", ["Jose Kakkassery", "Gracy Jose", "Christy Jose"]],
      ["Edakkalathur", ["Raphael Edakkalathur", "Beena Raphael", "Ivan Raphael"]],
      ["Thekkekara", ["Sebastian Thekkekara", "Daisy Sebastian", "Liya Sebastian"]],
      ["Manjooran", ["Wilson Manjooran", "Sindhu Wilson", "Evan Wilson"]],
    ],
    stations: [
      ["Perpetual Adoration Chapel", "chapel", "Perpetual adoration centre of the basilica"],
      ["St. Joseph's Mission Station", "mission_station", "Sample sub-station for training (dummy)"],
    ],
  },
];

const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + offset * 86400000));

/** The oldest archdiocese row (created by migration 012) becomes the Archeparchy of Thrissur. */
async function prepareThrissur() {
  await officeScoped({ role: "platform_admin" }, async (db) => {
    await db.query(
      `UPDATE archdioceses SET code='TCR',name='Archeparchy of Thrissur'
        WHERE id=(SELECT id FROM archdioceses ORDER BY created_at,id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM archdioceses WHERE code='TCR')`,
    );
    const legacy = (await db.query("SELECT 1 FROM tenants WHERE code IN ('STMARY','STJOSEPH') UNION ALL SELECT 1 FROM archdioceses WHERE code='DEMO' LIMIT 1")).rowCount;
    if (legacy)
      console.warn(
        "This database still holds the old demo archdiocese or parishes (STMARY/STJOSEPH). Run `npm run db:fresh` on a test database to start again with only the real directory and the training parishes.",
      );
  });
}

async function seedUsers(tenantId: string, t: Training, unitId: string | null) {
  const users: [string, string, string][] = [
    ["admin", "admin", `${t.short} office administrator`],
    ["priest", "priest", `${t.short} vicar's office (training login)`],
    ["secretary", "secretary", `${t.short} parish secretary (sample)`],
    ["clerk", "clerk", `${t.short} record clerk (sample)`],
    ["auditor", "auditor", `${t.short} parish auditor (sample)`],
    ["archivist", "archivist", `${t.short} archivist (sample)`],
    ["catechism", "catechism_head", `${t.short} catechism headmaster (sample)`],
  ];
  await scoped(tenantId, async (db) => {
    for (const [local, role, name] of users)
      await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING", [tenantId, `${local}@${t.domain}`, name, role, passwordHash]);
    if (unitId)
      await db.query(
        "INSERT INTO users(tenant_id,email,name,role,password_hash,unit_id) VALUES($1,$2,$3,'unit_president',$4,$5) ON CONFLICT(email) DO NOTHING",
        [tenantId, `unit@${t.domain}`, `${t.short} family unit president (sample)`, passwordHash, unitId],
      );
  });
}

/** Members, families, units, registers and archive volumes – sample records with realistic Kerala names. */
async function seedRecords(tenantId: string, t: Training, parishName: string) {
  return scoped(tenantId, async (db) => {
    const unitIds: string[] = [];
    for (const u of t.units)
      unitIds.push(
        (
          (await db.query("INSERT INTO parish_units(tenant_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id", [tenantId, u])).rows[0] ||
          (await db.query("SELECT id FROM parish_units WHERE lower(btrim(name))=lower(btrim($1))", [u])).rows[0]
        ).id,
      );
    if (Number((await db.query("SELECT count(*) FROM persons")).rows[0].count) > 0) return unitIds;
    const admin = (await db.query("SELECT id FROM users WHERE tenant_id=$1 AND role='admin'", [tenantId])).rows[0];
    const priest = (await db.query("SELECT id FROM users WHERE tenant_id=$1 AND role='priest'", [tenantId])).rows[0];
    await db.query("INSERT INTO organisations(tenant_id,name,kind,code,address) VALUES($1,$2,'Parish',$3,'Thrissur, Kerala, India') ON CONFLICT DO NOTHING", [tenantId, parishName, t.code]);
    const schemas = (await db.query("SELECT * FROM register_schemas ORDER BY kind")).rows;
    let n = 0;
    for (const [h, [house, members]] of t.houses.entries()) {
      const household = (
        await db.query("INSERT INTO households(tenant_id,name,unit_id,address,contact,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id", [
          tenantId,
          `${house} house`,
          unitIds[h % unitIds.length],
          `${house} House, ${t.key === "cathedral" ? "East Fort" : "Pallikkulam Road"}, Thrissur 680 00${t.key === "cathedral" ? 5 : 1} (sample address)`,
          `+91 98470 ${t.key === "cathedral" ? 1 : 2}${String(h).padStart(4, "0")} (sample)`,
          admin.id,
        ])
      ).rows[0].id;
      for (const [m, name] of members.entries()) {
        const birth = m === 0 ? 1968 + h * 2 : m === 1 ? 1972 + h * 2 : 2004 + h;
        const p = (
          await db.query(
            "INSERT INTO persons(tenant_id,name,membership_no,household_id,birth_date,date_precision,status,gender,relation_to_head) VALUES($1,$2,$3,$4,$5,'exact','active',$6,$7) RETURNING id",
            [tenantId, name, `${t.prefix}-${1001 + n}`, household, `${birth}-0${(n % 9) + 1}-1${n % 9}`, m === 1 || ["Ann Maria Joseph", "Neha Varghese", "Tessa Thomas", "Diya Francis", "Liya Sebastian"].includes(name) ? "female" : "male", ["Head", "Spouse", "Child"][m]],
          )
        ).rows[0];
        const s = schemas[n % schemas.length];
        const state = n < 5 ? "submitted" : n < 8 ? "draft" : "approved";
        const year = s.kind === "baptism" ? birth : s.kind === "marriage" ? birth + 27 : 2026;
        const e = (
          await db.query(
            "INSERT INTO entries(tenant_id,schema_id,person_id,entry_no,event_date,date_precision,place,minister,status,created_by,submitted_by,approved_by,approved_at,source_page,source_row,fields,subject_name) VALUES($1,$2,$3,$4,$5,'exact',$6,$7,$8,$9,$9,$10,$11,$12,$13,$14,$15) RETURNING *",
            [
              tenantId, s.id, p.id, `${s.kind.slice(0, 3).toUpperCase()}-${Math.min(year, 2026)}-${String(n + 1).padStart(3, "0")}`,
              `${Math.min(year, 2026)}-${String((n % 11) + 1).padStart(2, "0")}-${String(10 + (n % 18)).padStart(2, "0")}`,
              parishName, "Officiating priest (sample entry)", state, admin.id,
              state === "approved" ? priest.id : null, state === "approved" ? new Date() : null,
              String(42 + n), String((n % 8) + 1), JSON.stringify(Object.fromEntries(s.fields.map((f: any) => [f.key, null]))), name,
            ],
          )
        ).rows[0];
        await db.query("INSERT INTO entry_versions(tenant_id,entry_id,revision,snapshot,actor_id,reason) VALUES($1,$2,1,$3,$4,$5)", [tenantId, e.id, JSON.stringify(e), admin.id, SAMPLE_NOTE]);
        n++;
      }
    }
    for (const [title, kind, range, condition] of [
      ["Baptism register · Volume XXIV (sample)", "baptism", "1985–1998", "Fair"],
      ["Marriage register · Volume XI (sample)", "marriage", "1962–1984", "Good"],
      ["Parish chronicle (Nalagamam) (sample)", "historical", "1950–1979", "Fragile"],
    ])
      await db.query("INSERT INTO volumes(tenant_id,title,collection,kind,date_range,condition,custodian,notes) VALUES($1,$2,$3,$4,$5,$6,'Parish archive',$7)", [
        tenantId, title, "Parish historical registers", kind, range, condition, SAMPLE_NOTE,
      ]);
    await db.query("INSERT INTO audit_events(tenant_id,actor_id,action,resource,request_id,detail) VALUES($1,$2,'development.seed','tenant','seed','{\"sample\":true}')", [tenantId, admin.id]);
    return unitIds;
  });
}

async function seedTeam(tenantId: string, t: Training) {
  await scoped(tenantId, async (db) => {
    if ((await db.query("SELECT 1 FROM parish_team LIMIT 1")).rowCount) return;
    const [h1, h2, h3, h4, h5, h6] = t.houses.map(([, m]) => m);
    const team: [string, string, string, string, string | null][] = [
      ["trustee", "Kaikkaran (Senior trustee)", h1[0], "2025-01-01", "2027-12-31"],
      ["trustee", "Kaikkaran", h2[0], "2025-01-01", "2027-12-31"],
      ["trustee", "Kaikkaran", h3[1], "2025-01-01", "2027-12-31"],
      ["administrator", "Accountant", h4[1], "2023-04-01", null],
      ["office_staff", "Office secretary", h5[0], "2021-06-01", null],
      ["office_staff", "Kapyar (sacristan)", h6[0], "2019-02-01", null],
      ["council", "Parish council secretary", h4[0], "2025-01-01", "2027-12-31"],
      ["council", "Joint secretary", h5[1], "2025-01-01", "2027-12-31"],
      ["committee", "Kudumba Koottayma central committee convenor", h6[1], "2025-01-01", "2027-12-31"],
      ["committee", "KCYM (youth) president", h1[2], "2026-01-01", "2026-12-31"],
    ];
    for (const [i, [category, position, name, start, end]] of team.entries())
      await db.query(
        "INSERT INTO parish_team(tenant_id,category,position,name,phone,email,term_start,term_end,sort_order,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [tenantId, category, position, name, `+91 94470 ${t.key === "cathedral" ? 1 : 2}${String(i).padStart(4, "0")} (sample)`, `${name.split(" ")[0].toLowerCase()}@team.${t.domain}`, start, end, i + 1, SAMPLE_NOTE],
      );
    await db.query("INSERT INTO parish_team(tenant_id,category,position,name,term_start,term_end,status,sort_order,notes) VALUES($1,'trustee','Kaikkaran',$2,'2022-01-01','2024-12-31','former',1,$3)", [tenantId, h3[0], SAMPLE_NOTE]);
  });
}

async function seedBookings(tenantId: string, t: Training) {
  await scoped(tenantId, async (db) => {
    if ((await db.query("SELECT 1 FROM bookings LIMIT 1")).rowCount) return;
    await ensureTypes(db, tenantId);
    const type = async (c: string) => (await db.query("SELECT id FROM booking_types WHERE code=$1", [c])).rows[0].id;
    const stations: string[] = [];
    for (const [i, [name, kind, place]] of t.stations.entries())
      stations.push((await db.query("INSERT INTO parish_stations(tenant_id,name,kind,place,sort_order) VALUES($1,$2,$3,$4,$5) RETURNING id", [tenantId, name, kind, place, i + 1])).rows[0].id);
    const [chapel, sub] = stations;
    const m = t.houses.map(([, members]) => members);
    const rows: [string, string | null, string, Record<string, string>, number, number | null, string | null, number, number | null, string][] = [
      ["holy_mass", null, m[0][0], { intention: "Thanksgiving for the family", occasion: "Wedding anniversary" }, -150, -148, "06:00", 300, -150, "cash"],
      ["nercha", null, m[0][1], { vow_description: "Candles and oil before Our Lady" }, -120, null, null, 500, -120, "upi"],
      ["oppees", chapel, `Family of late ${m[1][0].split(" ")[0]} Chacko`, { departed_name: `Late ${m[1][0].split(" ")[0]} Chacko`, departed_date: "First death anniversary (Oppees)" }, -95, -90, "16:00", 400, -95, "cash"],
      ["hall_booking", null, m[1][0], { function_name: "Wedding reception", venue: "Parish hall" }, -70, -40, "12:00", 15000, -68, "bank_transfer"],
      ["baptism", null, m[3][0], { child_name: `Baby ${m[3][2].split(" ")[0]}`, parents: `${m[3][0]} and ${m[3][1]}`, godparents: m[4][0] }, -45, -38, "10:30", 1000, -45, "cash"],
      ["offering", sub, m[4][1], { beneficiary: "For the sick in the family", occasion: "Parish feast" }, -30, null, null, 1001, -30, "cash"],
      ["holy_mass", chapel, m[4][0], { intention: "For the repose of the soul of late Annamma" }, -12, -10, "07:30", 300, -12, "upi"],
      ["novena", null, m[3][1], { intention: "For a safe journey", days: "9" }, -6, 2, "17:00", 900, -6, "cash"],
      ["requiem_mass", null, m[5][0], { departed_name: "Late Paulose Ouseph", departed_date: "Tenth death anniversary" }, -2, 1, "06:00", 500, null, "cash"],
      ["holy_mass", null, m[5][1], { intention: "Birthday thanksgiving", occasion: "Birthday" }, -1, 1, "06:00", 300, -1, "cash"],
      ["nercha", chapel, "Walk-in devotee", { vow_description: "Nercha meal (Nerchasadya) contribution" }, 0, null, null, 250, 0, "cash"],
      ["holy_mass", null, m[0][2], { intention: "For success in examinations" }, 0, 3, "06:00", 300, null, "cash"],
      ["blessing", sub, m[2][0], { place: "New house (sample address)", occasion: "House warming" }, 0, 5, "11:00", 0, null, "cash"],
    ];
    for (const [i, [code, st, devotee, details, booked, svc, time, amount, paidOff, mode]] of rows.entries()) {
      const bookedOn = day(booked);
      const bookingNo = await nextNumber(db, tenantId, "BK", bookedOn);
      const paidOn = paidOff === null ? null : day(paidOff);
      const receiptNo = paidOn && amount > 0 ? await nextNumber(db, tenantId, "RC", paidOn) : null;
      await db.query(
        `INSERT INTO bookings(tenant_id,booking_no,receipt_no,type_id,station_id,devotee_name,phone,details,service_date,service_time,amount,status,payment_mode,payment_ref,paid_on,paid_at,
           received_by_name,completed_on,print_count,created_at,notes)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Parish office',$17,$18,$19,$20)`,
        [
          tenantId, bookingNo, receiptNo, await type(code), st, devotee, `+91 98950 ${t.key === "cathedral" ? 1 : 2}${String(i).padStart(4, "0")}`, JSON.stringify(details),
          svc === null ? null : day(svc), time, amount, receiptNo ? "paid" : "booked", receiptNo ? mode : null, receiptNo && mode !== "cash" ? `UPI${4021000 + i}` : "",
          receiptNo ? paidOn : null, receiptNo ? `${paidOn}T10:00:00+05:30` : null, svc !== null && svc < 0 ? day(svc) : null, receiptNo ? 1 : 0,
          `${bookedOn}T09:${String(10 + i).padStart(2, "0")}:00+05:30`, SAMPLE_NOTE,
        ],
      );
    }
  });
}

/** Parish calendar extras (sample), catechism and the catechism teacher login. */
async function seedParishLife(tenantId: string, t: Training, unitId: string | null) {
  await scoped(tenantId, async (db) => {
    if ((await db.query("SELECT 1 FROM catechism_years LIMIT 1")).rowCount) return;
    const year = new Date().getFullYear();
    const pp = (await db.query("SELECT id FROM parish_clergy WHERE role='parish_priest' AND status='current' LIMIT 1")).rows[0]?.id || null;
    for (const [kind, title, starts, rec, days, time, description] of [
      ["meeting", `${DUMMY_PREFIX} Parish council meeting`, `${year}-12-13`, "monthly", [], "11:00", "Second Sunday after the Holy Qurbana (sample schedule)."],
      ["meeting", `${DUMMY_PREFIX} Kudumba Koottayma (family unit) prayer meetings`, `${year}-01-03`, "monthly", [], "18:30", "Monthly family-unit prayer in the houses (sample schedule)."],
      ["celebration", `${DUMMY_PREFIX} Christmas carol round`, `${year}-12-20`, "none", [], "18:30", "Carol singers visit every family unit (sample)."],
      ["important_day", `${DUMMY_PREFIX} Catechism annual day`, `${year + 1}-02-28`, "none", [], "09:00", "Prize distribution and cultural programme (sample)."],
      ["celebration", `${DUMMY_PREFIX} First Holy Communion`, `${year + 1}-05-02`, "none", [], "09:30", "Solemn First Holy Communion of the catechism students (sample date)."],
    ] as [string, string, string, string, number[], string, string][])
      await db.query(
        "INSERT INTO parish_calendar_events(tenant_id,kind,title,description,starts_on,recurrence,weekdays,start_time,language,officiant_id,location) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'Malayalam',$9,'Parish church')",
        [tenantId, kind, title, description, starts, rec, days, time, kind === "meeting" ? pp : null],
      );
    const y = (await db.query("INSERT INTO catechism_years(tenant_id,label,starts_on,ends_on,is_current) VALUES($1,$2,$3,$4,true) RETURNING id", [tenantId, `${year}-${String(year + 1).slice(2)}`, `${year}-06-01`, `${year + 1}-03-31`])).rows[0].id;
    await db.query("INSERT INTO catechism_years(tenant_id,label,starts_on,ends_on) VALUES($1,$2,$3,$4)", [tenantId, `${year + 1}-${String(year + 2).slice(2)}`, `${year + 1}-06-01`, `${year + 2}-03-31`]);
    const classes: string[] = [];
    for (const [std, div] of [[1, ""], [2, ""], [3, "A"], [3, "B"], [4, ""]] as [number, string][])
      classes.push((await db.query("INSERT INTO catechism_classes(tenant_id,year_id,standard,division,room,schedule) VALUES($1,$2,$3,$4,$5,'Sunday 08:30–09:45') RETURNING id", [tenantId, y, std, div, `Room ${std}${div}`])).rows[0].id);
    const teachers = t.key === "cathedral" ? ["Mercy Joseph", "Thomas Varghese", "Lissy Paul", "George Mathew", "Ancy Philip"] : ["Smitha Raphael", "Jose Antony", "Bindu Francis", "Shaju Davis", "Reena George"];
    for (const [i, n] of teachers.entries()) {
      const tid = (
        await db.query(
          "INSERT INTO catechism_teachers(tenant_id,name,gender,phone,joining_year,qualification,house_name,unit_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [tenantId, n, i % 2 ? "male" : "female", `+91 98000 ${t.key === "cathedral" ? 1 : 2}000${i} (sample)`, 2012 + i, "Diploma in Catechetics (sample)", `${n.split(" ")[1]} house`, unitId],
        )
      ).rows[0].id;
      await db.query("INSERT INTO catechism_class_teachers(tenant_id,class_id,teacher_id,role,start_date) VALUES($1,$2,$3,'class_teacher',$4)", [tenantId, classes[i], tid, `${year}-06-01`]);
      if (i === 0) {
        await db.query("INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,'catechism_teacher',$4) ON CONFLICT(email) DO NOTHING", [tenantId, `teacher@${t.domain}`, `${n} (sample catechism teacher)`, passwordHash]);
        await db.query("UPDATE catechism_teachers SET user_id=(SELECT id FROM users WHERE email=$1) WHERE id=$2", [`teacher@${t.domain}`, tid]);
      }
    }
    const exam = (await db.query("INSERT INTO catechism_exams(tenant_id,year_id,name,kind,exam_date,max_marks,pass_marks) VALUES($1,$2,'Half-yearly examination','term',$3,100,40) RETURNING id", [tenantId, y, `${year}-10-11`])).rows[0].id;
    const first = ["Abel", "Bella", "Christy", "Diya", "Evan", "Fiona", "Gabriel", "Hanna", "Ivan", "Jewel", "Kevin", "Liya", "Mathew", "Nevin", "Olivia", "Prince"];
    const houses = t.houses.map(([h]) => h);
    const linked = (await db.query("SELECT id FROM persons WHERE relation_to_head='Child' ORDER BY membership_no LIMIT 4")).rows;
    for (let i = 0; i < first.length; i++) {
      const std = [1, 2, 3, 3, 4][i % classes.length];
      const sid = (
        await db.query(
          "INSERT INTO catechism_students(tenant_id,name,gender,birth_date,guardian_name,guardian_relation,contact_phone,house_name,unit_id,admission_no,person_id) VALUES($1,$2,$3,$4,$5,'Father',$6,$7,$8,$9,$10) RETURNING id",
          [tenantId, `${first[i]} ${houses[i % 6]}`, i % 2 ? "female" : "male", `${year - 6 - std}-0${(i % 9) + 1}-1${i % 9}`, `${t.houses[i % 6][1][0]} (sample)`, `+91 97000 ${t.key === "cathedral" ? 1 : 2}00${String(i).padStart(2, "0")}`, `${houses[i % 6]} house`, unitId, `CAT-${1001 + i}`, linked[i]?.id || null],
        )
      ).rows[0].id;
      const enr = (
        await db.query("INSERT INTO catechism_enrollments(tenant_id,student_id,class_id,year_id,roll_no,textbook_issued,textbook_issued_on) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id", [
          tenantId, sid, classes[i % classes.length], y, String(Math.floor(i / classes.length) + 1), i % 3 !== 0, i % 3 !== 0 ? `${year}-06-07` : null,
        ])
      ).rows[0].id;
      await db.query("INSERT INTO catechism_marks(tenant_id,exam_id,enrollment_id,score,absent) VALUES($1,$2,$3,$4,false)", [tenantId, exam, enr, 28 + ((i * 17) % 70)]);
    }
  });
}

async function seedTrainingParish(t: Training) {
  const tenant = (await pool.query("SELECT id,name FROM tenants WHERE code=$1", [t.code])).rows[0];
  if (!tenant) throw new Error(`Training parish ${t.code} is missing: load the church directory first.`);
  await pool.query(
    `UPDATE tenants SET settings=jsonb_set(settings,'{directory,sample}',$2::jsonb,true) WHERE id=$1`,
    [
      tenant.id,
      JSON.stringify({
        hint: "Members, families, family units, register entries, archive volumes, bookings, trustees and catechism records in this parish are sample (dummy) data for training. The parish profile, clergy and Mass timings are real.",
      }),
    ],
  );
  await seedUsers(tenant.id, t, null);
  const units = await seedRecords(tenant.id, t, tenant.name);
  await seedUsers(tenant.id, t, units[0] || null);
  await seedTeam(tenant.id, t);
  await seedBookings(tenant.id, t);
  await seedParishLife(tenant.id, t, units[0] || null);
  return tenant;
}

async function seedCentral() {
  const arch = Object.fromEntries((await pool.query("SELECT code,id FROM archdioceses WHERE code IN ('TCR','IJK','EAM')")).rows.map((r) => [r.code, r.id]));
  const users: [string, string, string, string | null][] = [
    ["operator@vestry.example", "Super administrator (training login)", "platform_admin", null],
    ["overseer@vestry.example", "Overseer – view only (training login)", "overseer", null],
    ["admin@thrissur-archdiocese.example", "Thrissur archdiocese office (training login)", "archdiocese_admin", arch.TCR],
    ["staff@thrissur-archdiocese.example", "Thrissur curia office staff (training login)", "archdiocese_staff", arch.TCR],
    ["admin@irinjalakuda-eparchy.example", "Irinjalakuda eparchy office (training login)", "archdiocese_admin", arch.IJK],
    ["admin@ernakulam-archeparchy.example", "Ernakulam–Angamaly archeparchy office (training login)", "archdiocese_admin", arch.EAM],
  ];
  for (const [email, name, role, aid] of users)
    if (aid !== undefined)
      await pool.query("INSERT INTO users(email,name,role,archdiocese_id,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING", [email, name, role, aid, passwordHash]);
  // Archdiocese certificate templates (one design per certificate) for each archdiocese.
  await officeScoped({ role: "platform_admin" }, async (db) => {
    for (const aid of Object.values(arch))
      for (const [kind, design] of [["baptism", "classic"], ["confirmation", "cathedral"], ["holy_communion", "marian"], ["marriage", "royal"], ["death", "heritage"], ["burial", "stained"], ["birth", "modern"]])
        await db.query("INSERT INTO archdiocese_certificate_templates(archdiocese_id,kind,template_key) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [aid, kind, `${kind}:${design}`]);
  });
}

async function seedForaneOffice(t: Training) {
  const f = await officeScoped({ role: "platform_admin" }, async (db) => (await db.query("SELECT f.* FROM foranes f JOIN archdioceses a ON a.id=f.archdiocese_id WHERE a.code='TCR' AND f.code=$1", [t.foraneCode])).rows[0]);
  if (!f) return;
  await pool.query(
    "INSERT INTO users(email,name,role,archdiocese_id,forane_id,password_hash) VALUES($1,$2,'forane_admin',$3,$4,$5) ON CONFLICT(email) DO NOTHING",
    [t.foraneEmail, `${f.name} office (training login)`, f.archdiocese_id, f.id, passwordHash],
  );
  await officeScoped({ role: "platform_admin" }, async (db) => {
    const user = (await db.query("SELECT id FROM users WHERE email=$1", [t.foraneEmail])).rows[0];
    const title = `${DUMMY_PREFIX} Forane visitation – parish registers and church care`;
    if ((await db.query("SELECT 1 FROM forane_activities WHERE forane_id=$1 AND title=$2", [f.id, title])).rowCount) return;
    const activity = (
      await db.query(
        "INSERT INTO forane_activities(forane_id,archdiocese_id,category,title,description,coordinator,scheduled_on,due_on,created_by,updated_by,checklist) VALUES($1,$2,'visitation',$3,$4,$5,(now() AT TIME ZONE 'Asia/Kolkata')::date+7,(now() AT TIME ZONE 'Asia/Kolkata')::date+14,$6,$6,$7) RETURNING id",
        [f.id, f.archdiocese_id, title, `Review of parish registers, accounts and church care in each parish of the forane. ${SAMPLE_NOTE}`, f.vicar_name || "Forane vicar", user.id, JSON.stringify(initialChecklist("visitation"))],
      )
    ).rows[0];
    await db.query("INSERT INTO forane_activity_parishes(activity_id,forane_id,archdiocese_id,tenant_id) SELECT $1,$2,$3,id FROM tenants WHERE forane_id=$2", [activity.id, f.id, f.archdiocese_id]);
  });
}

try {
  await prepareThrissur();
  for (const d of loadDirectories()) {
    const c = await seedDirectory(d);
    console.log(`Directory: ${d.archdiocese.name} – ${c.parishes} parishes, ${c.foranes} foranes, ${c.clergy} priests.`);
  }
  await seedCentral();
  for (const t of TRAINING) {
    const tenant = await seedTrainingParish(t);
    await seedForaneOffice(t);
    console.log(`Training parish ready: ${tenant.name} – logins admin@, priest@, secretary@, clerk@, auditor@, archivist@, unit@, catechism@, teacher@${t.domain}`);
  }
  console.log("Central logins: operator@vestry.example, overseer@vestry.example, admin@ / staff@thrissur-archdiocese.example, admin@irinjalakuda-eparchy.example, admin@ernakulam-archeparchy.example. Password: SEED_PASSWORD in .env.");
  if (process.env.BOOTSTRAP_EMAIL && process.env.BOOTSTRAP_PASSWORD) {
    if (process.env.BOOTSTRAP_PASSWORD.length < 14) throw new Error("Bootstrap password too short.");
    await pool.query("INSERT INTO users(email,name,role,password_hash) VALUES($1,'Platform administrator','platform_admin',$2) ON CONFLICT(email) DO NOTHING", [
      process.env.BOOTSTRAP_EMAIL,
      await hash(process.env.BOOTSTRAP_PASSWORD),
    ]);
  }
} finally {
  await pool.end();
}
