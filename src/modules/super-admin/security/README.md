# Super Admin account security

This feature manages only the authenticated Super Admin's own sessions and
password. All mutations require current-password confirmation and write a
success or failure event through the administrative AuditLog service.

The existing Auth module remains responsible for login, refresh, current-user,
and logout flows. Its generic password endpoint rejects Super Admin accounts
so the dedicated, audited security endpoint cannot be bypassed.

`UserSession` does not track the last request activity time. The session API
returns `lastActivityAt: null` rather than inferring an inaccurate value from
the creation or refresh-token expiry timestamp.

The last-active-Super-Admin invariant is enforced by a transaction-scoped
PostgreSQL advisory lock in the shared account-security service and by
database triggers installed in
`20261210213000_super_admin_last_admin_guard`.
