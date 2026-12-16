-- Remove evaluation.* grants from company custom roles (system roles unchanged).
-- Reversible: re-assign via UI only for assignable codes; evaluation.* remain system-managed.

DELETE FROM role_permissions rp
USING permissions p, roles r
WHERE rp.permission_id = p.id
  AND rp.role_id = r.id
  AND r.is_system = false
  AND r.company_id IS NOT NULL
  AND p.code LIKE 'evaluation.%';