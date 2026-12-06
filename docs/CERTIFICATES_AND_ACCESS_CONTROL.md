# Certificates, access control and passwords

This guide covers the certificate studio, the archdiocese access control centre and password management (migration `018_certificates_access.sql`).

## How certificates work

Vestry follows the common practice of diocesan chanceries and parish-records systems: a certificate is an **extract of the register**, not a free-form document.

1. **The archdiocese chooses one design per certificate.** Seven certificates each have ten designs (70 templates). An archdiocese or super administrator picks one template per certificate in *Certificate templates*. They can also adjust the title, the opening wording and the signatory title, and hide optional fields. Every parish in the archdiocese then uses that template.
2. **Each parish supplies its own letterhead.** The header comes from the parish profile: church name, archdiocese and forane, address, phone, email and website. Parish administrators edit these under *Certificates → Templates & letterhead*.
3. **Only approved register entries can be certified.** The priest or office chooses an entry and Vestry fills in the values from the register, the person record, the baptism record and later sacraments (notations). A live preview shows the certificate in the archdiocese design as values are filled in.
4. **Register values are locked by default.** Values that come from the register can't be changed unless the issuer unlocks them. Any value that differs from the register needs a correction reason of at least 10 characters. The certificate is then flagged as corrected, and the original and printed values are kept in the issue record.
5. **What the parish completes:** the purpose (marriage, school admission, emigration and so on, from the archdiocese's value list), who signs and their title, optional remarks, and the optional fields it wants to show.
6. **Issuing** stores an immutable snapshot and gives a unique reference such as `VR-…` that anyone can verify online. It then opens the PDF to sign and stamp with the parish seal. Certificates issued for marriage carry the customary "valid for six months" line. Revocation is kept on record and prints a REVOKED watermark.

Values the register does not record print as "—", as chancery practice expects. Baptism certificates always carry a notations line: either the notations themselves or "No notations". PDF output uses standard Latin fonts, so names written in non-Latin scripts are refused with a clear message (use the transliterated name).

## Fields on each certificate

Generated from `shared/certificates.ts`.

### Certificate of Baptism (`baptism`)

| Field | Comes from | On the certificate |
|---|---|---|
| Name of the baptised | register | Always (required) |
| Baptismal (Christian) name | register, else entered at issue | Optional — parish chooses |
| Date of birth | register | Always (required) |
| Place of birth | entered at issue | Optional — parish chooses |
| Date of baptism | register | Always (required) |
| Church of baptism | register, else parish profile | Always (required) |
| Father | register | Always (— if not given) |
| Mother (maiden name) | register | Always (— if not given) |
| Godparents / sponsors | register | Always (— if not given) |
| Minister of baptism | register | Always (— if not given) |
| Church sui iuris / rite | parish profile | Optional — parish chooses |
| Register entry (book · page · no.) | register book/page/entry | Always (required) |
| Notations (confirmation, marriage, orders, profession) | later sacraments & annotations | Always (— if not given) |

### Certificate of Confirmation (`confirmation`)

| Field | Comes from | On the certificate |
|---|---|---|
| Name of the confirmed | register | Always (required) |
| Confirmation name | entered at issue | Optional — parish chooses |
| Date of confirmation | register | Always (required) |
| Church of confirmation | register, else parish profile | Always (required) |
| Minister (bishop / delegated priest) | register | Always (— if not given) |
| Sponsor | register | Always (— if not given) |
| Date of birth | register, else baptism record | Optional — parish chooses |
| Father | baptism record, else entered at issue | Optional — parish chooses |
| Mother | baptism record, else entered at issue | Optional — parish chooses |
| Baptism (date and church) | baptism record, else register | Always (— if not given) |
| Register entry (book · page · no.) | register book/page/entry | Always (required) |

### Certificate of First Holy Communion (`holy_communion`)

| Field | Comes from | On the certificate |
|---|---|---|
| Name of the communicant | register | Always (required) |
| Date of First Holy Communion | register | Always (required) |
| Church | register, else parish profile | Always (required) |
| Celebrant | register | Always (— if not given) |
| Parents / guardians | register, else baptism record | Always (— if not given) |
| Date of birth | register, else baptism record | Optional — parish chooses |
| Baptism (date and church) | baptism record, else register | Always (— if not given) |
| Parish of baptism | register, else baptism record | Optional — parish chooses |
| Catechism / preparation reference | register | Optional — parish chooses |
| Register entry (book · page · no.) | register book/page/entry | Always (required) |

### Certificate of Marriage (`marriage`)

| Field | Comes from | On the certificate |
|---|---|---|
| Bridegroom | register | Always (required) |
| Parents of the bridegroom | baptism record, else entered at issue | Optional — parish chooses |
| Bride | register | Always (required) |
| Parents of the bride | entered at issue | Optional — parish chooses |
| Date of marriage | register | Always (required) |
| Church of marriage | register, else parish profile | Always (required) |
| Officiating priest (assisting witness) | register | Always (— if not given) |
| Witnesses | register | Always (— if not given) |
| Dispensation / permission (if any) | entered at issue | Optional — parish chooses |
| Civil registration no. (if supplied) | entered at issue | Optional — parish chooses |
| Register entry (book · page · no.) | register book/page/entry | Always (required) |

### Certificate of Death and Burial (`death`)

| Field | Comes from | On the certificate |
|---|---|---|
| Name of the deceased | register | Always (required) |
| Age / date of birth | register | Always (— if not given) |
| Date of death | register | Always (required) |
| Place of death | register | Always (— if not given) |
| Spouse / next of kin | register | Always (— if not given) |
| Last sacraments received | entered at issue | Optional — parish chooses |
| Date of burial | register | Always (— if not given) |
| Place of burial / cemetery | register | Always (— if not given) |
| Officiant of the funeral rites | register | Always (— if not given) |
| Register entry (book · page · no.) | register book/page/entry | Always (required) |

### Certificate of Burial (`burial`)

| Field | Comes from | On the certificate |
|---|---|---|
| Name of the deceased | register | Always (required) |
| Age / date of birth | register | Optional — parish chooses |
| Date of death | register | Always (— if not given) |
| Date of burial | register | Always (required) |
| Cemetery / place of burial | register | Always (required) |
| Grave / vault reference | register | Optional — parish chooses |
| Next of kin | register | Always (— if not given) |
| Officiant | register | Always (— if not given) |
| Register entry (book · page · no.) | register book/page/entry | Always (required) |

### Parish Record of Birth (`birth`)

| Field | Comes from | On the certificate |
|---|---|---|
| Name of the child | register | Always (required) |
| Date of birth | register | Always (required) |
| Place of birth | register | Always (— if not given) |
| Parents / guardians | register | Always (— if not given) |
| Civil birth registration no. (if supplied) | entered at issue | Optional — parish chooses |

## The ten designs

| Design | Character |
|---|---|
| Classic Parchment | Warm parchment, double gold rule and a centred Latin cross — the timeless parish certificate. |
| Cathedral Arch | Gothic arch frame in deep burgundy, inspired by cathedral windows. |
| Modern Minimal | Clean white page, one green accent rule and a left-aligned parish heading. |
| Marian Blue | Soft Marian blue with a border of stars, suited to sacraments of childhood. |
| Byzantine Gold | Rich gold frame with a patterned inner band and an icon-style cross. |
| Kerala Heritage | Maroon and gold ornamental band with the Mar Thoma cross for Syro-Malabar parishes. |
| Celtic Knot | Evergreen interlace corners framing a calm, readable page. |
| Archival Register Extract | Formal register-extract layout: every field in a ruled table, like the page of the book. |
| Stained Glass | Jewel-toned geometric border recalling a stained-glass rose window. |
| Royal Seal | Navy frame with a gold seal medallion — formal and authoritative. |

The same design renders in the browser preview (`src/certificates.tsx`) and the PDF (`server/certificate-pdf.ts`).

## Access control centre (archdiocese and super administrators)

Open *Access control* from the central navigation. All changes are audited and need a reason for the change.

| Tab | What it controls |
|---|---|
| Modules | Turn whole modules on or off for every parish (members, registers, archive, OCR, certificates, calendar, clergy, catechism, reports), then override them for individual parishes. A module that is off is hidden from the navigation, and the API refuses it with 403. |
| Roles & permissions | For each parish role, grant extra permissions or deny default ones. Denials win. Community roles (unit president, catechism head and teacher) can never gain register, archive, OCR, user, audit or report rights, whatever is granted. |
| Register fields | Edit the field list of each register form (label, type, required) and publish it to every parish as a new schema version. Entries already recorded keep the version they were made with. |
| Value lists | Edit the drop-down lists used across the system: relation to head, officiant roles, clergy titles, guardian relations, Mass languages and certificate purposes. Defaults apply until a list is customised. |
| Accounts & passwords | Search every account in scope, reset a password, and activate or deactivate an account. Archdiocese administrators see their own parishes, foranes and office. The super administrator sees everyone. |

## Passwords

- **Every member** can change their password under *My account → Change your password*. The new password needs at least 14 characters mixing letters with numbers or symbols, and a strength meter guides them. Other devices are signed out.
- **Administrator reset** creates a readable temporary password (for example `Word-Word-Word-1234!`), signs the person out everywhere and marks the account *must change password*. Until they choose a new one, every page except *My account* is blocked. Share temporary passwords privately; they are shown once.

## Upgrading an existing installation

Run the migration against the database the app uses, then restart:

```powershell
npm run db:migrate
npm run db:seed   # optional: demo letterheads and default template choices
```

If your `MIGRATION_DATABASE_URL` points somewhere other than your local database, override it for this run as described in `LOCAL_DEVELOPMENT.md`.
