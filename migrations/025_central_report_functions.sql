-- 025: Set-based reads for central reports and lists.
-- With several archdioceses (700+ parishes) the "Catechism across parishes" and "Trustees and staff across
-- parishes" reports opened one RLS transaction per parish. On a hosted database with a small connection pool
-- (Vercel uses 3) those transactions queued past the pool's 10-second wait and the report failed with
-- "Something went wrong". These SECURITY DEFINER functions answer in one query each and apply the same office
-- scope as parish_statistics (024): platform_admin (and the Overseer, mapped to it) -> every parish;
-- archdiocese_admin (and office staff) -> own archdiocese; forane_admin -> own forane. Anyone else gets no rows.
-- The owner-read policies they rely on were created in 019 (catechism, persons, households), 021 (parish_team)
-- and 024 (parish_units).

CREATE FUNCTION office_parishes(aid uuid, fid uuid)
RETURNS TABLE(tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT t.id FROM tenants t
  WHERE (aid IS NULL OR t.archdiocese_id = aid) AND (fid IS NULL OR t.forane_id = fid)
    AND (current_setting('app.office_role', true) = 'platform_admin'
      OR (current_setting('app.office_role', true) = 'archdiocese_admin' AND t.archdiocese_id::text = current_setting('app.archdiocese_id', true))
      OR (current_setting('app.office_role', true) = 'forane_admin' AND t.forane_id::text = current_setting('app.forane_id', true)
          AND t.archdiocese_id::text = current_setting('app.archdiocese_id', true)))
$$;

CREATE FUNCTION catechism_overview(aid uuid, fid uuid)
RETURNS TABLE(tenant_id uuid, year text, classes int, students int, teachers int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT s.tenant_id, y.label, coalesce(c.n, 0)::int, coalesce(st.n, 0)::int, coalesce(te.n, 0)::int
 FROM office_parishes(aid, fid) s
 LEFT JOIN LATERAL (SELECT x.id, x.label FROM catechism_years x WHERE x.tenant_id = s.tenant_id AND x.is_current LIMIT 1) y ON true
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM catechism_classes x JOIN catechism_years cy ON cy.id = x.year_id AND cy.is_current GROUP BY 1) c ON c.tenant_id = s.tenant_id
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM catechism_students x WHERE x.status = 'active' GROUP BY 1) st ON st.tenant_id = s.tenant_id
 LEFT JOIN (SELECT x.tenant_id, count(*) n FROM catechism_teachers x WHERE x.status = 'active' GROUP BY 1) te ON te.tenant_id = s.tenant_id
$$;

CREATE FUNCTION parish_team_across(aid uuid, fid uuid, kind text)
RETURNS TABLE(tenant_id uuid, category text, "position" text, name text, phone text, term_end date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT x.tenant_id, x.category::text, x.position::text, x.name::text, x.phone::text, x.term_end
 FROM parish_team x JOIN office_parishes(aid, fid) s ON s.tenant_id = x.tenant_id
 WHERE x.status = 'current' AND (kind IS NULL OR x.category = kind)
 ORDER BY x.tenant_id, array_position(ARRAY['trustee','administrator','office_staff','council','committee','other'], x.category::text), x.sort_order, x.name
$$;

-- Household and member counts for the parish directory and forane dashboard pages (one query per page).
CREATE FUNCTION parish_counts(ids uuid[])
RETURNS TABLE(tenant_id uuid, units int, households int, members int, unassigned_households int, unassigned_members int, staff int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT s.tenant_id,
   (SELECT count(*) FROM parish_units x WHERE x.tenant_id = s.tenant_id)::int,
   (SELECT count(*) FROM households x WHERE x.tenant_id = s.tenant_id)::int,
   (SELECT count(*) FROM persons x WHERE x.tenant_id = s.tenant_id)::int,
   (SELECT count(*) FROM households x WHERE x.tenant_id = s.tenant_id AND x.unit_id IS NULL)::int,
   (SELECT count(*) FROM persons x WHERE x.tenant_id = s.tenant_id AND x.household_id IS NULL)::int,
   (SELECT count(*) FROM users x WHERE x.tenant_id = s.tenant_id)::int
 FROM office_parishes(NULL, NULL) s WHERE s.tenant_id = ANY(ids)
$$;
