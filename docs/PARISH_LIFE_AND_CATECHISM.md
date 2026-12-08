# Parish life, officiants, unit presidents and catechism

Migration `017_parish_life_catechism.sql` adds the features below. Apply it with `npm run db:migrate`; `npm run db:seed` adds synthetic demonstration data (clergy, calendar, a unit president, catechism classes) to existing local parishes.

## Officiant on every sacrament and ceremony

Every register entry (baptism, birth, confirmation, First Holy Communion, marriage, death, burial and any configured register) records who led the ceremony:

| Field | Purpose |
| --- | --- |
| `officiant_id` | Link to a priest in the parish clergy list (current or former). Same-parish only (composite tenant key). |
| `minister` | The officiant's name **as recorded**. Filled from the clergy list automatically, or typed for visiting bishops, priests from other parishes and historical registers. |
| `officiant_role` | Role in the ceremony: celebrant, bishop, delegated priest, assisting priest, deacon… |

The form label adapts to the register (for example "Minister of confirmation (bishop / delegated priest)", "Officiating priest (assisting witness)"). The officiant shows in register lists, entry detail, global search, amendments (corrections go through the independent approval workflow), certificate PDFs (`Officiant:` line) and the certificate template placeholder `{{officiant}}` (also `{{place}}`). Submitting a baptism, confirmation, First Holy Communion or marriage without an officiant asks for confirmation; it is not blocked, because historical registers may be illegible. Parish calendar items (Masses, feasts, functions) also carry a celebrant.

## Parish clergy

**Parish clergy** (navigation → Parish life) records the parish priest (vicar), priest in charge, vicars, assistant vicars, resident and visiting priests, deacons and bishops, with title, diocese/congregation, home parish, ordination date, birth date, feast day, languages, phone, email, address, period of service, notes and a private photo. Saving a new current parish priest moves the previous one to *former clergy*; the database allows only one current parish priest per parish. Former clergy stay available as officiants for historical entries. Everyone in the parish can view the list (`clergy.view`); administrators and priests manage it (`clergy.manage`).

## Parish calendar

**Parish calendar** has month, agenda and Mass-timing views, category filters and a day panel; the Overview and Unit home show a widget with today's Mass timings and the next three weeks. Categories: feast, Holy Mass, important day, celebration, function, meeting, other. Items may repeat daily, weekly (chosen weekdays — used for Mass timings), monthly or yearly, until an optional end date, and may span several days. Each item can record place, language/rite and celebrant.

The principal celebrations of the General Roman Calendar (Easter cycle computed, Advent, solemnities, standard Holy Week transfers, and St Thomas / St Alphonsa / St Teresa of Kolkata as kept in India) are shown automatically. Dioceses transfer some days (Epiphany, Ascension, Corpus Christi); a parish can hide the general calendar (checkbox on the page) and enter its approved local dates instead. The software does not decide liturgical rules.

Permissions: `calendar.view` for every parish role; `calendar.manage` for administrators, priests, secretaries and clerks.

## Unit president login

Role **Unit president** (`unit_president`) is a parish login tied to one parish unit (`users.unit_id`, required for this role). It is created from Administration → Staff (invite or change role, then choose the unit).

- Can view, add and edit households and members **of that unit only**, and submit households for parish review. **Add a family** records the household and all its members in one step with automatic membership numbers (`POST /api/v1/households/quick`).
- Cannot approve households, and can never view or record sacraments, archives, certificates, reports or audit data. Grants for those permissions are ignored for this role.
- Enforcement is in PostgreSQL: a transaction-local `app.unit_id` plus `RESTRICTIVE` RLS policies limit units, households, persons, photos, relationships and membership history to the unit and hide every register/archive/certificate table. It applies to every API path, including search, profiles, alerts and photos.
- Membership numbers come from `next_membership_no()`, which numbers across the whole parish so presidents of different units never collide.

## Catechism module

**Catechism** is an independent main module for each parish (parish → forane → archdiocese through the existing hierarchy). Central offices see a cross-parish overview (students, teachers, classes, textbooks pending) under **Catechism overview**; selecting a parish opens its full catechism.

| Area | What it records |
| --- | --- |
| Academic years | Label, dates, one current year. |
| Classes | Standard (Nursery, 1–12), division (A, B, C…), schedule, room, capacity. |
| Teachers | Name, gender, date of birth (age), phone, email, house name, address, unit, qualification, joining year, status, photo, optional link to the member register and to a login. |
| Class teachers | Class teacher (in charge) and assistants with start/end dates. **Change class teacher** closes the previous assignment and keeps the history. |
| Students | Name, gender, date of birth (age), parent/guardian and relationship, contact number, unit, house name, address/location, admission number, status, photo, optional link to the member register. **Link to parish member register** pre-fills details from the member and household. |
| Enrolment | One class per student per academic year, roll number, status (enrolled, promoted, retained, completed, transferred, discontinued). |
| Textbooks | Issued / not issued with date and note, per student or in bulk for selected students. |
| Attendance | Present/absent per class day, attendance percentage per student. |
| Exams & results | Unit test, term, final and diocesan exams with maximum and pass marks; marks entry per class with pass/fail; results summary. |
| Year-end promotion | Suggested from the final exam (passed → next standard, otherwise repeat; Standard 12 → completed); each decision can be changed before confirming. Creates the next year's enrolments. |
| Sacraments | Student and teacher profiles and class rosters show baptism, First Holy Communion and confirmation from the parish registers (✓ approved, … awaiting approval, or not found). Read-only; recording stays with the parish office. |

Roles and permissions:

- `catechism.manage` — parish administrators, priests, secretaries, clerks and the **Catechism head teacher** role (`catechism_head`).
- **Catechism teacher** (`catechism_teacher`) — a login linked to a teacher profile (Administration invite, or *Create teacher login* on the teacher profile).
  - **Own classes** (open class-teacher or assistant assignment): view and edit — student details and photos, roll numbers, attendance, marks and textbooks. Enrolment status, class moves and the member-register link stay with the catechism office.
  - **Other classes of the parish**: view only — class rosters, student profiles, attendance and marks, clearly marked "view only". Every change is refused by the API.
  - **My profile** tab: the teacher views their classes (current and earlier) and updates their own name, gender, date of birth, phone, email, house name, address, qualification and photo. Unit, joining year, status and the member link are managed by the office.
- `catechism.view` read-only for auditors.

All catechism tables use forced tenant RLS, and actions are written to the parish audit log.

## Demonstration accounts (local seed)

`unit@lourdescathedral.example` (unit president), `catechism@lourdescathedral.example` (catechism head), `teacher@lourdescathedral.example` (catechism teacher), and the same for `@doloursbasilica.example`, using your local `SEED_PASSWORD`.

## Assumptions to confirm with the diocese

- The general calendar list and transfers follow the universal Roman norms; local proper calendars (Syro-Malabar, diocesan) should be entered as parish items or confirmed before relying on the automatic list.
- Catechism standards 1–12 and the pass-mark defaults (40/100) are configurable per exam and are not diocesan rules.
- Unit presidents' household records always go through parish-office review before approval.
