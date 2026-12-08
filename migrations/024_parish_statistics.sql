-- 024: Fast parish statistics for central offices.
-- With hundreds of parishes (the real directories hold 700+), counting each parish inside its own RLS
-- transaction took one database round trip per parish. This SECURITY DEFINER function returns the counts for
-- every parish the signed-in office may see, in one query. It applies the same office scope as forane_access:
--   platform_admin (and the Overseer, mapped to it) → every parish; archdiocese_admin (and office staff) → own
--   archdiocese; forane_admin → own forane. Anyone else gets no rows.

-- The owner must be able to read parish_units under FORCE RLS (the other tables already allow it, see 019).
DO $$ DECLARE me text := current_user; BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'parish_units' AND policyname = 'data_reset_owner_read') THEN
  EXECUTE format('CREATE POLICY data_reset_owner_read ON parish_units FOR SELECT USING (current_user = %L)', me);
 END IF;
END $$;

CREATE FUNCTION parish_statistics(aid uuid, fid uuid)
RETURNS TABLE(tenant_id uuid, units int, households int, members int, entries int, certificates int, staff int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 WITH scope AS (
  SELECT t.id FROM tenants t
   WHERE (aid IS NULL OR t.archdiocese_id = aid) AND (fid IS NULL OR t.forane_id = fid)
     AND (current_setting('app.office_role', true) = 'platform_admin'
       OR (current_setting('app.office_role', true) = 'archdiocese_admin' AND t.archdiocese_id::text = current_setting('app.archdiocese_id', true))
       OR (current_setting('app.office_role', true) = 'forane_admin' AND t.forane_id::text = current_setting('app.forane_id', true)
           AND t.archdiocese_id::text = current_setting('app.archdiocese_id', true)))
 )
 SELECT s.id,
   coalesce(u.n, 0)::int, coalesce(h.n, 0)::int, coalesce(p.n, 0)::int,
   coalesce(e.n, 0)::int, coalesce(c.n, 0)::int, coalesce(st.n, 0)::int
 FROM scope s
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM parish_units x GROUP BY 1) u ON u.tenant_id = s.id
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM households x GROUP BY 1) h ON h.tenant_id = s.id
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM persons x WHERE x.merged_into IS NULL GROUP BY 1) p ON p.tenant_id = s.id
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM entries x GROUP BY 1) e ON e.tenant_id = s.id
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM certificate_issues x GROUP BY 1) c ON c.tenant_id = s.id
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM users x WHERE x.tenant_id IS NOT NULL GROUP BY 1) st ON st.tenant_id = s.id
$$;
