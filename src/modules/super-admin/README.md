# Super Admin module

This module owns system-administration routes and authorization. Existing company-management endpoints retain the `/api/admin/companies` prefix.

Current scope:

- `companies/`: company lifecycle operations.
- `users/`: global account administration plus company-scoped account operations.
- `security/`: reusable global Super Admin authorization, self-service session
  management, and password changes.
- `dashboard/`: system-level aggregates and recent system-administration activity.
- `settings/`: no general settings are implemented; see
  [`settings/README.md`](./settings/README.md) for the Phase 6 audit.
- `audit-logs/`: read-only, allowlisted system-administration event listing and details.

The module uses existing Prisma models and shared utilities. Audit metadata is
stored in the existing `AuditLog` model with its new metadata columns. The
module does not own login, refresh, or HR workflow implementations.

See [SUPER_ADMIN_SECURITY_API.md](../../../docs/SUPER_ADMIN_SECURITY_API.md)
for the account-security endpoint contract.
