-- 020: Archdiocese office staff and the archdiocese register of priests and religious.

-- 1. Archdiocese office staff: enter details on behalf of the archdiocese, with restrictions set by the
--    super administrator (per-account permission grants/denials). Scoped like an archdiocese administrator.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('platform_admin','archdiocese_admin','archdiocese_staff','forane_admin','admin','priest','secretary','clerk','archivist','auditor','unit_president','catechism_head','catechism_teacher'));
ALTER TABLE users DROP CONSTRAINT users_scope_check;
ALTER TABLE users ADD CONSTRAINT users_scope_check CHECK(
 (role='platform_admin' AND tenant_id IS NULL AND archdiocese_id IS NULL AND forane_id IS NULL) OR
 (role IN ('archdiocese_admin','archdiocese_staff') AND tenant_id IS NULL AND archdiocese_id IS NOT NULL AND forane_id IS NULL) OR
 (role='forane_admin' AND tenant_id IS NULL AND archdiocese_id IS NOT NULL AND forane_id IS NOT NULL) OR
 (role NOT IN ('platform_admin','archdiocese_admin','archdiocese_staff','forane_admin') AND tenant_id IS NOT NULL AND archdiocese_id IS NULL AND forane_id IS NULL));

-- 2. Register of priests, deacons, bishops and religious sisters/brothers kept by the archdiocese.
CREATE TABLE clergy_registry (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 archdiocese_id uuid NOT NULL REFERENCES archdioceses,
 registry_no text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('priest','deacon','bishop','religious_sister','religious_brother')),
 title text NOT NULL DEFAULT '' CHECK(length(title) <= 60),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 religious_name text NOT NULL DEFAULT '' CHECK(length(religious_name) <= 200),
 incardination text NOT NULL DEFAULT 'diocesan' CHECK(incardination IN ('diocesan','religious','other_diocese')),
 congregation text NOT NULL DEFAULT '' CHECK(length(congregation) <= 200),
 birth_date date, ordination_date date, profession_date date, final_profession_date date,
 feast_day text NOT NULL DEFAULT '' CHECK(length(feast_day) <= 100),
 native_parish text NOT NULL DEFAULT '' CHECK(length(native_parish) <= 200),
 languages text NOT NULL DEFAULT '' CHECK(length(languages) <= 200),
 qualifications text NOT NULL DEFAULT '' CHECK(length(qualifications) <= 500),
 phone text NOT NULL DEFAULT '' CHECK(length(phone) <= 40),
 email text NOT NULL DEFAULT '' CHECK(length(email) <= 200),
 address text NOT NULL DEFAULT '' CHECK(length(address) <= 500),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired','on_leave','studies','abroad','deceased','left')),
 status_date date,
 notes text NOT NULL DEFAULT '' CHECK(length(notes) <= 4000),
 created_by uuid REFERENCES users, updated_by uuid REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(archdiocese_id, registry_no)
);
CREATE INDEX clergy_registry_search ON clergy_registry(archdiocese_id, kind, status, name);

-- 3. Assignments (appointments) to a parish or another place, with complete history.
CREATE TABLE clergy_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 archdiocese_id uuid NOT NULL REFERENCES archdioceses,
 clergy_id uuid NOT NULL REFERENCES clergy_registry ON DELETE CASCADE,
 tenant_id uuid REFERENCES tenants,
 place text NOT NULL DEFAULT '' CHECK(length(place) <= 200),
 role text NOT NULL CHECK(role IN ('parish_priest','priest_in_charge','vicar','assistant_vicar','resident_priest','chaplain','deacon',
   'superior','sister_in_charge','community_member','catechist','teacher','nurse','office','studies','other')),
 start_date date NOT NULL, end_date date,
 status text NOT NULL DEFAULT 'current' CHECK(status IN ('current','completed')),
 ended_reason text CHECK(ended_reason IN ('transfer','replaced','retirement','completed','studies','leave','death','other')),
 order_no text NOT NULL DEFAULT '' CHECK(length(order_no) <= 100), order_date date,
 remarks text NOT NULL DEFAULT '' CHECK(length(remarks) <= 2000),
 parish_clergy_id uuid,
 created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(tenant_id IS NOT NULL OR length(btrim(place)) > 0),
 CHECK(end_date IS NULL OR end_date >= start_date),
 CHECK((status = 'completed') = (end_date IS NOT NULL))
);
CREATE INDEX clergy_assignments_person ON clergy_assignments(clergy_id, start_date DESC);
CREATE INDEX clergy_assignments_parish ON clergy_assignments(tenant_id, status);
CREATE UNIQUE INDEX clergy_assignments_one_parish_priest ON clergy_assignments(tenant_id) WHERE role IN ('parish_priest','priest_in_charge') AND status = 'current' AND tenant_id IS NOT NULL;

