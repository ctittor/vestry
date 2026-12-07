# Bookings & receipts

Migration 022. The parish office records bookings for Holy Mass intentions, Nercha (vows), offerings (Kazhcha), Oppees, requiem Masses, baptism, marriage, funerals, house and vehicle blessings, novenas, the parish hall and functions, and any other type the parish adds. Payment is received manually. Marking the payment issues a numbered receipt that shows PAID with the payment mode and date. The super administrator chooses the receipt printer for each archdiocese, forane, parish and sub-parish. Dashboards show the collections of each parish and sub-parish, and of every parish an archdiocese or forane office oversees.

## How existing systems handle this, and what Vestry adopted

| Practice found | Where | In Vestry |
|---|---|---|
| A receipt is generated as soon as an intention is saved, and double booking of a Mass is detected | myParish Mass Intentions (diocesan.com) | Booking number at once. When other intentions are already booked for the same Mass (date, time, church), Vestry warns but does not refuse, because several intentions per Mass are common in Kerala |
| Issue a receipt whenever cash is received; record every intention and stipend in the Mass Intention Book; offer intentions within a year | Diocese of Rockford Mass stipend guide | A receipt is issued only when payment is marked. Bookings are never deleted. *Mark as offered* records the fulfilment. The *Mass intentions and Oppees schedule* report is the intention book |
| Track whether the stipend has been received; show Upcoming / Fulfilled / Overdue | Mass intention apps (App Store) | Statuses *Payment due*, *Paid*, *Cancelled*, plus *Offered*; the Upcoming filter and the dashboard's "Coming up this week" |
| Counter receipts printed on 2- or 3-inch thermal printers; vazhipadu (offering) booking with receipt numbering and year closing | Kerala/Indian temple counter systems (TempleDiary TMS, temple POS) | 80 mm and 58 mm thermal roll layouts sized exactly to the content, a financial-year receipt series, and a day book report |
| Three-part receipt books (devotee, office, accounts) | Parish practice | A printer can print 1–3 copies (labelled *Devotee copy*, *Office copy*, *Accounts copy*), or A4 with an office counterfoil and a cut line |
| Mass bookings with receipts in parish software | Alive Parish; Parishinfo (Kerala / Syro-Malabar) | Booking types per parish with their own receipt titles, suggested amounts and detail fields |

## Using it (parish office)

