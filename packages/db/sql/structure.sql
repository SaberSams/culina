-- $1 includes core ACLs. Operations grants belong to the deployment.
-- Compare the visible schema to the same DDL installed in a scratch namespace.
WITH objects AS (
 SELECT * FROM pg_class WHERE relnamespace=current_schema()::regnamespace
 AND (NOT $1::boolean OR relname NOT IN ('schema_migrations','culina_schema_migrations'))
 AND relkind IN ('r','v','p')
)
SELECT signature FROM (
 SELECT json_build_array('relation',relname,relkind,relrowsecurity,relforcerowsecurity,
  CASE WHEN $1 THEN relacl::text END,CASE WHEN relkind='v' THEN pg_get_viewdef(oid) END)::text AS signature FROM objects
 UNION ALL
 SELECT json_build_array('column',r.relname,a.attname,a.attnum,format_type(a.atttypid,a.atttypmod),
  a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid),CASE WHEN $1 THEN a.attacl::text END)::text
 FROM objects r JOIN pg_attribute a ON a.attrelid=r.oid
 LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
 WHERE a.attnum>0 AND NOT a.attisdropped
 UNION ALL
 SELECT json_build_array('constraint',r.relname,c.conname,pg_get_constraintdef(c.oid),c.convalidated)::text
 FROM objects r JOIN pg_constraint c ON c.conrelid=r.oid
 UNION ALL
 SELECT json_build_array('index',r.relname,replace(pg_get_indexdef(i.indexrelid),
  ' ON '||quote_ident(current_schema())||'.',' ON '),i.indisvalid)::text
 FROM objects r JOIN pg_index i ON i.indrelid=r.oid
 UNION ALL
 SELECT json_build_array('trigger',r.relname,replace(pg_get_triggerdef(t.oid),' ON '||quote_ident(current_schema())||'.',' ON '),t.tgenabled,
  p.prosrc,p.prosecdef,p.proconfig)::text
 FROM objects r JOIN pg_trigger t ON t.tgrelid=r.oid
 JOIN pg_proc p ON p.oid=t.tgfoid WHERE NOT t.tgisinternal
) definitions ORDER BY signature COLLATE "C"
