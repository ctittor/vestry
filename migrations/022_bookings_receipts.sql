-- 022: Bookings & receipts (Mass intentions, Nercha, offerings, Oppees, sacraments, ceremonies, functions),
--      sub-parishes / chapels / mission stations, and receipt printers chosen by the super administrator.
--
-- Money is received manually at the parish office. A booking is recorded first (booking number); when the
-- payment is received it is marked paid and receives a receipt number from the parish's financial-year series.
-- Bookings are never deleted: a mistake is cancelled with a reason, and paid amounts cannot be changed.

-- Helper: does the signed-in archdiocese / forane office oversee this parish? (forane offices: own forane only)
CREATE FUNCTION office_sees_parish(tid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM tenants t WHERE t.id = tid AND central_office(t.archdiocese_id)
   AND (current_setting('app.office_role', true) IS DISTINCT FROM 'forane_admin' OR t.forane_id::text = current_setting('app.forane_id', true)))
$$;

-- 1. Sub-parishes, chapels and mission stations that belong to a parish.
CREATE TABLE parish_stations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 kind text NOT NULL DEFAULT 'sub_parish' CHECK(kind IN ('sub_parish','chapel','mission_station','shrine','institution')),
 place text NOT NULL DEFAULT '' CHECK(length(place) <= 300),
 contact text NOT NULL DEFAULT '' CHECK(length(contact) <= 200),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
 sort_order int NOT NULL DEFAULT 0,
 created_by uuid REFERENCES users, updated_by uuid REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id, id)
);
CREATE UNIQUE INDEX parish_stations_name ON parish_stations(tenant_id, lower(btrim(name)));

-- 2. Booking types kept by each parish (defaults are created on first use from shared/bookings.ts).
CREATE TABLE booking_types (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 code text NOT NULL CHECK(code ~ '^[a-z0-9_]{2,40}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 category text NOT NULL CHECK(category IN ('mass','vow','offering','oppees','sacrament','funeral','blessing','novena','function','other')),
 receipt_title text NOT NULL CHECK(length(btrim(receipt_title)) BETWEEN 1 AND 120),
 default_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK(default_amount >= 0),
 needs_schedule boolean NOT NULL DEFAULT true,
 fields text[] NOT NULL DEFAULT '{}',
 required text[] NOT NULL DEFAULT '{}',
 active boolean NOT NULL DEFAULT true,
 sort_order int NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id, id), UNIQUE(tenant_id, code),
 CHECK(required <@ fields)
);

-- 3. Number series per parish and financial year (April–March): BK = booking, RC = receipt.
CREATE TABLE booking_counters (
 tenant_id uuid NOT NULL REFERENCES tenants,
 series text NOT NULL CHECK(series IN ('BK','RC')),
 fy text NOT NULL CHECK(fy ~ '^\d{4}-\d{2}$'),
 last_no int NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id, series, fy)
);

-- 4. Bookings and their payment.
CREATE TABLE bookings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 booking_no text NOT NULL,
 receipt_no text,
 type_id uuid NOT NULL,
 station_id uuid,
 person_id uuid,
 devotee_name text NOT NULL CHECK(length(btrim(devotee_name)) BETWEEN 1 AND 200),
 phone text NOT NULL DEFAULT '' CHECK(length(phone) <= 40),
 address text NOT NULL DEFAULT '' CHECK(length(address) <= 500),
 details jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(details) = 'object'),
 service_date date,
 service_time text CHECK(service_time IS NULL OR service_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
 quantity int NOT NULL DEFAULT 1 CHECK(quantity BETWEEN 1 AND 1000),
 amount numeric(12,2) NOT NULL DEFAULT 0 CHECK(amount >= 0 AND amount <= 99999999),
 status text NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','paid','cancelled')),
 payment_mode text CHECK(payment_mode IN ('cash','upi','cheque','bank_transfer','card','other')),
 payment_ref text NOT NULL DEFAULT '' CHECK(length(payment_ref) <= 120),
 paid_on date,
 paid_at timestamptz,
 received_by uuid REFERENCES users,
 received_by_name text NOT NULL DEFAULT '',
 completed_on date,
 cancel_reason text,
 cancelled_at timestamptz,
 cancelled_by uuid REFERENCES users,
 print_count int NOT NULL DEFAULT 0,
 last_printed_at timestamptz,
 notes text NOT NULL DEFAULT '' CHECK(length(notes) <= 2000),
 created_by uuid REFERENCES users, updated_by uuid REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id, booking_no),
 UNIQUE(tenant_id, receipt_no),
 FOREIGN KEY(tenant_id, type_id) REFERENCES booking_types(tenant_id, id),
 FOREIGN KEY(tenant_id, station_id) REFERENCES parish_stations(tenant_id, id),
 FOREIGN KEY(tenant_id, person_id) REFERENCES persons(tenant_id, id) ON DELETE SET NULL (person_id),
 -- A receipt exists only for a received payment (it stays on a later cancellation, marked CANCELLED).
 CHECK(receipt_no IS NULL OR (payment_mode IS NOT NULL AND paid_on IS NOT NULL AND paid_at IS NOT NULL AND amount > 0)),
 CHECK(status <> 'paid' OR receipt_no IS NOT NULL),
 CHECK(status <> 'cancelled' OR (cancel_reason IS NOT NULL AND length(btrim(cancel_reason)) >= 3 AND cancelled_at IS NOT NULL))
);
CREATE INDEX bookings_list ON bookings(tenant_id, created_at DESC);
CREATE INDEX bookings_service ON bookings(tenant_id, service_date, service_time);
CREATE INDEX bookings_paid ON bookings(tenant_id, paid_on) WHERE receipt_no IS NOT NULL;
CREATE INDEX bookings_station ON bookings(tenant_id, station_id);

