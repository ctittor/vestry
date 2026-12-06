-- Parish clergy, ceremony officiants, parish calendar, unit-president scope and the catechism module.

-- 0. Certificate verification must work when the migration owner is not a superuser (for example Neon).
-- Inside the SECURITY DEFINER validity function current_user is the table owner; the runtime role never is.
CREATE POLICY certificate_validity_lookup ON certificate_issues FOR SELECT
 USING (current_user = (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'certificate_issues'::regclass));

-- 1. Clergy serving each parish.
CREATE TABLE parish_clergy (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 title text NOT NULL DEFAULT 'Rev. Fr.' CHECK(length(title) <= 60),
 role text NOT NULL CHECK(role IN ('parish_priest','priest_in_charge','vicar','assistant_vicar','resident_priest','visiting_priest','deacon','bishop','other')),
 congregation text NOT NULL DEFAULT '', home_parish text NOT NULL DEFAULT '', languages text NOT NULL DEFAULT '',
 ordination_date date, birth_date date, feast_day text NOT NULL DEFAULT '',
 phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', address text NOT NULL DEFAULT '',
 start_date date, end_date date,
 status text NOT NULL DEFAULT 'current' CHECK(status IN ('current','former')),
 notes text NOT NULL DEFAULT '', photo_version integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), CHECK(end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX parish_clergy_one_parish_priest ON parish_clergy(tenant_id) WHERE role='parish_priest' AND status='current';
CREATE INDEX parish_clergy_status ON parish_clergy(tenant_id,status,role);

-- 2. Structured officiant on every register entry (the free-text minister column keeps the name as recorded).
ALTER TABLE entries ADD COLUMN officiant_id uuid, ADD COLUMN officiant_role text NOT NULL DEFAULT '',
 ADD CONSTRAINT entries_officiant_fk FOREIGN KEY(tenant_id,officiant_id) REFERENCES parish_clergy(tenant_id,id);
CREATE INDEX entries_officiant ON entries(tenant_id,officiant_id);

-- 3. Parish calendar: feasts, Mass timings, important days, celebrations and functions.
CREATE TABLE parish_calendar_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 kind text NOT NULL CHECK(kind IN ('feast','mass','important_day','celebration','function','meeting','other')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200), description text NOT NULL DEFAULT '',
 starts_on date NOT NULL, ends_on date, start_time time, end_time time,
 recurrence text NOT NULL DEFAULT 'none' CHECK(recurrence IN ('none','daily','weekly','monthly','yearly')),
 weekdays smallint[] NOT NULL DEFAULT '{}' CHECK(weekdays <@ ARRAY[0,1,2,3,4,5,6]::smallint[]), repeat_until date,
 location text NOT NULL DEFAULT '', language text NOT NULL DEFAULT '',
 officiant_id uuid, officiant_name text NOT NULL DEFAULT '',
 created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,officiant_id) REFERENCES parish_clergy(tenant_id,id),
 CHECK(ends_on IS NULL OR ends_on >= starts_on), CHECK(repeat_until IS NULL OR repeat_until >= starts_on)
);
CREATE INDEX calendar_range ON parish_calendar_events(tenant_id,starts_on);

-- 4. Member details used by quick family entry and catechism.
ALTER TABLE persons ADD COLUMN gender text NOT NULL DEFAULT '' CHECK(gender IN ('','male','female')),
 ADD COLUMN relation_to_head text NOT NULL DEFAULT '';

-- 5. Unit president login scoped to one parish unit, plus catechism roles.
ALTER TABLE users ADD COLUMN unit_id uuid;
ALTER TABLE users ADD CONSTRAINT users_unit_fk FOREIGN KEY(tenant_id,unit_id) REFERENCES parish_units(tenant_id,id);
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('platform_admin','archdiocese_admin','forane_admin','admin','priest','secretary','clerk','archivist','auditor','unit_president','catechism_head','catechism_teacher'));
ALTER TABLE users ADD CONSTRAINT users_unit_scope CHECK((role='unit_president') = (unit_id IS NOT NULL));

