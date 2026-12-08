import "dotenv/config";
import { ensureTypes, nextNumber } from "./bookings.js";
import { hash } from "@node-rs/argon2";
import { pool, scoped } from "./db.js";
import { seedSchemas } from "./app.js";
import { officeScoped } from "./hierarchy.js";
import { initialChecklist } from "../shared/forane.js";
if (process.env.NODE_ENV === "production")
  throw new Error("Synthetic seed is forbidden in production.");
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 14)
  throw new Error("Set a private SEED_PASSWORD with at least 14 characters.");
const passwordHash = await hash(password);
const DEMO_ARCHDIOCESE = "Demo Archdiocese (dummy data)";
const DEMO_PARISH = { STMARY: "St. Mary’s Parish (Demo – dummy data)", STJOSEPH: "St. Joseph’s Parish (Demo – dummy data)" };
// Synthetic archdiocese register of priests and religious, with appointments and one transfer. Idempotent.
async function seedClergyRegistry() {
  await officeScoped({ role: "platform_admin" }, async (db) => {
    const aid = (await db.query("SELECT default_archdiocese() AS id")).rows[0].id;
    if (!aid || (await db.query("SELECT 1 FROM clergy_registry WHERE archdiocese_id=$1 LIMIT 1", [aid])).rowCount) return;
    const stmary = (await db.query("SELECT id FROM tenants WHERE code='STMARY'")).rows[0]?.id;
    const stjoseph = (await db.query("SELECT id FROM tenants WHERE code='STJOSEPH'")).rows[0]?.id;
    const person = async (no: string, kind: string, title: string, name: string, extra: Record<string, string> = {}) =>
      (
        await db.query(
          `INSERT INTO clergy_registry(archdiocese_id,registry_no,kind,title,name,religious_name,incardination,congregation,birth_date,ordination_date,
             profession_date,final_profession_date,feast_day,native_parish,languages,phone,email,status,notes)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'Malayalam, English',$15,$16,$17,'Synthetic demonstration record.') RETURNING *`,
          [
            aid, no, kind, title, name, extra.religious_name || "", extra.incardination || "diocesan", extra.congregation || "",
            extra.birth_date || null, extra.ordination_date || null, extra.profession_date || null, extra.final_profession_date || null,
            extra.feast_day || "", extra.native_parish || "", `+91 90000 1${no.slice(-3)}`, `${name.split(" ")[0].toLowerCase()}.${no.toLowerCase()}@registry.example`,
            extra.status || "active",
          ],
        )
      ).rows[0];
    const assign = async (p: any, tenant: string | null, place: string, role: string, start: string, end: string | null, reason: string | null, order = "") =>
      (
        await db.query(
          "INSERT INTO clergy_assignments(archdiocese_id,clergy_id,tenant_id,place,role,start_date,end_date,status,ended_reason,order_no) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
          [aid, p.id, tenant, place, role, start, end, end ? "completed" : "current", reason, order],
        )
      ).rows[0];
    /** Link an existing parish clergy row (seeded by the parish) to the register, as an archdiocese appointment. */
    const link = async (tenant: string, name: string, p: any, a: any) => {
      await db.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
      const pc = (await db.query("UPDATE parish_clergy SET registry_id=$2,assignment_id=$3 WHERE name=$1 AND status='current' RETURNING id", [name, p.id, a.id])).rows[0];
      await db.query("SELECT set_config('app.tenant_id','',true)");
      if (pc) await db.query("UPDATE clergy_assignments SET parish_clergy_id=$2 WHERE id=$1", [a.id, pc.id]);
    };
    const daniel = await person("PR-0001", "priest", "Rev. Fr.", "Daniel Thomas", { birth_date: "1978-03-12", ordination_date: "2005-12-28", feast_day: "Synthetic feast day", native_parish: "Synthetic home parish" });
    const joel = await person("PR-0002", "priest", "Rev. Fr.", "Joel Mathew", { birth_date: "1990-07-02", ordination_date: "2019-12-30" });
    const antony = await person("PR-0003", "priest", "Rev. Fr.", "Antony Varghese", { birth_date: "1985-01-20", ordination_date: "2012-12-27" });
    const paul = await person("PR-0004", "priest", "Rev. Fr.", "Paul Kurian", { birth_date: "1949-11-05", ordination_date: "1975-12-21", status: "retired" });
    await person("PR-0005", "priest", "Rev. Fr.", "George Pallikunnel", { birth_date: "1988-09-14", ordination_date: "2016-12-28" });
    const kevin = await person("DN-0001", "deacon", "Dn.", "Kevin George", { birth_date: "1997-04-08", ordination_date: "2026-04-18" });
    const celine = await person("RS-0001", "religious_sister", "Sr.", "Mary Celine", { religious_name: "Sr. Mary Celine CMC", incardination: "religious", congregation: "Congregation of the Mother of Carmel (synthetic)", birth_date: "1970-02-11", profession_date: "1992-05-16", final_profession_date: "1998-05-16" });
    const ancy = await person("RS-0002", "religious_sister", "Sr.", "Ancy Rose", { incardination: "religious", congregation: "Sisters of the Adoration (synthetic)", birth_date: "1994-10-30", profession_date: "2017-05-20" });
    if (stmary) {
      await link(stmary, "Daniel Thomas", daniel, await assign(daniel, stmary, "", "parish_priest", "2023-06-01", null, null, "ARCH/2023/041"));
      await link(stmary, "Joel Mathew", joel, await assign(joel, stmary, "", "assistant_vicar", "2025-05-15", null, null, "ARCH/2025/052"));
      await link(stmary, "Kevin George", kevin, await assign(kevin, stmary, "", "deacon", "2026-04-20", null, null));
      const a = await assign(ancy, stmary, "", "catechist", "2024-06-01", null, null, "CONV/2024/12");
      await db.query("SELECT set_config('app.tenant_id',$1,true)", [stmary]);
      const pc = (
        await db.query(
          "INSERT INTO parish_clergy(tenant_id,title,name,role,congregation,start_date,status,notes,registry_id,assignment_id) VALUES($1,'Sr.','Ancy Rose','religious_sister',$2,'2024-06-01','current','Appointed by the archdiocese.',$3,$4) RETURNING id",
          [stmary, ancy.congregation, ancy.id, a.id],
        )
      ).rows[0];
      await db.query("SELECT set_config('app.tenant_id','',true)");
      await db.query("UPDATE clergy_assignments SET parish_clergy_id=$2 WHERE id=$1", [a.id, pc.id]);
    }
    await assign(celine, null, "Carmel Convent, Kaloor (synthetic)", "superior", "2022-06-01", null, null, "CMC/2022/07");
    const from = await assign(antony, stjoseph || null, stjoseph ? "" : "St. Joseph's Parish", "assistant_vicar", "2021-06-01", "2025-05-31", "transfer", "ARCH/2021/033");
    const to = await assign(antony, null, "Archdiocesan Minor Seminary (synthetic)", "teacher", "2025-06-01", null, null, "ARCH/2025/087");
    await db.query(
      "INSERT INTO clergy_transfers(archdiocese_id,clergy_id,from_assignment_id,to_assignment_id,effective_date,order_no,order_date,reason) VALUES($1,$2,$3,$4,'2025-06-01','ARCH/2025/087','2025-05-10','Appointed to the seminary staff (synthetic).')",
      [aid, antony.id, from.id, to.id],
    );
    await assign(paul, null, "Holy Cross Church (synthetic)", "parish_priest", "2004-06-01", "2019-05-31", "retirement");
  });
}
// Synthetic clergy, calendar, unit president and catechism data. Idempotent per parish.
// Synthetic trustees, office staff, council and committee members. Idempotent per parish.
async function seedParishTeam(tenantId: string, code: string) {
  await scoped(tenantId, async (db) => {
    if ((await db.query("SELECT 1 FROM parish_team LIMIT 1")).rowCount) return;
    const tag = code === "STMARY" ? "1" : "2";
    const team: [string, string, string, string, string | null, number][] = [
      ["trustee", "Kaikkaran (Senior trustee)", "Joseph Varkey", "2025-01-01", "2027-12-31", 1],
      ["trustee", "Kaikkaran", "Thomas Chacko", "2025-01-01", "2027-12-31", 2],
      ["trustee", "Kaikkaran", "Mary Antony", "2025-01-01", "2027-12-31", 3],
      ["administrator", "Accountant", "Lissy George", "2023-04-01", null, 1],
      ["office_staff", "Office secretary", "Anil Joseph", "2021-06-01", null, 1],
      ["office_staff", "Sacristan", "Babu Paul", "2019-02-01", null, 2],
      ["council", "Parish council secretary", "Rosamma Jacob", "2025-01-01", "2027-12-31", 1],
      ["council", "Joint secretary", "Sebastian Mathew", "2025-01-01", "2027-12-31", 2],
      ["committee", "Finance committee member", "George Kurian", "2025-01-01", "2027-12-31", 1],
      ["committee", "Youth president", "Alan Thomas", "2026-01-01", "2026-12-31", 2],
    ];
    for (const [i, [category, position, name, start, end, order]] of team.entries())
      await db.query(
        "INSERT INTO parish_team(tenant_id,category,position,name,phone,email,term_start,term_end,sort_order,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'Synthetic demonstration record.')",
        [tenantId, category, position, name, `+91 9${tag}000 2${String(i).padStart(4, "0")}`, `${name.split(" ")[0].toLowerCase()}.${code.toLowerCase()}@team.example`, start, end, order],
      );
    await db.query(
      "INSERT INTO parish_team(tenant_id,category,position,name,term_start,term_end,status,sort_order,notes) VALUES($1,'trustee','Kaikkaran','Varghese Ouseph','2022-01-01','2024-12-31','former',1,'Synthetic former trustee.')",
      [tenantId],
    );
  });
}
async function seedBookings(tenantId: string, code: string) {
  await scoped(tenantId, async (db) => {
    if ((await db.query("SELECT 1 FROM bookings LIMIT 1")).rowCount) return;
    await ensureTypes(db, tenantId);
    const type = async (c: string) => (await db.query("SELECT id FROM booking_types WHERE code=$1", [c])).rows[0].id;
    const station = async (name: string, kind: string, place: string, order: number) =>
      (await db.query("INSERT INTO parish_stations(tenant_id,name,kind,place,sort_order) VALUES($1,$2,$3,$4,$5) RETURNING id", [tenantId, name, kind, place, order])).rows[0].id;
    const chapel = await station(code === "STMARY" ? "St. Joseph's Chapel" : "Little Flower Chapel", "chapel", "Synthetic hill ward", 1);
    const sub = await station(code === "STMARY" ? "Holy Cross Sub-parish" : "St. Antony's Mission Station", code === "STMARY" ? "sub_parish" : "mission_station", "Synthetic river side", 2);
    const day = (offset: number) => {
      const d = new Date(Date.now() + offset * 86400000);
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
    };
    // [type code, station, devotee, details, booked offset (days), service offset, time, amount, paid offset | null, mode]
    const rows: [string, string | null, string, Record<string, string>, number, number | null, string | null, number, number | null, string][] = [
      ["holy_mass", null, "Joseph Varkey", { intention: "Thanksgiving for the family", occasion: "Wedding anniversary" }, -150, -148, "06:30", 300, -150, "cash"],
      ["nercha", null, "Mary Antony", { vow_description: "Candles and oil for Our Lady" }, -120, null, null, 500, -120, "upi"],
      ["oppees", chapel, "Family of late Ouseph Chacko", { departed_name: "Late Ouseph Chacko", departed_date: "First anniversary" }, -95, -90, "16:00", 400, -95, "cash"],
      ["hall_booking", null, "Thomas Chacko", { function_name: "Wedding reception", venue: "Parish hall" }, -70, -40, "12:00", 15000, -68, "bank_transfer"],
      ["baptism", null, "George Kurian", { child_name: "Baby Ann George", parents: "George Kurian and Ancy George", godparents: "Alan Thomas" }, -45, -38, "10:30", 1000, -45, "cash"],
      ["offering", sub, "Rosamma Jacob", { beneficiary: "For the sick in the family", occasion: "Feast" }, -30, null, null, 1001, -30, "cash"],
      ["holy_mass", chapel, "Sebastian Mathew", { intention: "For the repose of the soul of late Annamma" }, -12, -10, "07:00", 300, -12, "upi"],
      ["novena", null, "Lissy George", { intention: "For a safe journey", days: "9" }, -6, 2, "17:30", 900, -6, "cash"],
      ["requiem_mass", null, "Anil Joseph", { departed_name: "Late Paulose Joseph", departed_date: "Tenth anniversary" }, -2, 1, "06:30", 500, null, "cash"],
      ["holy_mass", null, "Babu Paul", { intention: "Birthday thanksgiving", occasion: "Birthday" }, -1, 1, "06:30", 300, -1, "cash"],
      ["nercha", chapel, "Walk-in devotee", { vow_description: "Nercha meal (Nerchasadya) contribution" }, 0, null, null, 250, 0, "cash"],
      ["holy_mass", null, "Alan Thomas", { intention: "For success in examinations" }, 0, 3, "06:30", 300, null, "cash"],
      ["blessing", sub, "Mathew Kurian", { place: "New house, Synthetic ward 6", occasion: "House warming" }, 0, 5, "11:00", 0, null, "cash"],
    ];
    for (const [i, [code_, st, devotee, details, booked, svc, time, amount, paidOff, mode]] of rows.entries()) {
      const bookedOn = day(booked);
      const bookingNo = await nextNumber(db, tenantId, "BK", bookedOn);
      const paidOn = paidOff === null ? null : day(paidOff);
      const receiptNo = paidOn && amount > 0 ? await nextNumber(db, tenantId, "RC", paidOn) : null;
      await db.query(
        `INSERT INTO bookings(tenant_id,booking_no,receipt_no,type_id,station_id,devotee_name,phone,details,service_date,service_time,amount,status,payment_mode,payment_ref,paid_on,paid_at,
           received_by_name,completed_on,print_count,created_at,notes)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Parish office',$17,$18,$19,'Synthetic demonstration booking.')`,
        [
          tenantId, bookingNo, receiptNo, await type(code_), st, devotee, `+91 9${code === "STMARY" ? 1 : 2}000 3${String(i).padStart(4, "0")}`, JSON.stringify(details),
          svc === null ? null : day(svc), time, amount, receiptNo ? "paid" : "booked", receiptNo ? mode : null, receiptNo && mode !== "cash" ? `REF${100200 + i}` : "",
          receiptNo ? paidOn : null, receiptNo ? `${paidOn}T10:00:00+05:30` : null, svc !== null && svc < 0 ? day(svc) : null, receiptNo ? 1 : 0, `${bookedOn}T09:${String(10 + i).padStart(2, "0")}:00+05:30`,
        ],
      );
    }
  });
}
async function seedParishLife(tenantId: string, code: string) {
  await seedParishTeam(tenantId, code);
  await seedBookings(tenantId, code);
  await scoped(tenantId, async (db) => {
    if ((await db.query("SELECT 1 FROM parish_clergy LIMIT 1")).rowCount) return;
    const lower = code.toLowerCase();
    const clergy: Record<string, string> = {};
    for (const [key, title, name, role, start] of [
      ["pp", "Rev. Fr.", "Daniel Thomas", "parish_priest", "2023-06-01"],
      ["av", "Rev. Fr.", "Joel Mathew", "assistant_vicar", "2025-05-15"],
      ["rp", "Rev. Fr.", "Augustine Paul", "resident_priest", "2019-01-10"],
      ["dc", "Dn.", "Kevin George", "deacon", "2026-04-20"],
    ]) {
      clergy[key] = (
        await db.query(
          "INSERT INTO parish_clergy(tenant_id,title,name,role,start_date,congregation,languages,feast_day,phone,email) VALUES($1,$2,$3,$4,$5,'Synthetic diocese (demonstration)','Malayalam, English','Synthetic feast day','+91 90000 0000' || length($3),$6) RETURNING id",
          [tenantId, title, name, role, start, `${name.split(" ")[0].toLowerCase()}@clergy.${lower}.example`],
        )
      ).rows[0].id;
    }
    await db.query(
      "INSERT INTO parish_clergy(tenant_id,title,name,role,start_date,end_date,status) VALUES($1,'Rev. Fr.','Sebastian Joseph','parish_priest','2016-06-01','2023-05-31','former')",
      [tenantId],
    );
    // Link existing demonstration register entries to the parish priest as officiant.
    await db.query("SELECT set_config('app.correction','authorized',true)");
    await db.query(
      "UPDATE entries SET officiant_id=$1,officiant_role='Celebrant',minister='Rev. Fr. Daniel Thomas' WHERE officiant_id IS NULL",
      [clergy.pp],
    );
    await db.query("SELECT set_config('app.correction','',true)");
    const year = new Date().getFullYear();
    for (const [kind, title, starts, rec, days, time, lang, off] of [
      ["mass", "Holy Mass (Holy Qurbana)", `${year}-01-04`, "weekly", [0], "07:00", "Malayalam", "pp"],
      ["mass", "Holy Mass", `${year}-01-04`, "weekly", [0], "09:30", "English", "av"],
      ["mass", "Weekday Holy Mass", `${year}-01-05`, "weekly", [1, 2, 3, 4, 5, 6], "06:30", "Malayalam", "rp"],
      ["feast", "Parish feast (patron) — synthetic", `${year}-09-08`, "yearly", [], "17:00", "", "pp"],
      ["important_day", "Catechism day", `${year}-12-13`, "none", [], "09:00", "", ""],
      ["celebration", "Christmas carol procession", `${year}-12-20`, "none", [], "18:30", "", ""],
      ["meeting", "Parish council meeting", `${year}-12-14`, "none", [], "11:00", "", "pp"],
    ] as [string, string, string, string, number[], string, string, string][])
      await db.query(
        "INSERT INTO parish_calendar_events(tenant_id,kind,title,starts_on,recurrence,weekdays,start_time,language,officiant_id,location) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'Parish church')",
        [tenantId, kind, title, starts, rec, days, time, lang, off ? clergy[off] : null],
      );
    const unit = (await db.query("SELECT id FROM parish_units ORDER BY name LIMIT 1")).rows[0];
    if (unit)
      await db.query(
        "INSERT INTO users(tenant_id,email,name,role,password_hash,unit_id) VALUES($1,$2,'Synthetic unit president','unit_president',$3,$4) ON CONFLICT(email) DO NOTHING",
        [tenantId, `unit@${lower}.example`, passwordHash, unit.id],
      );
    // Catechism: one current year, classes 1–4 (division A/B for standard 3), teachers and students.
    const y = (
      await db.query(
        "INSERT INTO catechism_years(tenant_id,label,starts_on,ends_on,is_current) VALUES($1,$2,$3,$4,true) RETURNING id",
        [tenantId, `${year}-${String(year + 1).slice(2)}`, `${year}-06-01`, `${year + 1}-03-31`],
      )
    ).rows[0].id;
    await db.query(
      "INSERT INTO catechism_years(tenant_id,label,starts_on,ends_on) VALUES($1,$2,$3,$4)",
      [tenantId, `${year + 1}-${String(year + 2).slice(2)}`, `${year + 1}-06-01`, `${year + 2}-03-31`],
    );
    const classes: string[] = [];
    for (const [std, div] of [[1, ""], [2, ""], [3, "A"], [3, "B"], [4, ""]] as [number, string][])
      classes.push(
        (
          await db.query(
            "INSERT INTO catechism_classes(tenant_id,year_id,standard,division,room,schedule) VALUES($1,$2,$3,$4,$5,'Sunday 08:30–09:45') RETURNING id",
            [tenantId, y, std, div, `Room ${std}${div}`],
          )
        ).rows[0].id,
      );
    const teacherNames = ["Mercy Joseph", "Thomas Varghese", "Lissy Paul", "George Mathew", "Ancy Philip"];
    for (const [i, n] of teacherNames.entries()) {
      const tid = (
        await db.query(
          "INSERT INTO catechism_teachers(tenant_id,name,gender,phone,joining_year,qualification,house_name,unit_id) VALUES($1,$2,$3,$4,$5,'Synthetic qualification',$6,$7) RETURNING id",
          [tenantId, n, i % 2 ? "male" : "female", `+91 98000 1000${i}`, 2015 + i, n.split(" ")[1] + " house", unit?.id || null],
        )
      ).rows[0].id;
      await db.query(
        "INSERT INTO catechism_class_teachers(tenant_id,class_id,teacher_id,role,start_date) VALUES($1,$2,$3,'class_teacher',$4)",
        [tenantId, classes[i], tid, `${year}-06-01`],
      );
      if (i === 0)
        await db.query(
          "INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,'catechism_teacher',$4) ON CONFLICT(email) DO NOTHING",
          [tenantId, `teacher@${lower}.example`, n, passwordHash],
        );
      if (i === 0)
        await db.query("UPDATE catechism_teachers SET user_id=(SELECT id FROM users WHERE email=$1) WHERE id=$2", [`teacher@${lower}.example`, tid]);
    }
    await db.query(
      "INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,'Synthetic catechism head teacher','catechism_head',$3) ON CONFLICT(email) DO NOTHING",
      [tenantId, `catechism@${lower}.example`, passwordHash],
    );
    const exam = (
      await db.query(
        "INSERT INTO catechism_exams(tenant_id,year_id,name,kind,exam_date,max_marks,pass_marks) VALUES($1,$2,'Half-yearly examination','term',$3,100,40) RETURNING id",
        [tenantId, y, `${year}-10-12`],
      )
    ).rows[0].id;
    const first = ["Abel", "Bella", "Christy", "Diya", "Evan", "Fiona", "Gabriel", "Hanna", "Ivan", "Jewel", "Kevin", "Liya", "Mathew", "Neha", "Oliver", "Priya"];
    const families = ["Mathew", "Joseph", "Thomas", "George", "Philip", "Varghese"];
    const linked = (await db.query("SELECT id FROM persons ORDER BY membership_no LIMIT 4")).rows;
    for (let i = 0; i < first.length; i++) {
      const cls = classes[i % classes.length];
      const std = [1, 2, 3, 3, 4][i % classes.length];
      const sid = (
        await db.query(
          "INSERT INTO catechism_students(tenant_id,name,gender,birth_date,guardian_name,guardian_relation,contact_phone,house_name,unit_id,admission_no,person_id) VALUES($1,$2,$3,$4,$5,'Father',$6,$7,$8,$9,$10) RETURNING id",
          [
            tenantId,
            `${first[i]} ${families[i % 6]}`,
            i % 2 ? "female" : "male",
            `${year - 6 - std}-0${(i % 9) + 1}-1${i % 9}`,
            `Synthetic parent ${families[i % 6]}`,
            `+91 97000 200${String(i).padStart(2, "0")}`,
            `${families[i % 6]} house`,
            unit?.id || null,
            `CAT-${1001 + i}`,
            linked[i]?.id || null,
          ],
        )
      ).rows[0].id;
      const enr = (
        await db.query(
          "INSERT INTO catechism_enrollments(tenant_id,student_id,class_id,year_id,roll_no,textbook_issued,textbook_issued_on) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
          [tenantId, sid, cls, y, String(Math.floor(i / classes.length) + 1), i % 3 !== 0, i % 3 !== 0 ? `${year}-06-08` : null],
        )
      ).rows[0].id;
      await db.query(
        "INSERT INTO catechism_marks(tenant_id,exam_id,enrollment_id,score,absent) VALUES($1,$2,$3,$4,false)",
        [tenantId, exam, enr, 28 + ((i * 17) % 70)],
      );
    }
  });
}
try {
  // The demonstration archdiocese, foranes and parishes are dummy data, labelled so in every list. They are
  // the first archdiocese created (default_archdiocese()), so every demo login keeps working.
  await officeScoped({ role: "platform_admin" }, async (db) => {
    await db.query(
      `UPDATE archdioceses SET name=$1,short_name='Demo',code='DEMO',notes=$2,source='Synthetic demonstration data'
        WHERE id=(SELECT id FROM archdioceses ORDER BY created_at LIMIT 1) AND NOT EXISTS(SELECT 1 FROM archdioceses WHERE code='DEMO' AND id<>(SELECT id FROM archdioceses ORDER BY created_at LIMIT 1))`,
      [DEMO_ARCHDIOCESE, "Dummy content for demonstration and training. Delete before going live."],
    );
  });
  const demoForanes = await officeScoped(
    { role: "platform_admin" },
    async (db) => {
      const items = [];
      for (const [code, name] of [
        ["DEMO-MARY", "St. Mary Forane (Demo – dummy data)"],
        ["DEMO-JOSEPH", "St. Joseph Forane (Demo – dummy data)"],
      ]) {
        const arch = (await db.query("SELECT default_archdiocese() AS id"))
          .rows[0].id;
        await db.query(
          "INSERT INTO foranes(archdiocese_id,name,code,vicar_name) VALUES($1,$2,$3,'Synthetic Forane Vicar') ON CONFLICT(archdiocese_id,code) DO UPDATE SET name=excluded.name",
          [arch, name, code],
        );
        items.push(
          (
            await db.query(
              "SELECT * FROM foranes WHERE archdiocese_id=$1 AND code=$2",
              [arch, code],
            )
          ).rows[0],
        );
      }
      return items;
    },
  );
  await officeScoped({ role: "platform_admin" }, async (db) => {
    const arch = (await db.query("SELECT default_archdiocese() AS id")).rows[0].id;
    for (const [kind, design] of [
      ["baptism", "classic"],
      ["confirmation", "cathedral"],
      ["holy_communion", "marian"],
      ["marriage", "royal"],
      ["death", "heritage"],
      ["burial", "stained"],
      ["birth", "modern"],
    ])
      await db.query(
        "INSERT INTO archdiocese_certificate_templates(archdiocese_id,kind,template_key) SELECT $1,$2,$3 WHERE EXISTS(SELECT 1 FROM archdioceses WHERE id=$1) ON CONFLICT DO NOTHING",
        [arch, kind, `${kind}:${design}`],
      );
  });
  for (const [code, name] of [
    ["STMARY", DEMO_PARISH.STMARY],
    ["STJOSEPH", DEMO_PARISH.STJOSEPH],
  ]) {
    const {
      rows: [t],
    } = await pool.query(
      "INSERT INTO tenants(name,code,status) VALUES($1,$2,'active') ON CONFLICT(code) DO UPDATE SET name=excluded.name RETURNING *",
      [name, code],
    );
    const demoForane = demoForanes[code === "STMARY" ? 0 : 1];
    await pool.query(
      "UPDATE tenants SET forane_id=$1 WHERE id=$2 AND forane_id IS NULL AND archdiocese_id=$3",
      [demoForane.id, t.id, demoForane.archdiocese_id],
    );
    await officeScoped({ role: "platform_admin" }, async (db) => {
      await db.query(
        "UPDATE foranes SET head_parish_id=coalesce(head_parish_id,$1) WHERE id=$2 AND EXISTS(SELECT 1 FROM tenants WHERE id=$1 AND forane_id=$2)",
        [t.id, demoForane.id],
      );
    });
    await pool.query(
      "UPDATE tenants SET address=coalesce(nullif(address,''),$2),phone=coalesce(nullif(phone,''),$3),email=coalesce(nullif(email,''),$4) WHERE id=$1",
      [
        t.id,
        code === "STMARY"
          ? "Church Road, Kaloor, Kochi, Kerala 682017 (synthetic)"
          : "Market Junction, Edappally, Kochi, Kerala 682024 (synthetic)",
        code === "STMARY" ? "+91 484 000 1001" : "+91 484 000 2002",
        `office@${code.toLowerCase()}.example`,
      ],
    );
    await scoped(t.id, async (db) => {
      for (const [role, label] of [
        ["admin", "Anna Mathew"],
        ["priest", "Fr. Daniel Thomas"],
        ["clerk", "Maria Joseph"],
        ["auditor", "Thomas George"],
      ])
        await db.query(
          "INSERT INTO users(tenant_id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING",
          [
            t.id,
            `${role}@${code.toLowerCase()}.example`,
            label,
            role,
            passwordHash,
          ],
        );
      await seedSchemas(db, t.id);
      if (
        Number((await db.query("SELECT count(*) FROM persons")).rows[0].count) >
        0
      )
        return;
      const {
        rows: [admin],
      } = await db.query(
        "SELECT id FROM users WHERE tenant_id=$1 AND role='admin'",
        [t.id],
      );
      const {
        rows: [priest],
      } = await db.query(
        "SELECT id FROM users WHERE tenant_id=$1 AND role='priest'",
        [t.id],
      );
      await db.query(
        "INSERT INTO organisations(tenant_id,name,kind,code,address) VALUES($1,$2,'Parish',$3,'Kochi, Kerala, India')",
        [t.id, name, code],
      );
      const familyIds = [];
      for (const [family, unit] of [
        ["Mathew family", "St. Luke"],
        ["Joseph family", "Holy Family"],
        ["Thomas family", "St. Luke"],
        ["George family", "St. Peter"],
        ["Philip family", "Holy Family"],
        ["Varghese family", "St. Peter"],
      ]) {
        const parishUnit =
          (
            await db.query(
              "INSERT INTO parish_units(tenant_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",
              [t.id, unit],
            )
          ).rows[0] ||
          (
            await db.query(
              "SELECT id FROM parish_units WHERE lower(btrim(name))=lower(btrim($1))",
              [unit],
            )
          ).rows[0];
        const {
          rows: [h],
        } = await db.query(
          "INSERT INTO households(tenant_id,name,unit_id,address,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id",
          [t.id, family, parishUnit.id, "Synthetic address · Kochi", admin.id],
        );
        familyIds.push(h.id);
      }
      const names = [
        "Clara Mathew",
        "Noah Joseph",
        "Agnes Thomas",
        "Elias George",
        "Rose Philip",
        "Luka Varghese",
        "Sarah Mathew",
        "Jacob Joseph",
        "Miriam Thomas",
        "Aaron George",
        "Esther Philip",
        "Isaac Varghese",
        "Anna Mathew",
        "Paul Joseph",
        "Ruth Thomas",
        "David George",
        "Eva Philip",
        "John Varghese",
      ];
      const schemas = (
        await db.query("SELECT * FROM register_schemas ORDER BY kind")
      ).rows;
      for (let i = 0; i < names.length; i++) {
        const {
          rows: [p],
        } = await db.query(
          "INSERT INTO persons(tenant_id,name,membership_no,household_id,birth_date,date_precision,status) VALUES($1,$2,$3,$4,$5,'exact','active') RETURNING id",
          [
            t.id,
            names[i],
            `SM-${String(1001 + i)}`,
            familyIds[i % 6],
            `${1980 + i}-03-14`,
          ],
        );
        const s = schemas[i % schemas.length];
        const state = i < 5 ? "submitted" : i < 8 ? "draft" : "approved";
        const {
          rows: [e],
        } = await db.query(
          "INSERT INTO entries(tenant_id,schema_id,person_id,entry_no,event_date,date_precision,place,minister,status,created_by,submitted_by,approved_by,approved_at,source_page,source_row,fields,subject_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,$13,$14,$15,$16) RETURNING *",
          [
            t.id,
            s.id,
            p.id,
            `${s.kind.slice(0, 3).toUpperCase()}-2026-${String(i + 1).padStart(3, "0")}`,
            `2026-11-${String(19 - (i % 15)).padStart(2, "0")}`,
            "exact",
            name,
            "Fr. Daniel Thomas",
            state,
            admin.id,
            state === "approved" ? priest.id : null,
            state === "approved" ? new Date() : null,
            String(42 + i),
            String((i % 8) + 1),
            JSON.stringify(
              Object.fromEntries(s.fields.map((f: any) => [f.key, null])),
            ),
            names[i],
          ],
        );
        await db.query(
          "INSERT INTO entry_versions(tenant_id,entry_id,revision,snapshot,actor_id,reason) VALUES($1,$2,1,$3,$4,$5)",
          [
            t.id,
            e.id,
            JSON.stringify(e),
            admin.id,
            "Synthetic development fixture",
          ],
        );
      }
      for (const [title, kind, range, condition] of [
        ["Baptism register · Volume IV", "baptism", "1980–1995", "Fair"],
        ["Marriage register · Volume II", "marriage", "1960–1985", "Good"],
        ["Parish chronicles", "historical", "1948–1979", "Fragile"],
      ])
        await db.query(
          "INSERT INTO volumes(tenant_id,title,collection,kind,date_range,condition,custodian,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            t.id,
            title,
            "Parish historical registers",
            kind,
            range,
            condition,
            "Parish archive",
            "Synthetic collection. No real personal records.",
          ],
        );
      await db.query(
        "INSERT INTO audit_events(tenant_id,actor_id,action,resource,request_id,detail) VALUES($1,$2,'development.seed','tenant','seed','{\"synthetic\":true}')",
        [t.id, admin.id],
      );
    });
    await seedParishLife(t.id, code);
  }
  console.log(
    "Synthetic parishes ready. Emails: admin@stmary.example, priest@stmary.example, clerk@stmary.example, auditor@stmary.example, unit@stmary.example (unit president), catechism@stmary.example (catechism head), teacher@stmary.example (catechism teacher), staff@vestry.example (archdiocese office staff). Password is in local .env SEED_PASSWORD.",
  );
  await pool.query(
    "INSERT INTO users(email,name,role,password_hash) VALUES('operator@vestry.example','Synthetic platform operator','platform_admin',$1) ON CONFLICT(email) DO NOTHING",
    [passwordHash],
  );
  await pool.query(
    "INSERT INTO users(email,name,role,password_hash) VALUES('overseer@vestry.example','Synthetic overseer (view only)','overseer',$1) ON CONFLICT(email) DO NOTHING",
    [passwordHash],
  );
  await pool.query(
    "INSERT INTO users(email,name,role,archdiocese_id,password_hash) VALUES('archdiocese@vestry.example','Synthetic archdiocese administrator','archdiocese_admin',default_archdiocese(),$1) ON CONFLICT(email) DO NOTHING",
    [passwordHash],
  );
  await pool.query(
    "INSERT INTO users(email,name,role,archdiocese_id,password_hash) VALUES('staff@vestry.example','Synthetic archdiocese office staff','archdiocese_staff',default_archdiocese(),$1) ON CONFLICT(email) DO NOTHING",
    [passwordHash],
  );
  await seedClergyRegistry();
  for (const [index, f] of demoForanes.entries()) {
    const email =
      index === 0 ? "forane@vestry.example" : "forane.stjoseph@vestry.example";
    await pool.query(
      "INSERT INTO users(email,name,role,archdiocese_id,forane_id,password_hash) VALUES($1,'Synthetic forane administrator','forane_admin',$2,$3,$4) ON CONFLICT(email) DO NOTHING",
      [email, f.archdiocese_id, f.id, passwordHash],
    );
    await officeScoped({ role: "platform_admin" }, async (db) => {
      const user = (
        await db.query("SELECT id FROM users WHERE email=$1", [email])
      ).rows[0];
      const title = "Parish visitation and records review (demonstration)";
      if (
        (
          await db.query(
            "SELECT id FROM forane_activities WHERE forane_id=$1 AND title=$2",
            [f.id, title],
          )
        ).rowCount
      )
        return;
      const activity = (
        await db.query(
          "INSERT INTO forane_activities(forane_id,archdiocese_id,category,title,description,coordinator,scheduled_on,due_on,created_by,updated_by,checklist) VALUES($1,$2,'visitation',$3,'Prepare a summary of parish registers, church care and follow-up actions. Synthetic demonstration only.','Synthetic Forane Vicar',(now() AT TIME ZONE 'Asia/Kolkata')::date+7,(now() AT TIME ZONE 'Asia/Kolkata')::date+14,$4,$4,$5) RETURNING id",
          [
            f.id,
            f.archdiocese_id,
            title,
            user.id,
            JSON.stringify(initialChecklist("visitation")),
          ],
        )
      ).rows[0];
      await db.query(
        "INSERT INTO forane_activity_parishes(activity_id,forane_id,archdiocese_id,tenant_id) SELECT $1,$2,$3,id FROM tenants WHERE forane_id=$2",
        [activity.id, f.id, f.archdiocese_id],
      );
    });
  }
  // Real church directory (Thrissur, Irinjalakuda, Ernakulam-Angamaly). Skip with SEED_SKIP_DIRECTORY=1.
  if (!process.env.SEED_SKIP_DIRECTORY) {
    const { loadDirectories, seedDirectory } = await import("./seed-directory.js");
    for (const d of loadDirectories()) {
      const c = await seedDirectory(d);
      console.log(`Directory: ${d.archdiocese.name} – ${c.parishes} parishes, ${c.foranes} foranes.`);
    }
  }
  if (process.env.BOOTSTRAP_EMAIL && process.env.BOOTSTRAP_PASSWORD) {
    if (process.env.BOOTSTRAP_PASSWORD.length < 14)
      throw new Error("Bootstrap password too short.");
    await pool.query(
      "INSERT INTO users(email,name,role,password_hash) VALUES($1,'Platform administrator','platform_admin',$2) ON CONFLICT(email) DO NOTHING",
      [process.env.BOOTSTRAP_EMAIL, await hash(process.env.BOOTSTRAP_PASSWORD)],
    );
  }
} finally {
  await pool.end();
}
