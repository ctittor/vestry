import "dotenv/config";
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
// Synthetic clergy, calendar, unit president and catechism data. Idempotent per parish.
async function seedParishLife(tenantId: string, code: string) {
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
  const demoForanes = await officeScoped(
    { role: "platform_admin" },
    async (db) => {
      const items = [];
      for (const [code, name] of [
        ["DEMO-MARY", "St. Mary Forane (demonstration)"],
        ["DEMO-JOSEPH", "St. Joseph Forane (demonstration)"],
      ]) {
        const arch = (await db.query("SELECT default_archdiocese() AS id"))
          .rows[0].id;
        await db.query(
          "INSERT INTO foranes(archdiocese_id,name,code,vicar_name) VALUES($1,$2,$3,'Synthetic Forane Vicar') ON CONFLICT(archdiocese_id,code) DO NOTHING",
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
    ["STMARY", "St. Mary’s Parish"],
    ["STJOSEPH", "St. Joseph’s Parish"],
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
    "Synthetic parishes ready. Emails: admin@stmary.example, priest@stmary.example, clerk@stmary.example, auditor@stmary.example, unit@stmary.example (unit president), catechism@stmary.example (catechism head), teacher@stmary.example (catechism teacher). Password is in local .env SEED_PASSWORD.",
  );
  await pool.query(
    "INSERT INTO users(email,name,role,password_hash) VALUES('operator@vestry.example','Synthetic platform operator','platform_admin',$1) ON CONFLICT(email) DO NOTHING",
    [passwordHash],
  );
  await pool.query(
    "INSERT INTO users(email,name,role,archdiocese_id,password_hash) VALUES('archdiocese@vestry.example','Synthetic archdiocese administrator','archdiocese_admin',default_archdiocese(),$1) ON CONFLICT(email) DO NOTHING",
    [passwordHash],
  );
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
