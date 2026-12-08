/*
 * "Learn Vestry" content: role-based, step-by-step guides and a module glossary.
 * Used by the in-app help page (src/help.tsx) and the training presentation (tools/make-training-deck).
 */
export type GuideRole =
  | "platform_admin"
  | "overseer"
  | "archdiocese_admin"
  | "archdiocese_staff"
  | "forane_admin"
  | "admin"
  | "priest"
  | "secretary"
  | "clerk"
  | "archivist"
  | "auditor"
  | "unit_president"
  | "catechism_head"
  | "catechism_teacher";

export const roleGuideLabels: Record<GuideRole, { label: string; summary: string }> = {
  platform_admin: { label: "Super administrator", summary: "Runs the whole system: every archdiocese, parish and account, plus data management." },
  overseer: { label: "Overseer (view only)", summary: "Sees everything entered by every archdiocese, forane, parish, sub-parish and unit, without any power to add, edit or delete." },
  archdiocese_admin: { label: "Archdiocese administrator", summary: "Oversees all parishes of the archdiocese, chooses certificate templates and controls access." },
  archdiocese_staff: { label: "Archdiocese office staff", summary: "Enters churches, foranes, priests and religious and other details for the archdiocese, with the access the super administrator allows." },
  forane_admin: { label: "Forane administrator", summary: "Oversees the parishes of one forane and coordinates forane activities." },
  admin: { label: "Parish administrator", summary: "Sets up the parish, manages staff accounts and oversees every module." },
  priest: { label: "Parish priest", summary: "Approves register entries, signs certificates and oversees parish records." },
  secretary: { label: "Parish secretary", summary: "Keeps members, households and registers up to date and prepares certificates." },
  clerk: { label: "Record clerk", summary: "Enters members and register entries and sends them for approval." },
  archivist: { label: "Archivist", summary: "Preserves register books as digital originals and transcribes them." },
  auditor: { label: "Auditor", summary: "Reviews records, reports and the audit trail without changing them." },
  unit_president: { label: "Unit president", summary: "Keeps the families and members of one parish unit up to date." },
  catechism_head: { label: "Catechism head", summary: "Runs the catechism: years, classes, teachers, students, exams and attendance." },
  catechism_teacher: { label: "Catechism teacher", summary: "Takes attendance and marks for their own class; can view other classes." },
};

export type GuideStep = { title: string; detail: string };
export type Guide = {
  id: string;
  title: string;
  summary: string;
  module: string;
  page?: string;
  roles: GuideRole[] | "all";
  steps: GuideStep[];
  tip?: string;
};

const parishStaff: GuideRole[] = ["admin", "priest", "secretary", "clerk"];
const central: GuideRole[] = ["platform_admin", "archdiocese_admin", "archdiocese_staff", "forane_admin"];

