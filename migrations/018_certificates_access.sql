-- Archdiocese-wide certificate templates, parish letterhead details, password hygiene and central access control.

-- 1. Parish letterhead used on certificates.
ALTER TABLE tenants ADD COLUMN address text NOT NULL DEFAULT '', ADD COLUMN phone text NOT NULL DEFAULT '',
 ADD COLUMN email text NOT NULL DEFAULT '', ADD COLUMN website text NOT NULL DEFAULT '';

-- 2. Certificates issued from the archdiocese template carry the template key, purpose and printed values.
ALTER TABLE certificate_issues ALTER COLUMN template_id DROP NOT NULL;
ALTER TABLE certificate_issues ADD COLUMN kind text, ADD COLUMN template_key text, ADD COLUMN purpose text NOT NULL DEFAULT '',
 ADD COLUMN signatory text NOT NULL DEFAULT '', ADD COLUMN corrected boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT certificate_issue_template CHECK (template_id IS NOT NULL OR template_key IS NOT NULL);

-- 3. One selected template per certificate module for every church of an archdiocese.
CREATE TABLE archdiocese_certificate_templates (
 archdiocese_id uuid NOT NULL REFERENCES archdioceses, kind text NOT NULL CHECK (kind ~ '^[a-z_]{1,50}$'),
 template_key text NOT NULL, title text NOT NULL DEFAULT '', wording text NOT NULL DEFAULT '',
 signatory_title text NOT NULL DEFAULT 'Parish Priest', hidden_fields text[] NOT NULL DEFAULT '{}',
 updated_by uuid REFERENCES users, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (archdiocese_id, kind)
);
-- 4. Central access-control policy: module switches, role permission grants/denials and value lists.
CREATE TABLE archdiocese_policies (
 archdiocese_id uuid PRIMARY KEY REFERENCES archdioceses,
 modules jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(modules) = 'object'),
 role_grants jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(role_grants) = 'object'),
 role_denials jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(role_denials) = 'object'),
 value_lists jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(value_lists) = 'object'),
 updated_by uuid REFERENCES users, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION central_office(aid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT
 current_setting('app.office_role',true) = 'platform_admin' OR
 (current_setting('app.office_role',true) IN ('archdiocese_admin','forane_admin') AND aid::text = current_setting('app.archdiocese_id',true)) $$;
CREATE FUNCTION central_writer(aid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT
 current_setting('app.office_role',true) = 'platform_admin' OR
 (current_setting('app.office_role',true) = 'archdiocese_admin' AND aid::text = current_setting('app.archdiocese_id',true)) $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['archdiocese_certificate_templates','archdiocese_policies'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
 -- Parishes read their own archdiocese''s settings; only the archdiocese / super administrator writes them.
 EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (central_office(archdiocese_id) OR archdiocese_id = (SELECT archdiocese_id FROM tenants WHERE id = tenant_context()))', t || '_read', t);
 EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (central_writer(archdiocese_id))', t || '_insert', t);
 EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (central_writer(archdiocese_id)) WITH CHECK (central_writer(archdiocese_id))', t || '_update', t);
 EXECUTE format('CREATE POLICY %I ON %I FOR DELETE USING (central_writer(archdiocese_id))', t || '_delete', t);
 END LOOP; END $$;
CREATE POLICY archdiocese_policies_definer ON archdiocese_policies FOR SELECT
 USING (current_user = (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'archdiocese_policies'::regclass));
-- Request middleware reads the policy for a user's archdiocese before any parish scope is set.
CREATE FUNCTION archdiocese_policy(aid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
 SELECT coalesce((SELECT jsonb_build_object('modules', modules, 'role_grants', role_grants, 'role_denials', role_denials, 'value_lists', value_lists)
  FROM archdiocese_policies WHERE archdiocese_id = aid), '{}'::jsonb) $$;
REVOKE ALL ON FUNCTION archdiocese_policy(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION archdiocese_policy(uuid) TO PUBLIC;

-- 5. Temporary passwords set by an administrator must be changed at the next sign-in.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false,
 ADD COLUMN password_changed_at timestamptz;
