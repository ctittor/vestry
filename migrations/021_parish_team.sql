-- 021: Parish trustees, administrators, office staff, parish council and committees ("Trustees & staff").
-- Kept by parish authorities; visible in the parish and, read-only, to the archdiocese and forane offices.

CREATE TABLE parish_team (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 category text NOT NULL CHECK(category IN ('trustee','administrator','office_staff','council','committee','other')),
 position text NOT NULL CHECK(length(btrim(position)) BETWEEN 1 AND 120),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 person_id uuid,
 phone text NOT NULL DEFAULT '' CHECK(length(phone) <= 40),
 email text NOT NULL DEFAULT '' CHECK(length(email) <= 200),
 address text NOT NULL DEFAULT '' CHECK(length(address) <= 500),
 term_start date, term_end date,
 status text NOT NULL DEFAULT 'current' CHECK(status IN ('current','former')),
 sort_order int NOT NULL DEFAULT 0,
 notes text NOT NULL DEFAULT '' CHECK(length(notes) <= 2000),
 photo_version int NOT NULL DEFAULT 0,
 created_by uuid REFERENCES users, updated_by uuid REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id, id),
 FOREIGN KEY(tenant_id, person_id) REFERENCES persons(tenant_id, id) ON DELETE SET NULL (person_id),
 CHECK(term_end IS NULL OR term_start IS NULL OR term_end >= term_start)
);
CREATE INDEX parish_team_list ON parish_team(tenant_id, status, category, sort_order, name);
ALTER TABLE parish_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE parish_team FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON parish_team USING (tenant_id = tenant_context()) WITH CHECK (tenant_id = tenant_context());
-- Unit presidents and other unit-scoped sessions never see the parish team.
CREATE POLICY unit_scope ON parish_team AS RESTRICTIVE USING (unit_context() IS NULL) WITH CHECK (unit_context() IS NULL);

-- Team photos share the private profile photo table.
ALTER TABLE profile_photos DROP CONSTRAINT profile_photos_kind_check;
ALTER TABLE profile_photos ADD CONSTRAINT profile_photos_kind_check CHECK(kind IN ('clergy','student','teacher','team'));

-- The super administrator's "clear all church content" reset (migration 019) also clears the parish team.
DO $$ DECLARE me text := current_user; BEGIN
 EXECUTE format('CREATE POLICY data_reset_owner_read ON parish_team FOR SELECT USING (current_user = %L)', me);
 EXECUTE format('CREATE POLICY data_reset_owner_delete ON parish_team FOR DELETE USING (current_user = %L)', me);
END $$;
CREATE OR REPLACE FUNCTION data_reset_tables(p_scope text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE p_scope
  WHEN 'content' THEN ARRAY['alert_reads','change_alerts','ocr_results','ocr_jobs','certificate_issues','annotations','amendments',
   'entry_versions','entries','archive_pages','assets','volumes','person_merge_history','person_relationships','person_photos',
   'membership_history','household_memberships','parish_team','persons','households','profile_photos','parish_calendar_events','parish_clergy',
   'forane_activity_parishes','forane_activities','forane_events']
  WHEN 'catechism' THEN ARRAY['catechism_attendance','catechism_marks','catechism_exams','catechism_enrollments',
   'catechism_class_teachers','catechism_classes','catechism_students','catechism_teachers','catechism_years','profile_photos']
 END
$$;
CREATE OR REPLACE FUNCTION data_reset_filter(p_scope text, t text, p_tenant uuid) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE f text := 'true';
BEGIN
 IF t IN ('change_alerts','alert_reads') THEN
  f := CASE WHEN p_tenant IS NULL THEN 'true' ELSE format('tenant_id = %L', p_tenant) END;
 ELSIF t IN ('forane_activity_parishes') THEN
  f := CASE WHEN p_tenant IS NULL THEN 'true' ELSE format('tenant_id = %L', p_tenant) END;
 ELSIF t IN ('forane_activities','forane_events') THEN
  f := CASE WHEN p_tenant IS NULL THEN 'true' ELSE 'false' END;
 ELSIF p_tenant IS NOT NULL THEN
  f := format('tenant_id = %L', p_tenant);
 END IF;
 IF t = 'profile_photos' THEN
  f := f || CASE WHEN p_scope = 'content' THEN ' AND kind IN (''clergy'',''team'')' ELSE ' AND kind IN (''student'',''teacher'')' END;
 END IF;
 RETURN f;
END $$;
