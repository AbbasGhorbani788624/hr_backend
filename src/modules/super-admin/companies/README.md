# Super Admin company management API

All routes below require a valid authenticated session and a global
`SUPER_ADMIN` role assignment. Company Admins are rejected by the backend guard.

Base URL: `/api/admin/companies`

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/` | Search, filter, sort, and paginate companies |
| `POST` | `/` | Create a company and, optionally, its first Company Admin in one transaction |
| `GET` | `/:companyId` | Read general company information, primary admin, and linked-user count |
| `PATCH` | `/:companyId` | Update allowed company profile fields |
| `DELETE` | `/:companyId` | Soft-deactivate a company; records are retained |
| `PATCH` | `/:companyId/status` | Activate or deactivate a company |
| `GET` | `/:companyId/users` | Search and paginate users assigned to the company |
| `GET` | `/:companyId/audit-logs` | Paginate company-management history without exposing old/new values or IP addresses |

`GET /` accepts `page`, `limit` (maximum 100), `search`, `status` (`ACTIVE`,
`INACTIVE`, or `ALL`), `sortBy` (`name`, `status`, `createdAt`, or `updatedAt`),
and `sortOrder` (`asc` or `desc`). Search covers company name, industry,
location, a complete system UUID, and primary-admin account/name fields.
Company names are checked case-insensitively during serializable create/update
transactions; the oldest assigned Company Admin is used as the displayed
primary-admin representative because the schema has no explicit primary-admin
flag.

The database has no commercial registration-code field. The company UUID is the
stable system identifier returned by list and detail endpoints; no schema or
migration was added for a separate business identifier.

The create request requires a `company` object. An optional `admin` object
contains `firstName`, `lastName`, `username`, `email`, and `password`, plus an
optional `phone`. When supplied, company, person, user, employee, role
assignment, and success audit entry are created atomically.

Successful create, update, activate, and deactivate operations write audit
records in the same transaction as the change. Failed service-level attempts
are recorded separately with an outcome and error code; sensitive submitted
values are not copied into failure records. Tenant resolution and company-admin
authorization exclude inactive companies, so deactivation blocks that tenant
without disabling a user’s access to other active companies.
