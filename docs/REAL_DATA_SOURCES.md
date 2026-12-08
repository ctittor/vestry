# Real church directory – sources, coverage and dummy content

Vestry ships a real directory of three Syro-Malabar sees in Kerala. It replaces the dummy parishes as the main
content; the two demo parishes remain for training and are labelled **Demo – dummy data**.

Load or refresh it with `npm run db:seed:directory` (also run by `npm run db:seed`, skip with `SEED_SKIP_DIRECTORY=1`).
On a production database set `ALLOW_DIRECTORY_SEED=1`. The loader is idempotent and never overwrites what a parish has
already edited (address, phone, e-mail, website, clergy, calendar).

| File | Built from | Read on |
| --- | --- | --- |
| `data/directory/thrissur.json` | trichurarchdiocese.org – `/forane/{id}/parishes` and `/parish/{id}` | 8 December 2026 |
| `data/directory/irinjalakuda.json` | irinjalakudadiocese.com – `/parishes?page=1…14`, `/forane-vicars`, parish pages | 8 December 2026 |
| `data/directory/ernakulam-angamaly.json` | ernakulamarchdiocese.org – `/parish`, `/administration` | 8 December 2026 |

The raw notes are in `data/directory/sources/`; `python3 tools/build-directory.py` rebuilds the JSON from them.

## "Ernakulam archdiocese" and "Angamaly archdiocese"

They are one see: the **Syro-Malabar Major Archeparchy of Ernakulam–Angamaly**, the see of the Major Archbishop.
(The Latin **Archdiocese of Verapoly** is also in Ernakulam; it is not included.) **Irinjalakuda** is an eparchy
(diocese), suffragan of Thrissur.

## Coverage

| | Thrissur | Irinjalakuda | Ernakulam–Angamaly |
| --- | --- | --- | --- |
| Archdiocese profile (head, cathedral, address, phone, website, established) | ✓ | ✓ | ✓ |
| Foranes with forane vicar | 16 ✓ | 10 ✓ | 16 ✓ |
| Parishes | 221 ✓ | 161 (incl. 16 filial churches / mission stations) ✓ | 336 (incl. chapels, monasteries, shrines) ✓ |
| Parish → forane | ✓ all | forane churches only | forane churches only |
| Vicar (parish priest) | 218 ✓ | forane churches + 1 | forane churches |
| Assistant vicars | ✓ | Chalakudy | – |
| Phone / e-mail / website / PIN | ✓ where published | a few | Angamaly |
| Established, families, family units | ✓ where published | a few | Angamaly |
| Weekly Mass (Holy Qurbana) timings | 220 ✓ | **dummy placeholder** | **dummy placeholder** |
| Titular feast | from the church's patron (see below) | same | forane churches |
| Syro-Malabar important days | ✓ | ✓ | ✓ |
| Priests in the archdiocese register | 258 | 13 | 16 |

The Irinjalakuda and Ernakulam–Angamaly websites load each parish's details by script, so the forane of each parish,
its vicar and its Mass timings could not be read. They are left for the parishes (or archdiocese office) to complete.

## Where dummy content is used

* **Mass timings not published** → one calendar entry *“[Dummy] Sunday Holy Qurbana – timing to be confirmed”*
  (07:00, weekly). Remove every placeholder after the parishes confirm their timings:
  `npm run db:seed:directory -- --remove-dummy` (or `-- --remove-dummy IJK` for one archdiocese).
* Each parish's dashboard shows **From the archdiocese directory** with its source link; a yellow note lists what the
  source did not publish. The Parish directory shows the same as a *Source gap* chip.
* **Demo Archdiocese (dummy data)**, its two foranes and *St. Mary’s / St. Joseph’s Parish (Demo – dummy data)* hold the
  synthetic members, families, registers, bookings and catechism used for training. Delete them before going live.

Nothing else is invented: no priest names, phone numbers or dates were made up. Unknown values are simply empty.

## Titular feasts

The feast date is the liturgical day of the church's patron (e.g. St. Thomas → 3 July (Dukhrana), St. Sebastian →
20 January, Nativity of Our Lady → 8 September, St. Antony → 13 June). Many Kerala parishes keep the festival on a
nearby Sunday; the entry says so, and the parish can change it in the Parish calendar. Dedications with a movable
feast (Sacred Heart, Holy Family, Christ the King, Holy Trinity) get no fixed date.

## Important days added to every real parish (yearly)

St. Kuriakose Elias Chavara (3 Jan) · St. Mariam Thresia (8 Jun) · Dukhrana – St. Thomas Day (3 Jul) ·
St. Alphonsa (28 Jul) · St. Euphrasia (29 Aug) · Bl. Kunjachan (16 Oct).

## Privacy

Only what the archdioceses publish for the public on their own websites is used (church names, places, clergy names
and office contact details). No member, family or sacramental data comes from the internet.