export const guides: Guide[] = [
  {
    id: "archdioceses",
    title: "Add an archdiocese and switch between archdioceses",
    summary: "The super administrator runs any number of archdioceses, eparchies or dioceses in one system.",
    module: "Archdioceses",
    page: "Archdioceses",
    roles: ["platform_admin"],
    steps: [
      { title: "Open Archdioceses", detail: "With no parish open, choose Archdioceses at the top of the menu. Each card shows the archdiocese, its head, cathedral, contact details and counts of foranes, parishes, clergy and members." },
      { title: "Add an archdiocese", detail: "Choose Add archdiocese. Enter the name, a short code (for example TCR), the kind (archdiocese, archeparchy, eparchy…), the rite and the head. Optionally create its first administrator: they must choose a new password at first sign-in." },
      { title: "Work inside one archdiocese", detail: "Use the archdiocese switch in the top bar (or Open on a card). Every list, dashboard, report and register then shows that archdiocese only. Choose All archdioceses to see everything again." },
      { title: "Suspend, archive or delete", detail: "Suspend stops all changes by that archdiocese's offices and parishes while keeping their records readable. Archive is allowed once it has no live parishes. Delete is possible only for an empty archdiocese." },
    ],
    tip: "Every change asks for a reason and is kept in the security history.",
  },
  {
    id: "overseer",
    title: "Look at everything as the Overseer",
    summary: "A view-only account between the super administrator and the archdioceses.",
    module: "Archdioceses",
    page: "Archdioceses",
    roles: ["overseer", "platform_admin"],
    steps: [
      { title: "Choose an archdiocese", detail: "Use the archdiocese switch in the top bar, or Open on an archdiocese card. Choose All archdioceses to compare them." },
      { title: "Open any parish", detail: "In the Parish directory choose Open parish to see its members, registers, bookings, catechism, clergy and calendar exactly as the parish does." },
      { title: "Read, download, report", detail: "Reports and downloads work as for other central users. A View only banner is always shown, and Vestry refuses any attempt to add, edit or delete." },
      { title: "Create an Overseer (super administrator)", detail: "In Parish directory → Archdiocese access choose Add archdiocese user and the role Overseer (view only). The Overseer is not tied to any archdiocese." },
    ],
  },
  {
    id: "church-directory-data",
    title: "Use the real church directory",
    summary: "Parishes of Thrissur, Irinjalakuda and Ernakulam-Angamaly come from each archdiocese's public directory.",
    module: "Parish directory",
    page: "Parish directory",
    roles: ["platform_admin", "overseer", "archdiocese_admin", "archdiocese_staff", "forane_admin", "admin", "priest", "secretary"],
    steps: [
      { title: "What is real", detail: "Archdiocese profiles, foranes and forane vicars, parish names and places, each Thrissur and Irinjalakuda parish's vicar and assistant vicars, phone, year established and families, Thrissur's weekly Mass timings, documented parish festivals and the Syro-Malabar liturgical year." },
      { title: "What is dummy", detail: "Where an archdiocese does not publish a detail, the parish shows a yellow Source gap note. Missing Mass timings get one placeholder titled [Dummy] Sunday Holy Qurbana. Replace it in the Parish calendar and delete the placeholder." },
      { title: "Titular feasts", detail: "Each church's feast is set on the liturgical day of its patron. If the parish keeps it on another Sunday, edit the date in the Parish calendar." },
      { title: "Members stay private", detail: "No member, family or sacramental record comes from the internet. Each parish enters its own. The two training parishes (Lourdes Metropolitan Cathedral and Dolours Basilica, Thrissur) hold sample members and records, as their dashboard notes." },
    ],
    tip: "The source page of every parish is shown on its dashboard, so details can be checked and updated.",
  },
  {
    id: "first-sign-in",
    title: "Sign in and secure your account",
    summary: "Your first five minutes: sign in, choose your own password and protect your account.",
    module: "My account",
    page: "My account",
    roles: "all",
    steps: [
      { title: "Sign in", detail: "Open Vestry, enter the email address and password your administrator gave you, and choose Sign in to workspace." },
      { title: "Change the default password", detail: "Open My account (your name at the bottom of the menu). Under Change your password, enter the current password, then a new one of at least 14 characters, twice. The meter shows how strong it is." },
      { title: "Set up the authenticator (if asked)", detail: "Administrators and priests may be asked for a second step. Scan the QR code with an authenticator app, enter the 6-digit code and choose Verify & enable." },
      { title: "Check your sessions", detail: "Active sessions lists the devices signed in to your account. Changing your password signs out every other device." },
      { title: "Forgot your password?", detail: "Ask your parish, archdiocese or super administrator to reset it. You will get a temporary password and must choose a new one when you next sign in." },
    ],
    tip: "A short sentence of four or more words is easy to remember and hard to guess.",
  },
  {
    id: "find-your-way",
    title: "Find your way around",
    summary: "The menu, search, notifications and what changes on a phone.",
    module: "Overview",
    page: "Overview",
    roles: "all",
    steps: [
      { title: "Use the menu", detail: "The left menu shows only the modules your role may use. Modules the archdiocese has switched off do not appear." },
      { title: "Search anything", detail: "Use the search box at the top (or Ctrl K) to find a member, register entry or archived page by name or number." },
      { title: "Watch notifications", detail: "The bell shows alerts that need your attention, such as entries waiting for approval or changes to households." },
      { title: "Work on a phone or tablet", detail: "On small screens open the menu with the button at the top left. Tables scroll sideways and forms become a single column." },
      { title: "Come back to this guide", detail: "Learn Vestry is always in the menu. Mark guides as done to track your progress." },
    ],
  },
  {
    id: "add-family",
    title: "Add a family and its members",
    summary: "Create a household, add every member with their relationship, and send it for review.",
    module: "Members & households",
    page: "Households",
    roles: ["admin", "secretary", "clerk", "unit_president"],
    steps: [
      { title: "Open Households", detail: "Choose Households in the menu (unit presidents use Unit home). Search first to make sure the family is not already recorded." },
      { title: "Add the family", detail: "Choose Add household (or Add a family on Unit home). Enter the household name, unit, address and contact." },
      { title: "Add each member", detail: "Add the head first, then each person with their relation to the head, gender and date of birth. Membership numbers are given automatically." },
      { title: "Send for review", detail: "Choose Save & send for review. The parish office checks and approves it; you are told if anything needs correcting." },
      { title: "Keep it current", detail: "Open a member to record moves, deaths or transfers. Each change is kept in the member's history." },
    ],
    tip: "Unit presidents see and edit only their own unit; sacraments are recorded by the parish office.",
  },
  {
    id: "record-sacrament",
    title: "Record a sacrament in the register",
    summary: "Enter a baptism, confirmation, First Holy Communion, marriage, death or burial exactly as in the book.",
    module: "Sacramental registers",
    page: "Registers",
    roles: ["admin", "priest", "secretary", "clerk"],
    steps: [
      { title: "Open Registers", detail: "Choose Registers in the menu and then New record." },
      { title: "Choose the register and person", detail: "Pick the register type and the member. If the person is not a member yet, add them from Members first." },
      { title: "Copy the entry from the book", detail: "Enter the entry number, date, place and the fields of the form exactly as written. Use date precision when only the year is known." },
      { title: "Name the officiant", detail: "Choose the priest from Parish clergy, or type the name as recorded for a visiting celebrant, and choose their role." },
      { title: "Link the book page", detail: "If the book has been preserved in the Digital archive, choose the original page so anyone can compare." },
      { title: "Submit for approval", detail: "Save as draft while working, then submit. The parish priest approves it before it becomes official." },
    ],
  },
  {
    id: "approve-entries",
    title: "Approve register entries",
    summary: "Check submitted entries against the book and make them official.",
    module: "Sacramental registers",
    page: "Approvals",
    roles: ["admin", "priest"],
    steps: [
      { title: "Open the approval queue", detail: "The Overview shows how many entries wait for approval. Open Registers and filter by Submitted, or choose Review submitted register entries." },
      { title: "Compare with the book", detail: "Open each entry. Where a scan is linked, compare it side by side with the original page." },
      { title: "Approve or return", detail: "Approve correct entries. Reject with a note to send an entry back for correction." },
      { title: "Correct an approved entry", detail: "Approved entries are locked. Propose a correction (amendment) with the reason; a second person approves it and the history keeps both versions." },
      { title: "Add notations", detail: "Use annotations to add margin notes, such as a later marriage on a baptism entry." },
    ],
    tip: "Independent approval can be required so the person who enters a record cannot approve it.",
  },
  {
    id: "issue-certificate",
    title: "Issue a certificate",
    summary: "Prepare a certificate from an approved entry using the archdiocese template and your letterhead.",
    module: "Certificates",
    page: "Certificates",
    roles: ["admin", "priest", "secretary"],
    steps: [
      { title: "Open Certificates", detail: "Choose Certificates. Pick the certificate type, then choose an approved register entry from the list." },
      { title: "Check the values", detail: "Values come from the register and are locked. Unlock a value only to correct it, and give the reason; the certificate is marked as corrected." },
      { title: "Choose purpose and signatory", detail: "Choose a purpose (for marriage, school admission, etc.) and the priest who will sign. Choose which optional fields to show." },
      { title: "Preview and issue", detail: "The preview shows the certificate exactly as it will print. Choose Issue certificate & open PDF." },
      { title: "Sign, seal and hand over", detail: "Print the PDF, sign it and apply the parish seal. Anyone can check it with the reference printed on it." },
      { title: "Revoke if needed", detail: "Under Issued certificates you can reprint or revoke a certificate; revoked certificates print with a REVOKED mark." },
    ],
    tip: "Marriage certificates carry a six-month validity line. Your header comes from Templates & letterhead.",
  },
  {
    id: "letterhead",
    title: "Set your parish letterhead",
    summary: "The church name, address, phone and email printed on every certificate and report.",
    module: "Certificates",
    page: "Certificates",
    roles: ["admin"],
    steps: [
      { title: "Open Templates & letterhead", detail: "Choose Certificates, then the Templates & letterhead tab." },
      { title: "Enter the details", detail: "Fill in the address, phone, email and website exactly as they should print." },
      { title: "Save and check", detail: "Choose Save letterhead. The template previews update immediately with your details." },
    ],
  },
  {
    id: "archive",
    title: "Preserve register books",
    summary: "Create a volume for each book and upload the scans as permanent originals.",
    module: "Digital archive",
    page: "Digital archive",
    roles: ["admin", "archivist"],
    steps: [
      { title: "Create a volume", detail: "Open Digital archive and add a volume for the book: title, register type, years covered, condition and custodian." },
      { title: "Upload originals", detail: "Choose Upload originals and add scans, photographs or PDFs. Files are checked, kept unchanged and cannot be overwritten." },
      { title: "Label pages", detail: "Give each page its page label so register entries can point to it." },
      { title: "Note the condition", detail: "Record damage or fragile pages; the Archive preservation report summarises every volume." },
    ],
  },
  {
    id: "ocr",
    title: "Digitise old registers",
    summary: "Turn preserved pages into register entries with a reviewed transcription.",
    module: "Digitisation (OCR)",
    page: "Digitisation",
    roles: ["admin", "archivist", "clerk"],
    steps: [
      { title: "Start a transcription", detail: "Open Digitisation, choose a preserved original and the register it belongs to, and choose Create transcription." },
      { title: "Review the text", detail: "Compare the recognised text with the page (zoom and rotate as needed) and correct every field." },
      { title: "Import as entries", detail: "Import the reviewed rows; they arrive in the register as drafts linked to the page, ready for approval." },
    ],
    tip: "Handwritten pages always need a careful human review.",
  },
  {
    id: "reports",
    title: "Run and download reports",
    summary: "Find a report, refine it and download it as Excel or PDF.",
    module: "Reports",
    page: "Reports",
    roles: ["platform_admin", "archdiocese_admin", "archdiocese_staff", "forane_admin", "admin", "priest", "secretary", "auditor", "unit_president", "catechism_head", "catechism_teacher"],
    steps: [
      { title: "Open Reports", detail: "Choose Reports in the menu. Reports are grouped: registers, members, certificates, archive, clergy and calendar, catechism and oversight." },
      { title: "Pick a report", detail: "Choose a report on the left (or from the list on a phone). It opens on the right with totals and a table." },
      { title: "Refine it", detail: "Choose a year, register or exam where offered. Personal-data reports ask why you need them; the reason is recorded." },
      { title: "Download", detail: "Choose Excel for a filterable workbook or PDF for a print-ready A4 report on your parish letterhead." },
    ],
    tip: "Unit presidents see their own unit's figures; catechism staff see catechism reports.",
  },
  {
    id: "calendar",
    title: "Keep the parish calendar",
    summary: "Mass timings, feasts, celebrations and meetings for everyone to see.",
    module: "Parish calendar",
    page: "Parish calendar",
    roles: ["admin", "priest", "secretary"],
    steps: [
      { title: "Open Parish calendar", detail: "Switch between Month, Agenda and Mass timings views." },
      { title: "Add Mass timings", detail: "Choose Add a Mass timing, pick the days, time, language or rite and celebrant. It repeats automatically." },
      { title: "Add feasts and events", detail: "Choose Add to calendar for feasts, celebrations, meetings and important days." },
      { title: "Use the Church calendar", detail: "General Roman Calendar feasts can be shown alongside parish events." },
    ],
  },
  {
    id: "clergy",
    title: "Keep the clergy directory",
    summary: "The parish priest, vicars and every priest who serves the parish.",
    module: "Parish clergy",
    page: "Parish clergy",
    roles: ["admin"],
    steps: [
      { title: "Add the parish priest", detail: "Open Parish clergy and choose Add the parish priest (or Add clergy)." },
      { title: "Fill in the details", detail: "Title, name, role, diocese or congregation, contact details, dates of service and a photo." },
      { title: "Keep history", detail: "When a priest leaves, set the end date instead of deleting him; the directory keeps past clergy." },
    ],
  },
  {
    id: "parish-team",
    title: "Keep the list of trustees and staff",
    summary: "Trustees, administrators, office staff, the parish council and committees.",
    module: "Trustees & staff",
    page: "Trustees & staff",
    roles: ["admin", "priest", "secretary"],
    steps: [
      { title: "Open Trustees & staff", detail: "The page groups everyone serving the parish: trustees, administrators, office staff, parish council and committees." },
      { title: "Add a person", detail: "Choose Add to the team, pick the group, then type the position (suggestions appear) and name. Link a parish member to fill the name and phone." },
      { title: "Record the term", detail: "Enter the term dates, contact details and a photo. Use the order number to decide who appears first." },
      { title: "End a term", detail: "When the term ends choose End term; the person moves to Former and the history stays." },
      { title: "Seen by the archdiocese", detail: "The archdiocese and forane offices see the current team in your church details, so keep it up to date." },
    ],
    tip: "Unit presidents and catechism staff do not see this list.",
  },
  {
    id: "bookings",
    title: "Book a Mass, Nercha, offering or ceremony and give a receipt",
    summary: "Record the booking in the detail entry form, mark the payment when it is received and print the receipt.",
    module: "Bookings & receipts",
    page: "Bookings & receipts",
    roles: ["admin", "priest", "secretary", "clerk"],
    steps: [
      { title: "Choose New booking", detail: "Open Bookings & receipts and choose New booking, then the type: Holy Mass intention, Nercha, offering, Oppees, baptism, marriage, funeral, blessing, novena, hall or another type of your parish." },
      { title: "Enter the details", detail: "Find the member (or type the devotee's name), choose the church or sub-parish, the date and time, and fill in what the type asks for, such as the intention or the name of the departed. Vestry tells you when other intentions are already booked for the same Mass." },
      { title: "Payment received now?", detail: "Tick Payment received now, choose cash, UPI, cheque, bank transfer or card and enter the reference. Otherwise save the booking: it is listed as Payment due and you can print a booking slip." },
      { title: "Mark the payment later", detail: "Open the booking and choose Mark payment received. Vestry gives the next receipt number of the financial year (RC/2026-27/00001…) and the receipt shows PAID with the mode and date." },
      { title: "Print the receipt", detail: "Choose Print receipt. The receipt is laid out for your parish's printer (thermal roll, A5, A4 or A4 with counterfoil). Reprints are marked DUPLICATE." },
      { title: "After the Mass", detail: "Use Mark as offered once the Mass or ceremony has taken place. Mistakes are never deleted: cancel the booking with a reason (parish priest, administrator or secretary)." },
    ],
    tip: "The dashboard shows today's, this month's and this year's collections for the whole parish or each sub-parish. A receipted amount can never be changed.",
  },
  {
    id: "booking-settings",
    title: "Set up booking types and sub-parishes",
    summary: "Decide what can be booked, the suggested amounts, the details asked and the chapels that take their own bookings.",
    module: "Bookings & receipts",
    page: "Bookings & receipts",
    roles: ["admin", "priest"],
    steps: [
      { title: "Open the settings", detail: "In Bookings & receipts choose Types, sub-parishes & printer." },
      { title: "Adjust booking types", detail: "Edit a type to change its name, the receipt title, the suggested amount and which details are asked (and which are required). Add types for local devotions such as feast Prasudhenthi." },
      { title: "Add sub-parishes", detail: "Add each sub-parish, chapel or mission station. Every booking can be recorded for one of them, and each gets its own dashboard and collections." },
      { title: "Check the printer", detail: "The receipt printer chosen by the super administrator is shown here, for the parish and each sub-parish." },
    ],
  },
  {
    id: "receipt-printers",
    title: "Choose receipt printers",
    summary: "Keep the printer profiles and choose the default printer of each archdiocese, forane, parish and sub-parish.",
    module: "Receipt printers",
    page: "Receipt printers",
    roles: ["platform_admin"],
    steps: [
      { title: "Add the printers in use", detail: "In Receipt printers choose Add printer: give it a name, the paper (80 mm or 58 mm thermal roll, A5, A4, or A4 with an office counterfoil), the number of copies and the footer message." },
      { title: "Check the layout", detail: "Open Sample receipt and Booking slip to see exactly what will be printed." },
      { title: "Choose defaults", detail: "Choose a printer for the archdiocese, for a forane, then for any parish or sub-parish that differs. The most specific choice applies: sub-parish, parish, forane, archdiocese, system default." },
      { title: "One-click printing", detail: "On each office computer set the counter printer as the default printer, so staff only press Print." },
    ],
  },
  {
    id: "central-bookings",
    title: "Follow bookings and collections across parishes",
    summary: "Collections, dues and recent bookings of every parish and sub-parish you oversee.",
    module: "Bookings & receipts",
    page: "Bookings & receipts",
    roles: central,
    steps: [
      { title: "Open Bookings & receipts", detail: "The page totals receipts, collections and dues for the financial year, by parish and by kind." },
      { title: "Filter", detail: "Choose a forane, parish, kind, status or dates. Select a parish row to see its church and each sub-parish." },
      { title: "Open a parish", detail: "Choose Open parish to see that parish's full booking register and dashboards." },
    ],
  },
  {
    id: "staff",
    title: "Manage staff accounts",
    summary: "Invite staff, give each the right role and keep access tidy.",
    module: "Administration",
    page: "Administration",
    roles: ["admin"],
    steps: [
      { title: "Open Staff & access", detail: "Choose Administration, then Staff & access." },
      { title: "Invite staff", detail: "Choose Invite staff, enter name and email and choose the role (priest, secretary, clerk, archivist, auditor, unit president, catechism head or teacher)." },
      { title: "Fine-tune permissions", detail: "Grant or remove individual permissions where a person needs more or less than their role." },
      { title: "Deactivate leavers", detail: "Deactivate accounts of people who leave; their history stays in the audit trail." },
    ],
  },
  {
    id: "unit-home",
    title: "Look after your unit",
    summary: "For unit presidents: families, members and your unit report.",
    module: "Unit home",
    page: "Unit home",
    roles: ["unit_president"],
    steps: [
      { title: "Open Unit home", detail: "You see the families and members of your unit only." },
      { title: "Add a family", detail: "Choose Add a family to enter a household and all its members in one step." },
      { title: "Send for review", detail: "New families and changes go to the parish office for approval." },
      { title: "Download your unit report", detail: "Reports → Households and members by unit gives your unit's figures in Excel or PDF." },
    ],
  },
  {
    id: "catechism-setup",
    title: "Set up the catechism year",
    summary: "Academic year, classes, teachers and students.",
    module: "Catechism",
    page: "Catechism",
    roles: ["admin", "catechism_head"],
    steps: [
      { title: "Create the academic year", detail: "Open Catechism and choose Create academic year." },
      { title: "Add classes", detail: "On Classes, choose Add class for each standard and division, with room and schedule." },
      { title: "Add teachers", detail: "On Teachers, choose Add teacher. Create a teacher login so they can take attendance, and assign a class teacher to each class." },
      { title: "Enrol students", detail: "On Students, choose Add student (link to the member register where possible) and Enrol student in a class." },
      { title: "Issue textbooks", detail: "Choose Mark textbook issued as books are handed out." },
      { title: "Promote at year end", detail: "Use Promote to next standard to move students into the new year." },
    ],
  },
  {
    id: "catechism-teach",
    title: "Teach your catechism class",
    summary: "For teachers: attendance, marks and your profile.",
    module: "Catechism",
    page: "Catechism",
    roles: ["catechism_teacher", "catechism_head"],
    steps: [
      { title: "Open your class", detail: "Catechism shows your own class first. Other classes open read-only." },
      { title: "Take attendance", detail: "Choose the date, mark each student present or absent and choose Save attendance." },
      { title: "Enter marks", detail: "On Exams & results choose the exam and your class, enter marks or mark absent, and choose Save marks." },
      { title: "Update your profile", detail: "On My profile, update your contact details and choose Save my details." },
    ],
  },
  {
    id: "oversight",
    title: "Oversee parishes",
    summary: "For archdiocese and forane offices: parishes, foranes, activities and alerts.",
    module: "Parish directory",
    page: "Platform",
    roles: central,
    steps: [
      { title: "Open the parish directory", detail: "See every parish in your jurisdiction with members, households, units and staff." },
      { title: "Open a parish", detail: "Open a parish to view its records. Changes made from the central office need a reason, which is recorded." },
      { title: "See each parish's team", detail: "Choose Team beside a parish, or open it in the Church directory, to see its trustees, office staff, council and committees." },
      { title: "Work with foranes", detail: "Every forane belongs to one archdiocese and groups its parishes. When adding a forane, choose its archdiocese; when adding a parish, choose the archdiocese and then the forane. Forane administrators see their own forane dashboard." },
      { title: "Coordinate activities", detail: "Forane activities sends a task to several parishes and tracks each parish's response." },
      { title: "Download statistics", detail: "Reports → Parish statistics and Catechism across parishes give the whole picture in Excel or PDF." },
    ],
  },
  {
    id: "clergy-register",
    title: "Keep the register of priests and religious",
    summary: "Record every priest, deacon and religious sister or brother of the archdiocese.",
    module: "Priests & religious",
    page: "Priests & religious",
    roles: ["platform_admin", "archdiocese_admin", "archdiocese_staff"],
    steps: [
      { title: "Open Priests & religious", detail: "The register lists everyone with their current posting. The cards at the top count priests, deacons, religious and parishes without a parish priest." },
      { title: "Add a person", detail: "Choose Add priest or religious. Pick the kind (priest, deacon, bishop, religious sister or brother); a register number such as PR-0006 or RS-0003 is given automatically." },
      { title: "Fill in the details", detail: "Ordination or profession dates, congregation or diocese, feast day, native parish, languages and contact details." },
      { title: "Keep the status current", detail: "Use the status for retirement, leave, studies, service abroad or death. People are never deleted once they have served; their history stays." },
    ],
  },
  {
    id: "clergy-transfers",
    title: "Appoint and transfer priests and religious",
    summary: "Assign people to parishes or other places, transfer them and fill vacancies.",
    module: "Priests & religious",
    page: "Priests & religious",
    roles: ["platform_admin", "archdiocese_admin", "archdiocese_staff"],
    steps: [
      { title: "Open a person", detail: "Choose someone in the register to see their current assignments and service history." },
      { title: "New appointment", detail: "Choose a parish (or another place such as a convent, seminary or office), the role, the date and the order number." },
      { title: "Transfer", detail: "On a current assignment choose Transfer, then the new posting. The old posting ends the day before and both parishes' clergy lists update at once." },
      { title: "Fill vacancies", detail: "Vacancies lists parishes without a parish priest; choose Appoint and pick a priest." },
      { title: "End an assignment", detail: "For retirement, studies, leave or death choose End, give the last day and update the person's status." },
    ],
    tip: "If a parish already has a parish priest, Vestry asks before replacing him.",
  },
  {
    id: "templates",
    title: "Choose certificate templates",
    summary: "Pick one of ten designs per certificate for every parish of the archdiocese.",
    module: "Certificate templates",
    page: "Certificate templates",
    roles: ["platform_admin", "archdiocese_admin"],
    steps: [
      { title: "Open Certificate templates", detail: "Choose a certificate tab: baptism, confirmation, First Holy Communion, marriage, death, burial or birth." },
      { title: "Compare the designs", detail: "Ten designs are shown with sample values. Open one to see it large." },
      { title: "Adjust wording", detail: "Optionally change the title, opening wording and signatory title, and hide optional fields." },
      { title: "Select it", detail: "Select the design. Every parish uses it immediately, with its own letterhead." },
    ],
  },
  {
    id: "access",
    title: "Control access",
    summary: "Modules, role permissions, register fields, value lists and accounts.",
    module: "Access control",
    page: "Access control",
    roles: ["platform_admin", "archdiocese_admin"],
    steps: [
      { title: "Switch modules", detail: "On Modules, turn a module on or off for every parish, then override it for single parishes." },
      { title: "Adjust roles", detail: "On Roles & permissions, grant extra permissions or remove default ones for each parish role." },
      { title: "Edit register fields", detail: "On Register fields, change a form's fields and Publish to all churches; old entries keep their version." },
      { title: "Edit value lists", detail: "On Value lists, change the choices offered in forms, such as clergy titles or certificate purposes." },
      { title: "Help people sign in", detail: "On Accounts & passwords, reset a password (a temporary password is shown once) or deactivate an account." },
      { title: "Office staff (super administrator)", detail: "In the Parish directory under Archdiocese access, add office staff and use Permissions to decide what each may do. Staff cannot delete or archive unless you allow it." },
    ],
  },
  {
    id: "data-reset",
    title: "Clear data safely",
    summary: "For the super administrator: remove church content or catechism content, independently.",
    module: "Data management",
    page: "Data management",
    roles: ["platform_admin"],
    steps: [
      { title: "Take a backup", detail: "Always back up the database first; clearing cannot be undone." },
      { title: "Choose what and where", detail: "Open Data management. Choose every parish or one parish, then Clear all church content or Clear catechism module." },
      { title: "Confirm three times", detail: "Review the counts and tick the acknowledgement, type the confirmation phrase, then enter your password. Or use the reset key set on the server." },
      { title: "Check the history", detail: "Each reset is recorded with who, when, why and how many rows were removed. Accounts and settings are untouched." },
    ],
  },
  {
    id: "audit",
    title: "Review history and alerts",
    summary: "See who changed what, and respond to alerts.",
    module: "Audit history",
    page: "Audit history",
    roles: ["admin", "auditor", "priest"],
    steps: [
      { title: "Open Audit history", detail: "Every view, change, export and certificate is recorded with person, time and reason." },
      { title: "Filter", detail: "Filter by action to find, for example, every certificate issued or every export." },
      { title: "Handle alerts", detail: "Alerts lists important changes such as household edits; open each and mark it read." },
      { title: "Download a summary", detail: "Reports → Activity and audit summary groups the last 90 days by person and action." },
    ],
  },
];