1. **Bookings & receipts → New booking.** Choose the type, then fill in the detail entry form:
   - the devotee: optionally link a parish member, which fills in the name and phone;
   - the church or sub-parish;
   - the date and time of the service;
   - the details the type asks for (intention, name of the departed, child's name, couple, place, function…);
   - the amount.
2. **Payment received now:** choose cash, UPI, cheque/DD, bank transfer, card or other. Every mode except cash needs a reference. Save and issue the receipt. Otherwise save the booking: it shows as *Payment due*, and a **booking slip** marked PAYMENT DUE can be printed.
3. **Mark payment received** later from the booking. The amount and the date received can be adjusted at this point.
4. **Print receipt:** the PDF is laid out for the printer chosen for that parish or sub-parish, and the browser's print window opens. The first print is the original; later prints say **DUPLICATE**. Every print is logged.
5. **Mark as offered** after the Mass or ceremony. **Cancel booking** (parish priest, administrator or secretary) needs a reason. A cancelled receipt keeps its number, prints with a CANCELLED mark, and is left out of collections.

Rules enforced by the database: a receipted amount, mode, date, reference and type can never change; a paid booking cannot become unpaid; a cancellation cannot be undone; bookings cannot be deleted. The super administrator's data reset is the only exception.

**Numbering:** each parish has its own series per Indian financial year (April–March): `BK/2026-27/00001` for bookings and `RC/2026-27/00001` for receipts. A receipt number exists only for received money.

**Settings** (*Types, sub-parishes & printer*; parish administrator and parish priest):
- Rename booking types, or add new ones such as a feast Prasudhenthi.
- Set the receipt title and the suggested amount.
- Choose which details are asked and which are required, and whether a date is needed.
- Stop offering a type without losing its history.
- Add sub-parishes, chapels, mission stations, shrines and institutions.

The printer that applies to the parish and to each sub-parish is shown here.

## Dashboards

- **Parish Overview:** an *Offerings at the parish office* panel with today, this month, payment due and the services coming up.
- **Bookings & receipts → Dashboard:** received today, this month and this financial year, payment due, the coming week's services, the last six months, collections by booking type, and the parish church and each sub-parish. The pills at the top switch the dashboard to the **parish church or any single sub-parish**.
- **Archdiocese and forane offices** (*Bookings & receipts* in the menu, plus a summary panel on the Parish directory and each Forane dashboard):
  - collections, dues and bookings by parish, expandable to the church and each sub-parish;
  - totals by kind and every recent booking, with filters;
  - *Open parish* shows that parish's own booking register and dashboards.

  A forane office sees only its forane, enforced by row-level security.

## Receipt printers (super administrator)

*Receipt printers* in the menu:
- **Printer profiles:** name and model/location, paper and number of copies, whether to open the print window directly, whether to print the parish emblem, a line under the parish name, and a footer message. Paper options are 80 mm or 58 mm thermal roll, A5, A4, or A4 with an office counterfoil. *Sample receipt* and *Booking slip* show the exact output.
- **Defaults:** choose a printer for an archdiocese, a forane, a parish or a sub-parish. The most specific applies: **sub-parish → parish → forane → archdiocese → system default.** One profile is always the system default.

Web browsers decide which physical printer to use. Vestry lays the receipt out for the chosen paper and names the printer. To print with one click, set the counter printer as the **default printer on that office computer**. For fully silent printing at a dedicated counter PC, Chrome or Edge can be started with `--kiosk-printing`.

Receipts are printed with Latin (English) letters. Names typed in Malayalam script appear as `?` on the PDF, so the form asks for English letters.

## Reports (Excel and PDF)

Parish reports:
- **Collections day book:** receipts in a month, by payment mode, for the accounts.
- **Booking register:** all bookings in a month.
- **Mass intentions and Oppees schedule:** services from today, for the celebrant and the sacristy.
- **Collections by booking type:** for a financial year.

Each parish report can be filtered by church or sub-parish.

Central report: **Bookings and collections across parishes**, by parish and sub-parish, for a financial year.

## Access

| Role | Can do |
|---|---|
| Parish administrator, parish priest | Everything, including types, sub-parishes and cancelling |
| Secretary | Book, mark payments, print, cancel |
| Record clerk | Book, mark payments, print (no cancelling) |
| Auditor | View and reports only; can preview a receipt, and the preview is never counted as a print |
| Archivist, unit president, catechism head and teachers | No access. Community roles cannot be granted it |
| Archdiocese and forane offices | Cross-parish dashboards; open a parish to work in it (with the oversight reason) |
| Super administrator | Additionally, receipt printers |

The archdiocese can switch the module off per parish (Access control → *Bookings & receipts*). Booking permissions appear in the role permission editor.

## Technical notes

- Tables: `parish_stations`, `booking_types`, `booking_counters`, `bookings`, `printer_profiles`, `printer_assignments`. All are under forced RLS:
  - tenant isolation, plus a restrictive unit-scope policy;
  - archdiocese and forane offices read through `office_sees_parish()`;
  - printers are readable by everyone and writable only by `app.office_role = platform_admin`.
- The `bookings_guard` trigger enforces the financial rules; the data reset bypass applies only to the schema owner.
- The data reset ("church content") clears bookings and numbering. Sub-parishes, booking types and printers are configuration and are kept.
- API: `/bookings/setup`, `/bookings`, `/bookings/summary`, `/bookings/check`, `/bookings/:id`, `/bookings/:id/pay|cancel|complete|pdf`, `/bookings/types`, `/stations`, `/central/bookings`, `/printers`, `/printers/parishes`, `/printers/assignments`, `/printers/:id/sample`.
- Tests: `tests/bookings.test.ts` (numbering, payments, receipts, guards, isolation, central scope, printer resolution, reports) and `tests/e2e/bookings.spec.ts` (booking, payment, printing, settings, central view, printers, accessibility, phone widths).

**Deploying:** run migration 022 (`npm run db:migrate` against Neon) before pushing the new version.
