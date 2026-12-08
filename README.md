# Vestry

For one-command local startup and recovery, see [local development](docs/LOCAL_DEVELOPMENT.md). Login and dashboard requests now use destination-based origin checks without an APP_ORIGIN setting.

**Testing without AWS:** follow the [Vercel + Neon test setup](docs/VERCEL_TESTING.md). It supports core records and role testing; uploads, OCR and outgoing email are unavailable.

For Vercel, follow the [step-by-step deployment and database migration guide](docs/VERCEL_DEPLOYMENT.md). The private verified PostgreSQL dump stays under `data/migration/` and is excluded from Git.

A Roman Catholic archdiocese and parish records workspace. Hierarchy: archdiocese → forane → parish → unit → household → member. React/TypeScript, Express, PostgreSQL with forced row-level security, Redis/BullMQ, local or S3-compatible original storage, and an optional local OCR worker.

See the [archdiocese and parish onboarding guide](docs/ARCHDIOCESE_GUIDE.md) for central roles, adding churches, parish logins, contact alerts and deployment.

**Many archdioceses.** The super administrator adds and controls any number of archdioceses (any rite), switches between them from the top bar, and can create a view-only **Overseer** who sees everything and changes nothing. See [archdioceses and the Overseer](docs/ARCHDIOCESES_AND_OVERSEER.md). Local Overseer account: `overseer@vestry.example`.

**Real church directory.** The Archeparchy of Thrissur, the Eparchy of Irinjalakuda and the Major Archeparchy of Ernakulam–Angamaly (foranes, 718 parishes, clergy, Mass timings, feasts) load with `npm run db:seed:directory` (also part of `npm run db:seed`). Placeholders for details the sources do not publish are marked **[Dummy]**. The old demo archdiocese and parishes are gone: the Lourdes Metropolitan Cathedral and the Dolours Basilica in Thrissur are the training parishes, holding sample (dummy) members and records. See [real data sources](docs/REAL_DATA_SOURCES.md). Apply migrations through 024.

The [forane guide and research](docs/FORANE_GUIDE.md) covers Syro-Malabar responsibilities, forane logins, parish assignments, visitations, meetings, catechesis, private office records and report review. Apply migrations through 015. Local forane accounts: `forane@thrissur-cathedral-forane.example` and `forane@thrissur-basilica-forane.example`, using the same private `SEED_PASSWORD`.

## Local development

1. Install Node 24 and start Docker Desktop.
2. Run `node tools/setup-env.mjs` to create a private `.env` with random local credentials (never overwrites an existing file). Alternatively copy `.env.example` and replace every placeholder. Passwords in database URLs must be URL safe; `MFA_ENCRYPTION_KEY` is 32 random bytes as 64 hex characters. Never commit `.env`.
3. `npm ci`
4. `docker compose up -d db redis`
5. `npm run db:migrate`
6. Set a private `SEED_PASSWORD` in `.env`, then `npm run db:seed`: it loads the real church directory and two training parishes with sample (dummy) records. `npm run db:fresh` empties a test database and does steps 5–6 again.
7. `npm run dev`
8. Open **http://localhost:4000** (redirects to the development website on port 5173). Use `operator@vestry.example` for super administration, `admin@thrissur-archdiocese.example` for archdiocese administration, or `admin@lourdescathedral.example`, `priest@lourdescathedral.example`, `clerk@lourdescathedral.example`, `auditor@lourdescathedral.example` for parish access, with the local `SEED_PASSWORD`. The second isolated parish uses `@doloursbasilica.example`. Central users select a parish from the directory before accessing its records.

The development UI uses port 5173 and exits if it is already occupied, instead of switching to an address rejected by the API's origin protection. If Vestry is already running, reuse **http://localhost:5173**.

For local OCR: enable local OCR in Administration and run `npm run worker`. PDF processing needs Poppler and fonts, included in the Docker image; use the worker service for PDF workloads. The manual route does not require Redis or an OCR provider. First use of Tesseract downloads its English language model; no church image is uploaded. Pre-provision trained data for offline environments.

When the API runs on Windows through `npm run dev`, share its data directory with the Docker PDF worker (PowerShell, from the repository): `docker compose run --rm --no-deps --volume "${PWD}/data:/app/data" worker`. Build the image with `docker compose build app` first. In the production Compose stack, app and worker already share the named data volume.

## Verify

`npm run build`, `npm test`, `npm run test:e2e` (starts/reuses a compiled preview on port 4173; uses installed Microsoft Edge, Chromium in CI). Browser screenshots are saved to `.qa/`. Tests create isolated synthetic tenants in the development database. Never run integration tests against production. The build includes precompressed Brotli/gzip assets.

## Delivery status

This is a working core implementation, not an independently approved production release. See [release status](docs/RELEASE_STATUS.md) for implemented workflows, known limitations and remaining release gates. No production data or public service has been created. Roman Catholic policy and certificate wording remain subject to diocesan approval.

See [verification](docs/VERIFICATION.md), [deployment](docs/DEPLOYMENT.md), [backup and recovery](docs/BACKUP_AND_RECOVERY.md), [architecture](docs/ARCHITECTURE.md) and the role-specific guides in `docs/`.

**New:** parish clergy, ceremony officiants, the parish calendar (feasts and Mass timings), unit-president logins and the catechism module are described in [parish life and catechism](docs/PARISH_LIFE_AND_CATECHISM.md). Apply migrations through 017. Extra local accounts: `unit@lourdescathedral.example`, `catechism@lourdescathedral.example`, `teacher@lourdescathedral.example`.

**New:** archdiocese-wide certificate templates (7 certificates × 10 designs) with parish letterheads, the access control centre (modules, role permissions, value lists, register fields, accounts) and password change/reset are described in [certificates, access control and passwords](docs/CERTIFICATES_AND_ACCESS_CONTROL.md). Apply migrations through 018.

**New:** Excel and PDF downloads for every report, super administrator data management (clear church content or catechism content independently), the in-app **Learn Vestry** guide and a [training presentation](docs/training/Vestry-Training-Guide.pptx) are described in [reports, data management and Learn Vestry](docs/REPORTS_AND_DATA_MANAGEMENT.md). Apply migrations through 019.

**New:** archdiocese office staff accounts (controlled by the super administrator) and the archdiocese register of priests and religious, with appointments, transfers and vacancies, are described in [archdiocese staff and the clergy register](docs/CLERGY_REGISTRY_AND_STAFF.md). Apply migrations through 020.

**New:** each parish's trustees, administrators, office staff, parish council and committees (shown to the archdiocese and forane under each church) are described in [Trustees & staff](docs/PARISH_TEAM.md). Apply migrations through 021.

**New:** bookings and printed receipts for Mass intentions, Nercha, offerings, Oppees, sacraments and functions (with manual payments, sub-parish dashboards and cross-parish collections), and receipt printers chosen by the super administrator, are described in [Bookings & receipts](docs/BOOKINGS_AND_RECEIPTS.md). Apply migrations through 022.

Member demographic filters, church/building images and the account menu are explained in [the directory guide](docs/DIRECTORY_GUIDE.md).