export const glossary: { module: string; what: string; who: string }[] = [
  { module: "Overview", what: "Your dashboard: today's figures, approvals waiting, calendar and quick links.", who: "Parish staff" },
  { module: "Members & households", what: "The parish family register: households, members, relationships, units and membership history.", who: "Parish office, unit presidents" },
  { module: "Sacramental registers", what: "Baptism, confirmation, First Holy Communion, marriage, death, burial and birth records, each with approvals and full version history.", who: "Parish office, priest" },
  { module: "Digital archive", what: "Register books preserved as unchangeable digital originals.", who: "Archivist, parish office" },
  { module: "Digitisation (OCR)", what: "Transcribing preserved pages into register entries with human review.", who: "Archivist, clerk" },
  { module: "Certificates", what: "Certificates prepared from approved entries in the archdiocese's chosen design with the parish letterhead.", who: "Priest, secretary" },
  { module: "Reports", what: "Every report on screen and as Excel or PDF downloads.", who: "Everyone, per role" },
  { module: "Parish calendar", what: "Mass timings, feasts, celebrations and events.", who: "Everyone" },
  { module: "Parish clergy", what: "The parish priest, vicars and every priest who has served.", who: "Everyone" },
  { module: "Trustees & staff", what: "Trustees, administrators, office staff, parish council and committees, with terms, contacts and photos; shown to the archdiocese and forane.", who: "Parish administrator, priest, secretary" },
  { module: "Bookings & receipts", what: "Holy Mass intentions, Nercha, offerings, Oppees, sacraments, ceremonies and functions with manual payment, numbered receipts and dashboards for the parish and each sub-parish.", who: "Parish office, priest; archdiocese and forane view" },
  { module: "Receipt printers", what: "Printer profiles (thermal roll, A5, A4, A4 with counterfoil) and the default printer of each archdiocese, forane, parish and sub-parish.", who: "Super administrator" },
  { module: "Catechism", what: "Academic years, classes, teachers, students, attendance, exams, marks and textbooks.", who: "Catechism head and teachers" },
  { module: "Unit home", what: "A unit president's view of their own families and members.", who: "Unit presidents" },
  { module: "Administration", what: "Church profile, staff accounts and roles, organisation and register forms.", who: "Parish administrator" },
  { module: "Audit history & alerts", what: "Who did what and when, and notices of important changes.", who: "Administrator, auditor" },
  { module: "Church directory", what: "A searchable directory of churches with public details.", who: "Everyone" },
  { module: "Parish directory & foranes", what: "The central view of every parish and forane in the jurisdiction.", who: "Central offices" },
  { module: "Forane activities", what: "Tasks sent to several parishes with each parish's progress.", who: "Central offices, parishes" },
  { module: "Priests & religious", what: "The archdiocese register of priests, deacons and religious, with appointments, transfers and vacancies.", who: "Archdiocese office" },
  { module: "Certificate templates", what: "Ten designs per certificate; the archdiocese selects one for all parishes.", who: "Archdiocese, super admin" },
  { module: "Access control", what: "Module switches, role permissions, register fields, value lists and account resets.", who: "Archdiocese, super admin" },
  { module: "Data management", what: "Independent clearing of church content or catechism content, with three-step confirmation.", who: "Super administrator" },
  { module: "My account", what: "Your password, authenticator, profile and signed-in devices.", who: "Everyone" },
];