CREATE FUNCTION unit_context() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.unit_id',true),'')::uuid $$;
-- Restrictive policies combine with tenant isolation: a unit president sees only their own unit's records
-- and no sacramental, archive or certificate data at all, whatever API path is used.
CREATE POLICY unit_scope ON parish_units AS RESTRICTIVE USING(unit_context() IS NULL OR id=unit_context()) WITH CHECK(unit_context() IS NULL OR id=unit_context());
CREATE POLICY unit_scope ON households AS RESTRICTIVE USING(unit_context() IS NULL OR unit_id=unit_context()) WITH CHECK(unit_context() IS NULL OR unit_id=unit_context());
CREATE POLICY unit_scope ON persons AS RESTRICTIVE
 USING(unit_context() IS NULL OR EXISTS(SELECT 1 FROM households h WHERE h.id=persons.household_id AND h.unit_id=unit_context()))
 WITH CHECK(unit_context() IS NULL OR EXISTS(SELECT 1 FROM households h WHERE h.id=persons.household_id AND h.unit_id=unit_context()));
CREATE POLICY unit_scope ON person_photos AS RESTRICTIVE USING(unit_context() IS NULL OR EXISTS(SELECT 1 FROM persons p WHERE p.id=person_id)) WITH CHECK(unit_context() IS NULL OR EXISTS(SELECT 1 FROM persons p WHERE p.id=person_id));
CREATE POLICY unit_scope ON person_relationships AS RESTRICTIVE USING(unit_context() IS NULL OR EXISTS(SELECT 1 FROM persons p WHERE p.id=person_id)) WITH CHECK(unit_context() IS NULL OR EXISTS(SELECT 1 FROM persons p WHERE p.id=person_id));
CREATE POLICY unit_scope ON membership_history AS RESTRICTIVE USING(unit_context() IS NULL OR EXISTS(SELECT 1 FROM persons p WHERE p.id=person_id)) WITH CHECK(unit_context() IS NULL OR EXISTS(SELECT 1 FROM persons p WHERE p.id=person_id));
CREATE POLICY unit_scope ON household_memberships AS RESTRICTIVE USING(unit_context() IS NULL OR EXISTS(SELECT 1 FROM persons p WHERE p.id=person_id)) WITH CHECK(unit_context() IS NULL OR EXISTS(SELECT 1 FROM persons p WHERE p.id=person_id));
CREATE POLICY unit_scope ON person_merge_history AS RESTRICTIVE USING(unit_context() IS NULL) WITH CHECK(unit_context() IS NULL);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['entries','entry_versions','amendments','annotations','certificate_issues','certificate_templates','assets','archive_pages','volumes','ocr_jobs','ocr_results'] LOOP
 EXECUTE format('CREATE POLICY unit_scope ON %I AS RESTRICTIVE USING(unit_context() IS NULL) WITH CHECK(unit_context() IS NULL)',t);
 END LOOP; END $$;

