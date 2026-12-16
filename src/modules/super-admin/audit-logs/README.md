# Super Admin Audit Logs

This module provides a read-only, Super-Admin-protected view over explicitly
allowlisted system-administration events. It excludes organization/HR audit
actions.

Successful administrative changes write their AuditLog row in the same Prisma
transaction as the business change. If that insert fails, the transaction
rolls back. Failed operations write a separate `FAILURE` event after the
business transaction has rolled back; if that write also fails, the API
returns `503 AUDIT_LOG_FAILED` rather than hiding the audit persistence error.

The schema stores `actorRole`, `outcome`, `errorCode`, `ipAddress`, and
`userAgent` as queryable event fields. Old/new values pass through recursive
redaction for password, token, cookie, secret, credential, and authorization
fields. Event listing and detail routes are GET-only.

See [SUPER_ADMIN_AUDIT_LOGS_API.md](../../../../docs/SUPER_ADMIN_AUDIT_LOGS_API.md)
for the endpoint contract.
