# Real church directory – sources, coverage and dummy content

Vestry ships a real directory of three Syro-Malabar sees in Kerala. There is no demo archdiocese any more:
the first archdiocese of every database is the Archeparchy of Thrissur, and two real Thrissur parishes are
the **training parishes** (see below).

* `npm run db:seed` – loads the directory, the training parishes and every training login.
* `npm run db:seed:directory` – loads or refreshes only the directory (on production set `ALLOW_DIRECTORY_SEED=1`).
* `npm run db:fresh` – empties a **test** database (asks for `CONFIRM_FRESH=<database name>`), applies every
  migration and runs `db:seed`.

The loaders are idempotent and never overwrite what a parish has already edited (address, phone, e-mail,
website, clergy, calendar). The directory is sent in large batches, so a hosted database (Neon) loads in
seconds.

| File | Built from | Read on |
| --- | --- | --- |
| `data/directory/thrissur.json` | trichurarchdiocese.org – `/forane/{id}/parishes`, `/parish/{id}` | 8 December 2026 |
| `data/directory/irinjalakuda.json` | irinjalakudadiocese.com – `/parishes?page=1…14`, `/parishes/{parish}`, `/forane-vicars` | 8 December 2026 |
| `data/directory/ernakulam-angamaly.json` | ernakulamarchdiocese.org – `/parish`, `/foranes`, `/administration` | 8 December 2026 |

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
| Parishes | 221 ✓ | 161 (incl. 16 filial churches / stations) ✓ | 336 (incl. chapels, monasteries, shrines) ✓ |
| Parish → forane | ✓ all | forane churches only | forane churches only |
| Vicar (parish priest) | 218 ✓ | 155 ✓ | forane churches |
| Assistant vicars | ✓ | ✓ | – |
| Phone / e-mail / website / PIN | ✓ where published | ✓ where published | Angamaly |
| Year established, families | ✓ where published | ✓ where published | Angamaly |
| Family units | ✓ | – | – |
| Weekly Mass (Holy Qurbana) timings | 702 timings in 220 parishes ✓ | **dummy placeholder** | **dummy placeholder** |
| Titular feast | from the church's patron | same | forane churches |
| Documented parish festivals | Lourdes Cathedral, Dolours Basilica, Ollur | – | – |
| Syro-Malabar liturgical year 2026–27 | ✓ | ✓ | ✓ |
| Priests in the archdiocese register | 258 | 144 | 16 |

The Irinjalakuda and Ernakulam–Angamaly websites do not publish each parish's forane in a readable list, and
neither publishes Mass timings; Ernakulam–Angamaly loads its parish pages by script, so only names could be read.

## Calendar of every real parish

* **Weekly Holy Qurbana** timings (Thrissur, from each parish page).
* **Titular feast** on the liturgical day of the church's patron (St. Thomas → 3 July, St. Sebastian → 20 January,
  Nativity of Our Lady → 8 September…). The entry says the parish may keep it on a nearby Sunday.
* **Documented parish festivals**: Lourdes Cathedral – *Lourdes Palli Perunnal* (second Sunday of November,
  Thursday to Monday) and 11 February; Dolours Basilica – *Puthenpally Perunnal* (fourth Sunday of November,
  Friday to Monday) and Our Lady of Dolours (15 September); Ollur – Feast of St. Raphael (23–24 October).
* **Syro-Malabar liturgical year**: Denha (6 Jan), Great Lent / Ash Monday, Oshana, Pesaha Thursday, Good Friday,
  Easter (Uyirppu), Pentecost and the start of Subara for 2026 and 2027 (computed from the date of Easter),
  Assumption (15 Aug), Ettunombu (1–8 Sep), All Souls (2 Nov), the twenty-five-day Lent (1–24 Dec), Christmas.
* **Kerala saints and important days**: St. Chavara (3 Jan), St. Mariam Thresia (8 Jun), Dukhrana (3 Jul),
  St. Alphonsa (28 Jul), St. Euphrasia (29 Aug), Bl. Kunjachan (16 Oct).

## Training parishes (sample records)

| Parish | Forane | Logins |
| --- | --- | --- |
| Our Lady of Lourdes Metropolitan Cathedral, Thrissur (TCR-47) | Thrissur Cathedral | `…@lourdescathedral.example` |
| Basilica of Our Lady of Dolours (Puthenpally), Thrissur (TCR-73) | Thrissur Basilica | `…@doloursbasilica.example` |

Their profile, clergy and Mass timings are real. Their **members, families, family units, register entries,
archive volumes, bookings, trustees and catechism records are sample (dummy) data** with realistic Kerala names,
so every module can be tried; the parish dashboard says so. Chapels used for bookings are real (the cathedral's
Underground Shrine and Cemetery Chapel; the basilica's Perpetual Adoration Chapel); the basilica's mission station
is sample. Sample calendar entries (council meetings, carol round, First Holy Communion) start with **[Dummy]**.

All logins are listed in `DUMMY_LOGIN_CREDENTIALS.md` (private). They use the reserved `.example` domain, so no
e-mail can reach a real parish.

## Where dummy content is used

* **Mass timings not published** → one calendar entry *“[Dummy] Sunday Holy Qurbana – timing to be confirmed”*
  (07:00, weekly). Remove every placeholder after the parishes confirm their timings:
  `npm run db:seed:directory -- --remove-dummy` (or `-- --remove-dummy IJK` for one archdiocese).
* Each parish's dashboard shows **From the archdiocese directory** with its source link; a yellow note lists what the
  source did not publish (and, in the training parishes, that the records are sample data). The Parish directory
  shows the same as a *Source gap* chip.
* Clergy appointments recorded from a directory carry the date the directory was read; the real appointment date is
  not published.

Nothing else is invented: no priest names, phone numbers or dates were made up. Unknown values are simply empty.

## Privacy

Only what the archdioceses publish for the public on their own websites is used (church names, places, clergy names
and office contact details). No member, family or sacramental data comes from the internet.