-- 6. Catechism (faith formation) module: parish → forane → archdiocese via tenants.
CREATE TABLE catechism_years (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 40), starts_on date, ends_on date,
 is_current boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,label), CHECK(ends_on IS NULL OR starts_on IS NULL OR ends_on > starts_on)
);
CREATE UNIQUE INDEX catechism_one_current_year ON catechism_years(tenant_id) WHERE is_current;
CREATE TABLE catechism_classes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants, year_id uuid NOT NULL,
 standard smallint NOT NULL CHECK(standard BETWEEN 0 AND 12), division text NOT NULL DEFAULT '' CHECK(length(division) <= 10),
 room text NOT NULL DEFAULT '', schedule text NOT NULL DEFAULT '', capacity integer CHECK(capacity IS NULL OR capacity BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,year_id,standard,division), FOREIGN KEY(tenant_id,year_id) REFERENCES catechism_years(tenant_id,id)
);
CREATE TABLE catechism_teachers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 person_id uuid, user_id uuid REFERENCES users, unit_id uuid,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200), gender text NOT NULL DEFAULT '' CHECK(gender IN ('','male','female')),
 birth_date date, phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', address text NOT NULL DEFAULT '', house_name text NOT NULL DEFAULT '',
 qualification text NOT NULL DEFAULT '', joining_year smallint CHECK(joining_year IS NULL OR joining_year BETWEEN 1900 AND 2200),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')), notes text NOT NULL DEFAULT '',
 photo_version integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,person_id) REFERENCES persons(tenant_id,id), FOREIGN KEY(tenant_id,unit_id) REFERENCES parish_units(tenant_id,id)
);
CREATE UNIQUE INDEX catechism_teacher_login ON catechism_teachers(user_id) WHERE user_id IS NOT NULL;
CREATE TABLE catechism_class_teachers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 class_id uuid NOT NULL, teacher_id uuid NOT NULL, role text NOT NULL DEFAULT 'class_teacher' CHECK(role IN ('class_teacher','assistant')),
 start_date date NOT NULL DEFAULT current_date, end_date date, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,class_id) REFERENCES catechism_classes(tenant_id,id), FOREIGN KEY(tenant_id,teacher_id) REFERENCES catechism_teachers(tenant_id,id),
 CHECK(end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX catechism_one_class_teacher ON catechism_class_teachers(class_id) WHERE role='class_teacher' AND end_date IS NULL;
CREATE INDEX catechism_teacher_classes ON catechism_class_teachers(tenant_id,teacher_id) WHERE end_date IS NULL;
CREATE TABLE catechism_students (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 person_id uuid, unit_id uuid, admission_no text NOT NULL DEFAULT '',
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200), gender text NOT NULL DEFAULT '' CHECK(gender IN ('','male','female')),
 birth_date date, guardian_name text NOT NULL DEFAULT '', guardian_relation text NOT NULL DEFAULT '', contact_phone text NOT NULL DEFAULT '',
 house_name text NOT NULL DEFAULT '', address text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','transferred','discontinued')), notes text NOT NULL DEFAULT '',
 photo_version integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,person_id) REFERENCES persons(tenant_id,id), FOREIGN KEY(tenant_id,unit_id) REFERENCES parish_units(tenant_id,id)
);
CREATE INDEX catechism_students_name ON catechism_students(tenant_id,lower(name));
CREATE UNIQUE INDEX catechism_students_admission ON catechism_students(tenant_id,admission_no) WHERE admission_no<>'';
CREATE TABLE catechism_enrollments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 student_id uuid NOT NULL, class_id uuid NOT NULL, year_id uuid NOT NULL, roll_no text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'enrolled' CHECK(status IN ('enrolled','promoted','retained','completed','transferred','discontinued')),
 textbook_issued boolean NOT NULL DEFAULT false, textbook_issued_on date, textbook_note text NOT NULL DEFAULT '',
 remarks text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,student_id,year_id),
 FOREIGN KEY(tenant_id,student_id) REFERENCES catechism_students(tenant_id,id), FOREIGN KEY(tenant_id,class_id) REFERENCES catechism_classes(tenant_id,id),
 FOREIGN KEY(tenant_id,year_id) REFERENCES catechism_years(tenant_id,id)
);
CREATE INDEX catechism_enrollment_class ON catechism_enrollments(tenant_id,class_id);
CREATE TABLE catechism_exams (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants, year_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 kind text NOT NULL DEFAULT 'term' CHECK(kind IN ('unit_test','term','final','diocesan')),
 exam_date date, max_marks numeric(6,2) NOT NULL DEFAULT 100 CHECK(max_marks > 0), pass_marks numeric(6,2) NOT NULL DEFAULT 40 CHECK(pass_marks >= 0),
 standard smallint CHECK(standard IS NULL OR standard BETWEEN 0 AND 12), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,year_id) REFERENCES catechism_years(tenant_id,id), CHECK(pass_marks <= max_marks)
);
CREATE TABLE catechism_marks (
 tenant_id uuid NOT NULL REFERENCES tenants, exam_id uuid NOT NULL, enrollment_id uuid NOT NULL,
 score numeric(6,2) CHECK(score IS NULL OR score >= 0), absent boolean NOT NULL DEFAULT false, remarks text NOT NULL DEFAULT '',
 recorded_by uuid REFERENCES users, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(exam_id,enrollment_id), FOREIGN KEY(tenant_id,exam_id) REFERENCES catechism_exams(tenant_id,id),
 FOREIGN KEY(tenant_id,enrollment_id) REFERENCES catechism_enrollments(tenant_id,id)
);
CREATE TABLE catechism_attendance (
 tenant_id uuid NOT NULL REFERENCES tenants, enrollment_id uuid NOT NULL, session_date date NOT NULL,
 present boolean NOT NULL, recorded_by uuid REFERENCES users, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(enrollment_id,session_date), FOREIGN KEY(tenant_id,enrollment_id) REFERENCES catechism_enrollments(tenant_id,id)
);
-- Private profile photos for clergy, catechism students and teachers.
CREATE TABLE profile_photos (
 tenant_id uuid NOT NULL REFERENCES tenants, kind text NOT NULL CHECK(kind IN ('clergy','student','teacher')), entity_id uuid NOT NULL,
 image bytea NOT NULL CHECK(octet_length(image) <= 524288), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,kind,entity_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['parish_clergy','parish_calendar_events','catechism_years','catechism_classes','catechism_teachers','catechism_class_teachers','catechism_students','catechism_enrollments','catechism_exams','catechism_marks','catechism_attendance','profile_photos'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = tenant_context()) WITH CHECK (tenant_id = tenant_context())',t);
 END LOOP; END $$;

-- 7. Next automatic membership number for quick entry. Runs across the whole parish (not only the caller's
-- unit) so unit presidents never collide, while returning nothing but the next number.
CREATE FUNCTION next_membership_no(prefix text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE saved text := coalesce(current_setting('app.unit_id',true),''); n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('membership:' || coalesce(tenant_context()::text,'')));
 PERFORM set_config('app.unit_id','',true);
 SELECT coalesce(max(substring(membership_no FROM length(prefix)+1)::integer),1000)+1 INTO n FROM persons
  WHERE tenant_id=tenant_context() AND starts_with(membership_no,prefix) AND substring(membership_no FROM length(prefix)+1) ~ '^[0-9]{1,9}$';
 PERFORM set_config('app.unit_id',saved,true);
 RETURN prefix || n;
END $$;
REVOKE ALL ON FUNCTION next_membership_no(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION next_membership_no(text) TO PUBLIC;

-- 8. Current parish priest's name for the church directory (visibility of the parish itself is checked by
-- directory_visible before this is called; only the public name and title are returned).
CREATE FUNCTION parish_priest_name(pid uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE saved_tenant text := coalesce(current_setting('app.tenant_id',true),''); saved_unit text := coalesce(current_setting('app.unit_id',true),''); result text;
BEGIN
 PERFORM set_config('app.tenant_id',pid::text,true);
 PERFORM set_config('app.unit_id','',true);
 SELECT btrim(title||' '||name) INTO result FROM parish_clergy WHERE tenant_id=pid AND status='current'
  ORDER BY CASE role WHEN 'parish_priest' THEN 0 WHEN 'priest_in_charge' THEN 1 ELSE 2 END LIMIT 1;
 PERFORM set_config('app.tenant_id',saved_tenant,true);
 PERFORM set_config('app.unit_id',saved_unit,true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION parish_priest_name(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION parish_priest_name(uuid) TO PUBLIC;
