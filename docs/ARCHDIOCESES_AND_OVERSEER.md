# Archdioceses and the Overseer

Vestry can run any number of archdioceses (archeparchies, dioceses, eparchies, vicariates) of any rite in one system.
Everything inside an archdiocese – foranes, parishes, sub-parishes, units, households, members, registers, bookings,
catechism, clergy – works exactly as before. What changed is the level above it.

```
Super administrator  ── adds and controls archdioceses, every account, data management, receipt printers
   │
Overseer (view only) ── sees every archdiocese and everything entered inside them; cannot add, edit or delete
   │
Archdiocese administrator / archdiocese office staff ── one archdiocese
   │
Forane administrator ── one forane
   │
Parish roles (administrator, priest, secretary, clerk, archivist, auditor, unit president, catechism staff)
```

## Super administrator

* **Archdioceses** page (menu, when no parish is open): one card per archdiocese with kind, rite, code, head,
  cathedral, province, contact details, source and live counts (foranes, parishes, users, administrators, clergy,
  households, members).
* **Add archdiocese**: name, short name, code (`A–Z 0–9 -`, generated when left empty), kind, rite, province, see city,
  cathedral, head title and name, auxiliaries, established, address, phone, e-mail, website, notes, source. Optionally
  creates the first archdiocese administrator in the same step (they must choose a new password at first sign-in).
* **Edit**, **Suspend / Reactivate**, **Archive** (only when no live parish remains) and **Delete** (only an empty
  archdiocese, and never the last one). Every change needs a reason and is written to the security history.
* **Archdiocese switch** in the top bar: *All archdioceses* or one archdiocese. When one is chosen the browser sends
  `X-Archdiocese-Id`; the server places the super administrator inside that archdiocese for the request, so every
  existing archdiocese-scoped list, dashboard, report, register and directory shows only that archdiocese. An unknown
  id is ignored.
* A **suspended** archdiocese keeps its records readable, but every change by its offices and parishes is refused.

## Overseer (view only)

* Role `overseer`, created by the super administrator (Parish directory → Archdiocese access → Add archdiocese user →
  *Overseer (view only)*). Not tied to an archdiocese.
* Has every `*.view` and `*.download_original` permission of the super administrator and nothing else
  (`roles.overseer` in `server/security.ts`).
* Enforced three times:
  1. the API refuses every non-GET request except sign-out, password change and MFA (`403 Overseer accounts are view-only…`);
  2. the permission set contains no create/edit/delete permission;
  3. the user interface hides add/edit/delete actions, disables selectors and shows a **View only** banner.
* In the database the Overseer reads with the platform office scope (`dbOfficeRole`), so forced RLS lets it see every
  archdiocese, forane and parish, and nothing more than the super administrator.

## API

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/v1/archdioceses` | super administrator, Overseer |
| GET | `/api/v1/archdioceses/:id` | super roles, or that archdiocese's own offices |
| POST | `/api/v1/archdioceses` | super administrator |
| PATCH | `/api/v1/archdioceses/:id` | super administrator |
| DELETE | `/api/v1/archdioceses/:id` | super administrator (empty archdiocese only) |

`GET /api/v1/auth/me` returns `archdiocese` (the one in scope), `archdioceses` (list for super roles) and `read_only`.

## Database

* Migration **023** – archdiocese profile columns, code rules and generator, unique names, status, `overseer` role and
  scope rule, `archdiocese_member_counts()`.
* Migration **024** – `parish_statistics(aid, fid)`: one scoped query for the counts of every parish an office may
  see (used by the *Parish statistics* report; with 700+ parishes the old per-parish transactions were too slow on a
  hosted database).

## Tests

`tests/archdioceses.test.ts`, `tests/real-directory.test.ts`, `tests/e2e/archdioceses.spec.ts`.
