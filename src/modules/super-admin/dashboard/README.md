# Super Admin dashboard

`GET /api/super-admin/dashboard/overview` returns company and global User counts, 30-day company registrations, 12 UTC calendar-month creation trends, recent company/user accounts, and the latest company-management audit events.

The endpoint is authenticated and guarded by the system-wide `SUPER_ADMIN` role. User statistics count `User` records, not company-role assignments; Super Admin takes precedence over Company Admin when role groups are presented. Only minimal company/account identifiers are returned; no HR aggregates, audit payloads, or network metadata are exposed.
