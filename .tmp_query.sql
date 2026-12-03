SELECT indexname, pg_get_indexdef(i.indexrelid) AS def
FROM pg_indexes pi
JOIN pg_class c ON c.relname = pi.indexname
JOIN pg_index i ON i.indexrelid = c.oid
WHERE pi.tablename IN ('entity_profiles','ai_runs')
  AND indexname LIKE 'entity_%' OR indexname = 'ai_runs_idempotency_key'
ORDER BY indexname;
