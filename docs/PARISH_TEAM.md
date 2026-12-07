# Trustees & staff (parish team)

Migration `021_parish_team.sql`. Code: `server/parish-team.ts`, `shared/parish-team.ts`, `src/parish-team.tsx`, plus the church details window in `src/directory.tsx`.

## What it records

The people who serve the parish alongside the parish priest, in six groups:

| Group | Typical positions |
|---|---|
| Trustees | Kaikkaran, senior trustee, trustee (accounts) |
| Administrators | Parish administrator, accountant, finance officer, school or cemetery manager |
| Parish office staff | Office secretary, office assistant, clerk, sacristan, caretaker |
| Parish council | Secretary, joint secretary, treasurer, members, unit representatives |
| Committees & associations | Finance or building committee, liturgy committee, youth and mothers' forum office bearers |
| Other responsibilities | Choir director, altar servers coordinator, volunteers |

For each person the parish records:

- position (suggested positions are offered, and any text is allowed);
- name, with an optional link to the member register (which fills in the name and phone);
- phone, email and address;
- term from and until;
- display order, notes and a photo.

When a term ends, choose **End term**. The person moves to **Former** and their history is kept.

## Who can do what

| | View | Add, edit, end term, remove |
|---|---|---|
| Parish administrator, parish priest, secretary | ✓ | ✓ (`team.manage`) |
| Record clerk, archivist, auditor | ✓ | – |
| Unit presidents, catechism head and teachers | – (no menu item, and refused by the database) | – |
| Archdiocese administrator and office staff, forane administrator, super administrator | ✓ read-only for parishes in their jurisdiction | When they open the parish, under the usual oversight rules (reason required, parish alerted; office staff cannot remove people unless allowed to delete) |

Archdiocese and forane offices see each parish's **current** team in three places:

- **Parish directory:** the **Team** button beside each parish.
- **Forane dashboard:** the **Team** button in *Parishes in this forane*.
- **Church directory:** *Church details & buildings* for a parish, in the **Trustees & staff** section.

Forane administrators see only their own forane's parishes, and archdiocese offices only their own archdiocese. Each central view is logged as a security event.

The archdiocese can switch the module off per parish (Access control → Modules → *Trustees & staff*).

## Reports

- **Trustees, council and office staff** (parish): people serving now, former members, or both.
- **Trustees and staff across parishes** (archdiocese and forane): filter by group. It also counts parishes that have not recorded their team.

Both download as Excel or PDF.

## Data reset

**Clear all church content** removes the parish team and its photos. The catechism reset leaves them untouched.