-- 4. Transfers: one row per transfer order, linking the assignment that ended to the one that began.
CREATE TABLE clergy_transfers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 archdiocese_id uuid NOT NULL REFERENCES archdioceses,
 clergy_id uuid NOT NULL REFERENCES clergy_registry ON DELETE CASCADE,
 from_assignment_id uuid REFERENCES clergy_assignments ON DELETE SET NULL,
 to_assignment_id uuid REFERENCES clergy_assignments ON DELETE SET NULL,
 effective_date date NOT NULL,
 order_no text NOT NULL DEFAULT '' CHECK(length(order_no) <= 100), order_date date,
 reason text NOT NULL DEFAULT '' CHECK(length(reason) <= 2000),
 created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clergy_transfers_date ON clergy_transfers(archdiocese_id, effective_date DESC);

-- 5. Office scope: platform and archdiocese offices write; forane offices read their archdiocese.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['clergy_registry','clergy_assignments','clergy_transfers'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY office_read ON %I FOR SELECT USING (central_office(archdiocese_id))', t);
  EXECUTE format('CREATE POLICY office_insert ON %I FOR INSERT WITH CHECK (central_writer(archdiocese_id))', t);
  EXECUTE format('CREATE POLICY office_update ON %I FOR UPDATE USING (central_writer(archdiocese_id)) WITH CHECK (central_writer(archdiocese_id))', t);
  EXECUTE format('CREATE POLICY office_delete ON %I FOR DELETE USING (central_writer(archdiocese_id))', t);
 END LOOP;
END $$;

-- 6. Parish clergy rows created by an archdiocese assignment point back to it. Religious sisters and brothers
--    can now be listed with their community role too.
ALTER TABLE parish_clergy ADD COLUMN registry_id uuid REFERENCES clergy_registry ON DELETE SET NULL,
 ADD COLUMN assignment_id uuid REFERENCES clergy_assignments ON DELETE SET NULL;
ALTER TABLE parish_clergy DROP CONSTRAINT parish_clergy_role_check;
ALTER TABLE parish_clergy ADD CONSTRAINT parish_clergy_role_check CHECK(role IN ('parish_priest','priest_in_charge','vicar','assistant_vicar',
 'resident_priest','visiting_priest','deacon','bishop','chaplain','religious_sister','religious_brother','other'));
CREATE INDEX parish_clergy_registry ON parish_clergy(registry_id);

-- 7. Data reset (migration 019) keeps the archdiocese register: it is archdiocese content, not parish content,
--    but parish clergy rows that point to it are still cleared with parish content.

-- 8. Vacancies: which parishes of an archdiocese currently have a parish priest or priest in charge in their
--    own clergy directory. Owner-only read policy from migration 019 makes this work under FORCE RLS; it returns
--    parish ids only, and only to that archdiocese's offices.
CREATE FUNCTION parishes_with_parish_priest(aid uuid) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
 SELECT DISTINCT c.tenant_id FROM parish_clergy c JOIN tenants t ON t.id = c.tenant_id
 WHERE t.archdiocese_id = aid AND c.status = 'current' AND c.role IN ('parish_priest','priest_in_charge') AND central_office(aid)
$$;
REVOKE ALL ON FUNCTION parishes_with_parish_priest(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION parishes_with_parish_priest(uuid) TO PUBLIC;