export const faqs: { q: string; a: string }[] = [
  { q: "I can't see a module that a colleague can.", a: "The menu shows only what your role allows and what the archdiocese has switched on. Ask your parish administrator if you need more access." },
  { q: "Why can't I edit an approved register entry?", a: "Approved entries are official. Propose a correction (amendment) with a reason; it is approved by a second person and both versions are kept." },
  { q: "Why does a certificate say 'corrected'?", a: "A value on it was changed from what the register records. The reason is stored with the certificate." },
  { q: "Where do the church name and address on certificates come from?", a: "From Certificates → Templates & letterhead, kept by the parish administrator." },
  { q: "What happens to my data when an administrator resets my password?", a: "Nothing. Only the password changes; you are signed out and choose a new password at the next sign-in." },
  { q: "Can I use Vestry on my phone?", a: "Yes. Every screen works on phones and tablets; open the menu with the button at the top left." },
  { q: "A receipt has a wrong amount. Can I correct it?", a: "No. A receipted payment is final. Cancel the booking with the reason (the receipt is kept, marked CANCELLED) and book again with the right amount." },
  { q: "The receipt does not print on the counter printer.", a: "In the print window choose the counter printer, or make it the computer's default printer. The super administrator chooses the paper size for your parish in Receipt printers." },
  { q: "Why does a report ask for a purpose?", a: "Reports with personal details record why they were opened or downloaded, to protect members' privacy." },
];

export function guidesFor(role: string) {
  return guides.filter((g) => g.roles === "all" || (g.roles as string[]).includes(role));
}
export const guideRoleOf = (role: string): GuideRole => (role in roleGuideLabels ? (role as GuideRole) : "clerk");
export const staffRoles = parishStaff;
