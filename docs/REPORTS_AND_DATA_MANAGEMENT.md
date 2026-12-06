# Reports, data management and Learn Vestry

Migration `019_data_reset.sql`. Code: `server/reports.ts`, `server/xlsx.ts`, `server/data-reset.ts`, `shared/data-reset.ts`, `shared/guide.ts`, `src/reports.tsx`, `src/data-reset.tsx`, `src/help.tsx`.

## Report centre

Open **Reports** in the menu. Choose a report, refine it (year, register, exam), then download it as **Excel** (filterable workbook: title block, frozen header, filters, totals) or **PDF** (A4, parish letterhead, summary figures, page numbers). Downloads include every row; the screen shows the first 500.

| Group | Report | Who sees it |
|---|---|---|
| Registers | Register coverage by status · Sacraments and ceremonies by year · Register entries list | `reports.view` |
| Members | Households and members by unit | `members.view` (unit presidents: their unit only) |
| Members | Member directory (personal data) | `members.export`, purpose required |
| Members | Membership movements | `reports.view` |
| Certificates | Certificates issued | `reports.view` |
| Archive | Archive preservation · Digitisation progress | `reports.view` |
| Clergy & calendar | Parish clergy · Parish calendar and Mass timings | `clergy.view` / `calendar.view` |
| Catechism | Classes · Students · Exam results · Attendance | `catechism.view` |
| Oversight | Activity and audit summary (90 days) | `audit.view` |
| Archdiocese | Parish statistics · Catechism across parishes | central offices, with no parish selected |

Each report also follows the archdiocese's module switches: a report disappears when its module is turned off. Register, archive, certificate and oversight reports also need the Reports module. Viewing and downloading are written to the audit trail. Personal-data reports record the stated purpose and print a confidentiality line. Spreadsheet cells that start with `=`, `+`, `-` or `@` are written as text, which prevents formula injection.

The Excel writer has no dependencies (`server/xlsx.ts`). PDFs use the standard Latin fonts; characters those fonts can't show print as `?`, while the Excel file keeps every character.

## Data management (super administrator)

**Data management** appears only for the super administrator (`platform_admin`, with no parish selected). It offers two independent operations, each for every parish or for one parish:

| Operation | Removes | Keeps |
|---|---|---|
| Clear all church content | Members, households, relationships, photos, membership history; register entries, versions, amendments, annotations; certificates issued; archive volumes, originals (database rows and stored files), OCR jobs and results; parish clergy and calendar; forane activities and events (system-wide only); change alerts | Accounts and passwords, archdioceses, foranes, parishes and profiles, units, register forms, certificate template choices, access policies, **catechism**, audit trail |
| Clear catechism module | Academic years, classes, class teachers, teachers, students, enrolments, attendance, exams, marks, student and teacher photos | Everything else, including catechism head and teacher logins |

When church content is cleared, catechism students and teachers are only unlinked from the member register, so the catechism still works. Membership numbers start again from the parish prefix.

**Confirmation** is enforced by the server:

1. Review the counts, tick the acknowledgement and give a reason (at least 10 characters). This creates a single-use challenge that is valid for 10 minutes.
2. Type the phrase `CLEAR ALL CHURCH DATA` or `CLEAR CATECHISM DATA`.
3. Enter the super administrator's password.

Instead of the three steps, the super administrator can enter the **reset key**, if the server has `DATA_RESET_KEY` set (at least 24 characters). Each reset is recorded in `data_resets` and shown in Reset history with who, when, why, which method was used and the row counts. It is also logged as a security event, and in the parish's audit trail when one parish is cleared.

**How it is protected.** Deletion runs in the SECURITY DEFINER function `data_reset_run()`, owned by the schema owner, and only when `app.office_role` is `platform_admin`. Append-only triggers can be bypassed only by the schema owner while the reset function runs (`reset_bypass()`). The application role still cannot delete audit events, versions or originals, even if it sets the flag itself. Always back up the database first (see BACKUP_AND_RECOVERY.md).

## Learn Vestry

**Learn Vestry** is in everyone's menu. It opens on the guides for the signed-in person's role: numbered steps, a tip and a button that opens the right screen. Progress is saved on the device. It also has a glossary of every module and common questions. Trainers can browse other roles' guides. The content lives in `shared/guide.ts`.

## Training presentation

`docs/training/Vestry-Training-Guide.pptx` has 35 slides with real screenshots and presenter notes on every slide. It covers every module, in the order work happens in a parish.