-- Financial integrity: a paid booking keeps its amount, receipt and payment; a cancellation is final;
-- bookings are never deleted (except by the super administrator's data reset).
CREATE FUNCTION bookings_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP = 'DELETE' THEN
  IF reset_bypass(TG_RELID) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Bookings cannot be deleted; cancel the booking instead';
 END IF;
 IF OLD.booking_no IS DISTINCT FROM NEW.booking_no OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id THEN
  RAISE EXCEPTION 'Booking number cannot change';
 END IF;
 IF OLD.receipt_no IS NOT NULL AND (NEW.receipt_no IS DISTINCT FROM OLD.receipt_no OR NEW.amount IS DISTINCT FROM OLD.amount
   OR NEW.payment_mode IS DISTINCT FROM OLD.payment_mode OR NEW.paid_on IS DISTINCT FROM OLD.paid_on OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
   OR NEW.payment_ref IS DISTINCT FROM OLD.payment_ref OR NEW.received_by IS DISTINCT FROM OLD.received_by OR NEW.type_id IS DISTINCT FROM OLD.type_id) THEN
  RAISE EXCEPTION 'A receipted payment cannot be changed';
 END IF;
 IF OLD.status = 'cancelled' AND (NEW.status <> 'cancelled' OR NEW.cancel_reason IS DISTINCT FROM OLD.cancel_reason) THEN
  RAISE EXCEPTION 'A cancelled booking cannot be reopened';
 END IF;
 IF OLD.status = 'paid' AND NEW.status = 'booked' THEN RAISE EXCEPTION 'A paid booking cannot become unpaid'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bookings_guard BEFORE UPDATE OR DELETE ON bookings FOR EACH ROW EXECUTE FUNCTION bookings_guard();

-- 5. Row-level security: the parish sees its own; unit and catechism sessions never; archdiocese and forane
--    offices may read the parishes they oversee (dashboards and collections across parishes).
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['parish_stations','booking_types','booking_counters','bookings'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = tenant_context()) WITH CHECK (tenant_id = tenant_context())', t);
  EXECUTE format('CREATE POLICY unit_scope ON %I AS RESTRICTIVE USING (unit_context() IS NULL) WITH CHECK (unit_context() IS NULL)', t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['parish_stations','booking_types','bookings'] LOOP
  EXECUTE format('CREATE POLICY office_read ON %I FOR SELECT USING (tenant_context() IS NULL AND office_sees_parish(tenant_id))', t);
 END LOOP;
END $$;

-- 6. Receipt printers. The super administrator keeps printer profiles (paper, copies, wording) and chooses the
--    default printer for an archdiocese, a forane, a parish or a sub-parish. The most specific one applies:
--    sub-parish → parish → forane → archdiocese → system default.
CREATE TABLE printer_profiles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 device text NOT NULL DEFAULT '' CHECK(length(device) <= 200),
 paper text NOT NULL DEFAULT 'a5' CHECK(paper IN ('thermal_80','thermal_58','a5','a4','a4_duplicate')),
 copies int NOT NULL DEFAULT 1 CHECK(copies BETWEEN 1 AND 3),
 auto_print boolean NOT NULL DEFAULT true,
 show_logo boolean NOT NULL DEFAULT true,
 header_note text NOT NULL DEFAULT '' CHECK(length(header_note) <= 200),
 footer_note text NOT NULL DEFAULT '' CHECK(length(footer_note) <= 300),
 is_default boolean NOT NULL DEFAULT false,
 notes text NOT NULL DEFAULT '' CHECK(length(notes) <= 1000),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX printer_profiles_one_default ON printer_profiles(is_default) WHERE is_default;
CREATE TABLE printer_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 scope text NOT NULL CHECK(scope IN ('archdiocese','forane','parish','station')),
 archdiocese_id uuid REFERENCES archdioceses ON DELETE CASCADE,
 forane_id uuid REFERENCES foranes ON DELETE CASCADE,
 tenant_id uuid REFERENCES tenants ON DELETE CASCADE,
 station_id uuid REFERENCES parish_stations ON DELETE CASCADE,
 profile_id uuid NOT NULL REFERENCES printer_profiles ON DELETE CASCADE,
 assigned_by uuid REFERENCES users, assigned_at timestamptz NOT NULL DEFAULT now(),
 CHECK((scope = 'archdiocese') = (archdiocese_id IS NOT NULL)),
 CHECK((scope = 'forane') = (forane_id IS NOT NULL)),
 CHECK((scope = 'parish') = (tenant_id IS NOT NULL)),
 CHECK((scope = 'station') = (station_id IS NOT NULL))
);
CREATE UNIQUE INDEX printer_assignment_archdiocese ON printer_assignments(archdiocese_id) WHERE scope = 'archdiocese';
CREATE UNIQUE INDEX printer_assignment_forane ON printer_assignments(forane_id) WHERE scope = 'forane';
CREATE UNIQUE INDEX printer_assignment_parish ON printer_assignments(tenant_id) WHERE scope = 'parish';
CREATE UNIQUE INDEX printer_assignment_station ON printer_assignments(station_id) WHERE scope = 'station';
INSERT INTO printer_profiles(name, device, paper, copies, is_default, footer_note, notes)
VALUES ('Standard A5 receipt', 'Any office printer', 'a5', 1, true, 'Thank you. May God bless you and your family.',
        'System default used where no printer has been chosen.');
-- Everyone may read printer settings (needed to print); only the super administrator changes them.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['printer_profiles','printer_assignments'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY printer_read ON %I FOR SELECT USING (true)', t);
  EXECUTE format('CREATE POLICY printer_write ON %I FOR ALL USING (current_setting(''app.office_role'', true) = ''platform_admin'') WITH CHECK (current_setting(''app.office_role'', true) = ''platform_admin'')', t);
 END LOOP;
END $$;
-- 7. The super administrator's "clear all church content" reset also clears bookings and receipt numbering.
--    Sub-parishes, booking types and printer settings are configuration and are kept.
DO $$ DECLARE t text; me text := current_user; BEGIN
 FOREACH t IN ARRAY ARRAY['bookings','booking_counters'] LOOP
  EXECUTE format('CREATE POLICY data_reset_owner_read ON %I FOR SELECT USING (current_user = %L)', t, me);
  EXECUTE format('CREATE POLICY data_reset_owner_delete ON %I FOR DELETE USING (current_user = %L)', t, me);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION data_reset_tables(p_scope text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE p_scope
  WHEN 'content' THEN ARRAY['alert_reads','change_alerts','ocr_results','ocr_jobs','certificate_issues','annotations','amendments',
   'entry_versions','entries','archive_pages','assets','volumes','person_merge_history','person_relationships','person_photos',
   'membership_history','household_memberships','bookings','booking_counters','parish_team','persons','households','profile_photos',
   'parish_calendar_events','parish_clergy','forane_activity_parishes','forane_activities','forane_events']
  WHEN 'catechism' THEN ARRAY['catechism_attendance','catechism_marks','catechism_exams','catechism_enrollments',
   'catechism_class_teachers','catechism_classes','catechism_students','catechism_teachers','catechism_years','profile_photos']
 END
$$;
