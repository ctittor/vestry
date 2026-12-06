-- 019: Super administrator data reset.
-- Two independent operations, both run only through SECURITY DEFINER functions owned by the schema owner:
--   content   – everything parishes, foranes, unit presidents and church authorities have entered
--               (members, households, registers, certificates, archive, OCR, clergy, calendar,
--               forane activities, change alerts) – catechism is NOT touched;
--   catechism – the catechism module only (years, classes, teachers, students, attendance, exams, marks, photos).
-- Kept by both: archdioceses, foranes, parishes and their profiles, parish units, user accounts and
-- passwords, roles, register forms, certificate template choices, archdiocese policies and the audit trail.

-- 1. Append-only triggers may be bypassed only by the schema owner while a reset function runs.
--    The runtime role can set the flag but can never be the owner, so the protection stays intact for it.
CREATE FUNCTION reset_bypass(tbl oid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT current_setting('vestry.data_reset', true) = 'on'
     AND (SELECT relowner FROM pg_class WHERE oid = tbl) = (SELECT oid FROM pg_roles WHERE rolname = current_user)
$$;
CREATE OR REPLACE FUNCTION protect_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP = 'DELETE' AND reset_bypass(TG_RELID) THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'Append-only table';
END $$;
CREATE OR REPLACE FUNCTION protect_official_entry() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP = 'DELETE' AND reset_bypass(TG_RELID) THEN RETURN OLD; END IF;
 IF OLD.status IN ('approved','corrected','void') AND current_setting('app.correction',true) IS DISTINCT FROM 'authorized' THEN RAISE EXCEPTION 'Official entry requires amendment workflow'; END IF;
 RETURN NEW;
END $$;

-- 2. Owner-only policies so the reset functions can count and delete across all parishes under FORCE RLS.
DO $$ DECLARE t text; me text := current_user; BEGIN
 FOREACH t IN ARRAY ARRAY['alert_reads','mail_outbox','change_alerts','ocr_results','ocr_jobs','certificate_issues','annotations',
   'amendments','entry_versions','entries','archive_pages','assets','volumes','person_merge_history','person_relationships',
   'person_photos','membership_history','household_memberships','persons','households','profile_photos','parish_calendar_events',
   'parish_clergy','forane_activity_parishes','forane_activities','forane_events','catechism_attendance','catechism_marks',
   'catechism_exams','catechism_enrollments','catechism_class_teachers','catechism_classes','catechism_students',
   'catechism_teachers','catechism_years','tenants'] LOOP
  EXECUTE format('CREATE POLICY data_reset_owner_read ON %I FOR SELECT USING (current_user = %L)', t, me);
  IF t <> 'tenants' THEN
   EXECUTE format('CREATE POLICY data_reset_owner_delete ON %I FOR DELETE USING (current_user = %L)', t, me);
  END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['catechism_students','catechism_teachers'] LOOP
  EXECUTE format('CREATE POLICY data_reset_owner_unlink ON %I FOR UPDATE USING (current_user = %L) WITH CHECK (current_user = %L)', t, me, me);
 END LOOP;
END $$;

-- 3. History of resets and single-use confirmation challenges.
CREATE TABLE data_resets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 scope text NOT NULL CHECK (scope IN ('content','catechism')),
 tenant_id uuid REFERENCES tenants ON DELETE SET NULL,
 requested_by uuid REFERENCES users ON DELETE SET NULL,
 method text NOT NULL CHECK (method IN ('confirmation','reset_key')),
 reason text NOT NULL,
 counts jsonb NOT NULL DEFAULT '{}',
 files jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE data_reset_challenges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 scope text NOT NULL CHECK (scope IN ('content','catechism')),
 tenant_id uuid REFERENCES tenants ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 token_hash text NOT NULL,
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['data_resets','data_reset_challenges'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format($p$CREATE POLICY platform_only ON %I USING (current_setting('app.office_role', true) = 'platform_admin')
    WITH CHECK (current_setting('app.office_role', true) = 'platform_admin')$p$, t);
 END LOOP;
END $$;

-- 4. What a reset would remove (and does remove). Tables are cleared children first.
CREATE FUNCTION data_reset_tables(p_scope text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE p_scope
  WHEN 'content' THEN ARRAY['alert_reads','change_alerts','ocr_results','ocr_jobs','certificate_issues','annotations','amendments',
   'entry_versions','entries','archive_pages','assets','volumes','person_merge_history','person_relationships','person_photos',
   'membership_history','household_memberships','persons','households','profile_photos','parish_calendar_events','parish_clergy',
   'forane_activity_parishes','forane_activities','forane_events']
  WHEN 'catechism' THEN ARRAY['catechism_attendance','catechism_marks','catechism_exams','catechism_enrollments',
   'catechism_class_teachers','catechism_classes','catechism_students','catechism_teachers','catechism_years','profile_photos']
 END
$$;

-- Row filter for a table: parish scope, plus the photo kinds that belong to each scope.
-- Forane-level tables have no parish; they are cleared only in a system-wide reset.
CREATE FUNCTION data_reset_filter(p_scope text, t text, p_tenant uuid) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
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
  f := f || CASE WHEN p_scope = 'content' THEN ' AND kind = ''clergy''' ELSE ' AND kind IN (''student'',''teacher'')' END;
 END IF;
 RETURN f;
END $$;

CREATE FUNCTION data_reset_counts(p_scope text, p_tenant uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t text; n bigint; out jsonb := '{}';
BEGIN
 IF current_setting('app.office_role', true) IS DISTINCT FROM 'platform_admin' THEN RAISE EXCEPTION 'Only the super administrator can clear data'; END IF;
 FOREACH t IN ARRAY data_reset_tables(p_scope) LOOP
  EXECUTE format('SELECT count(*) FROM %I WHERE %s', t, data_reset_filter(p_scope, t, p_tenant)) INTO n;
  out := out || jsonb_build_object(t, n);
 END LOOP;
 RETURN out;
END $$;

-- Storage keys of archive originals that a content reset removes, so the server can delete the files afterwards.
CREATE FUNCTION data_reset_files(p_tenant uuid) RETURNS SETOF text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
 IF current_setting('app.office_role', true) IS DISTINCT FROM 'platform_admin' THEN RAISE EXCEPTION 'Only the super administrator can clear data'; END IF;
 RETURN QUERY EXECUTE format('SELECT storage_key FROM assets WHERE %s', data_reset_filter('content', 'assets', p_tenant));
END $$;

CREATE FUNCTION data_reset_run(p_scope text, p_tenant uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t text; n bigint; out jsonb := '{}';
BEGIN
 IF current_setting('app.office_role', true) IS DISTINCT FROM 'platform_admin' THEN RAISE EXCEPTION 'Only the super administrator can clear data'; END IF;
 IF p_scope NOT IN ('content','catechism') THEN RAISE EXCEPTION 'Unknown reset scope'; END IF;
 PERFORM set_config('vestry.data_reset', 'on', true);
 IF p_scope = 'content' THEN
  -- Keep the catechism module intact: unlink its students and teachers from the member register.
  EXECUTE format('UPDATE catechism_students SET person_id = NULL WHERE person_id IS NOT NULL AND %s', data_reset_filter(p_scope, 'catechism_students', p_tenant));
  EXECUTE format('UPDATE catechism_teachers SET person_id = NULL WHERE person_id IS NOT NULL AND %s', data_reset_filter(p_scope, 'catechism_teachers', p_tenant));
  EXECUTE format('DELETE FROM mail_outbox WHERE alert_id IN (SELECT id FROM change_alerts WHERE %s)', data_reset_filter(p_scope, 'change_alerts', p_tenant));
 END IF;
 FOREACH t IN ARRAY data_reset_tables(p_scope) LOOP
  EXECUTE format('DELETE FROM %I WHERE %s', t, data_reset_filter(p_scope, t, p_tenant));
  GET DIAGNOSTICS n = ROW_COUNT;
  out := out || jsonb_build_object(t, n);
 END LOOP;
 PERFORM set_config('vestry.data_reset', 'off', true);
 RETURN out;
END $$;

REVOKE ALL ON FUNCTION data_reset_counts(text, uuid), data_reset_files(uuid), data_reset_run(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION data_reset_counts(text, uuid), data_reset_files(uuid), data_reset_run(text, uuid) TO PUBLIC;
