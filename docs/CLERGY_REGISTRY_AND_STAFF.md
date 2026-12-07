# Archdiocese office staff and the register of priests and religious

Migration `020_archdiocese_staff_clergy_registry.sql`. Code: `server/clergy-registry.ts`, `shared/clergy-registry.ts`, `src/clergy-registry.tsx`, and the staff role in `server/security.ts`.

## Archdiocese office staff (`archdiocese_staff`)

Office staff enter details on behalf of the archdiocese: churches (parish profiles and new parishes), foranes, the register of priests and religious, and parish content when they open a parish from the Parish directory. They share the archdiocese administrator's data scope (their own archdiocese only), but have a narrower set of permissions.

| By default staff **can** | By default staff **cannot** |
|---|---|
| Add and edit parishes, foranes, members, households, register drafts, calendar, clergy and catechism records | Delete anything, or archive or suspend parishes and foranes (`content.delete`) |
| Keep the register of priests and religious; appoint, transfer and end assignments | Approve or correct official register entries, or approve OCR imports |
| View reports, the audit trail and certificates | Merge or export members, or manage logins (parish, forane or archdiocese accounts) |
| | Use Access control, Certificate templates or Data management |

**Super administrator control.** Under *Parish directory → Archdiocese access*, the super administrator:

- adds an account and chooses **Office staff** or **Administrator**;
- uses **Permissions** to grant or remove individual permissions for each staff member (for example, allowing *Content · delete & archive*);
- enables or disables accounts.

Changes apply on the staff member's next action. New staff choose their own password at first sign-in. In full production they also enrol the authenticator, like other privileged roles.

The server enforces these rules: every `DELETE` request from staff needs `content.delete`, archiving or suspending parishes and foranes needs `content.delete`, and forane and parish login management needs `users.manage`. Every change by staff is audited, and parishes are alerted under the label "Archdiocese office staff".

## Register of priests and religious

Open **Priests & religious** in the central menu (super administrator, archdiocese administrator and staff; forane administrators can view it).

- **People:** priests, deacons, bishops, and religious sisters (nuns) and brothers. Each gets a register number automatically: `PR-0001` for priests and bishops, `DN-` for deacons, `RS-` for sisters, `RB-` for brothers.
- **What is recorded:** ordination or profession dates, congregation or diocese, feast day, native parish, languages, qualifications, contact details, status (in ministry, retired, on leave, studies, abroad, deceased, left) and notes.
- **Appointments:** to a parish or another place (convent, seminary, school, hospital, office), in a role suited to the person, with the date and the order number and date.
- **Transfers:** one action ends the current posting the day before and starts the new one. It is recorded as a transfer, with the order, the reason and who recorded it.
- **End an assignment:** for retirement, term completed, studies, leave or death. You can update the person's status at the same time.
- **Vacancies:** parishes without a current parish priest or priest in charge in their own clergy directory, with an **Appoint** button.
- **History is kept:** a person with assignment history cannot be deleted. Use the status instead. Deleting someone without history needs `content.delete`.

**Link with parishes.** Appointing someone to a parish adds them to that parish's clergy directory in the same transaction, shown as "Appointed by the archdiocese", and alerts the parish. Ending or transferring the assignment moves the parish row to *former clergy*. If a parish already has a parish priest (including one the parish recorded itself), Vestry refuses until you choose **Replace the current parish priest**. Name and contact changes in the register update the parish directories too.

**Reports.** *Reports → Archdiocese* has **Priests and religious register** and **Transfers and appointments**, both downloadable as Excel or PDF.

**Data reset.** The register belongs to the archdiocese and is kept by both data-reset options. Parish clergy rows are cleared with parish content.

## Sidebar effect

Selecting a menu item now moves a single gold highlight to it, with a short icon "pop". It follows scrolling and resizing, and moves instantly for people who prefer reduced motion. The old click ripple on menu items has been removed. Ripples on buttons now draw inside their own clipping layer, so they can no longer spill across the sidebar when the page re-renders.
