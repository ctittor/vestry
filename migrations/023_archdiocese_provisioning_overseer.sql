-- 023: The super administrator provisions archdioceses (any Catholic Church sui iuris, any rite), and a
--      view-only Overseer role sits between the super administrator and the archdioceses.

-- 1. Archdiocese profile. "Archdiocese" in Vestry means any particular church: archdiocese, archeparchy,
--    major archeparchy, diocese or eparchy, of the Latin, Syro-Malabar, Syro-Malankara or another rite.
ALTER TABLE archdioceses
 ADD COLUMN code text,
 ADD COLUMN short_name text NOT NULL DEFAULT '' CHECK(length(short_name) <= 80),
 ADD COLUMN kind text NOT NULL DEFAULT 'archdiocese' CHECK(kind IN ('archdiocese','archeparchy','major_archeparchy','diocese','eparchy','vicariate','other')),
 ADD COLUMN rite text NOT NULL DEFAULT 'latin' CHECK(rite IN ('latin','syro_malabar','syro_malankara','other')),
 ADD COLUMN province text NOT NULL DEFAULT '' CHECK(length(province) <= 200),
 ADD COLUMN see_city text NOT NULL DEFAULT '' CHECK(length(see_city) <= 120),
 ADD COLUMN cathedral text NOT NULL DEFAULT '' CHECK(length(cathedral) <= 200),
 ADD COLUMN head_title text NOT NULL DEFAULT '' CHECK(length(head_title) <= 80),
 ADD COLUMN head_name text NOT NULL DEFAULT '' CHECK(length(head_name) <= 200),
 ADD COLUMN auxiliaries text NOT NULL DEFAULT '' CHECK(length(auxiliaries) <= 500),
 ADD COLUMN established text NOT NULL DEFAULT '' CHECK(length(established) <= 80),
 ADD COLUMN address text NOT NULL DEFAULT '' CHECK(length(address) <= 500),
 ADD COLUMN phone text NOT NULL DEFAULT '' CHECK(length(phone) <= 80),
 ADD COLUMN email text NOT NULL DEFAULT '' CHECK(length(email) <= 200),
 ADD COLUMN website text NOT NULL DEFAULT '' CHECK(length(website) <= 300),
 ADD COLUMN notes text NOT NULL DEFAULT '' CHECK(length(notes) <= 2000),
 ADD COLUMN source text NOT NULL DEFAULT '' CHECK(length(source) <= 500),
 ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','archived')),
 ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
UPDATE archdioceses SET code = upper(coalesce(nullif(left(regexp_replace(name, '[^A-Za-z0-9]+', '', 'g'), 6), ''), 'ARCH') || '-' || left(id::text, 4)) WHERE code IS NULL;
ALTER TABLE archdioceses ALTER COLUMN code SET NOT NULL;
ALTER TABLE archdioceses ADD CONSTRAINT archdioceses_code CHECK(code ~ '^[A-Z0-9][A-Z0-9-]{1,23}$');
-- A code is generated when none is given (e.g. "THRISS-1A2B").
CREATE FUNCTION archdiocese_code_default() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.code IS NULL OR NEW.code = '' THEN
  NEW.code := upper(coalesce(nullif(left(regexp_replace(regexp_replace(NEW.name, '^\s*(the\s+)?(major\s+)?(arch)?(diocese|eparchy|archeparchy|apostolic\s+vicariate)\s+of\s+', '', 'i'), '[^A-Za-z0-9]+', '', 'g'), 6), ''), 'ARCH') || '-' || left(replace(gen_random_uuid()::text, '-', ''), 4));
 ELSE
  NEW.code := upper(btrim(NEW.code));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER archdiocese_code_default BEFORE INSERT OR UPDATE OF code ON archdioceses FOR EACH ROW EXECUTE FUNCTION archdiocese_code_default();
CREATE UNIQUE INDEX archdioceses_code_unique ON archdioceses(code);
CREATE UNIQUE INDEX archdioceses_name_unique ON archdioceses(lower(btrim(name)));
ALTER TABLE archdioceses ADD CONSTRAINT archdioceses_name_length CHECK(length(btrim(name)) BETWEEN 2 AND 200);
-- The default archdiocese is the oldest active one (used where a super administrator has not chosen).
CREATE OR REPLACE FUNCTION default_archdiocese() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT id FROM archdioceses ORDER BY (status = 'active') DESC, created_at LIMIT 1 $$;

-- 2. Overseer: signs in centrally, sees every archdiocese, forane, parish, sub-parish, unit and record,
--    and can change nothing (enforced by the API for every write, and by the permission set).
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('platform_admin','overseer','archdiocese_admin','archdiocese_staff','forane_admin','admin','priest','secretary','clerk','archivist','auditor','unit_president','catechism_head','catechism_teacher'));
ALTER TABLE users DROP CONSTRAINT users_scope_check;
ALTER TABLE users ADD CONSTRAINT users_scope_check CHECK(
 (role IN ('platform_admin','overseer') AND tenant_id IS NULL AND archdiocese_id IS NULL AND forane_id IS NULL) OR
 (role IN ('archdiocese_admin','archdiocese_staff') AND tenant_id IS NULL AND archdiocese_id IS NOT NULL AND forane_id IS NULL) OR
 (role='forane_admin' AND tenant_id IS NULL AND archdiocese_id IS NOT NULL AND forane_id IS NOT NULL) OR
 (role NOT IN ('platform_admin','overseer','archdiocese_admin','archdiocese_staff','forane_admin') AND tenant_id IS NOT NULL AND archdiocese_id IS NULL AND forane_id IS NULL));

-- 3. The Overseer reads with the super administrator's database scope; the database office role helpers
--    already accept 'platform_admin', which the application sets for both (writes are refused by the API).

-- 4. Household and member totals per archdiocese for the super administrator's and Overseer's dashboard.
--    Runs as the schema owner (owner-only read policies exist on persons and households, migration 019)
--    and answers only for a platform-wide office session.
CREATE FUNCTION archdiocese_member_counts() RETURNS TABLE(archdiocese_id uuid, households bigint, members bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT t.archdiocese_id,
   (SELECT count(*) FROM households h JOIN tenants x ON x.id = h.tenant_id WHERE x.archdiocese_id = t.archdiocese_id),
   (SELECT count(*) FROM persons p JOIN tenants x ON x.id = p.tenant_id WHERE x.archdiocese_id = t.archdiocese_id)
 FROM (SELECT DISTINCT archdiocese_id FROM tenants) t
 WHERE current_setting('app.office_role', true) = 'platform_admin'
$$;
