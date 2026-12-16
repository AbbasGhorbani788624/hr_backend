# Settings

## Phase 6 audit

No confirmed product requirement currently justifies an administrator-editable
global settings system. No global settings model, API, or UI exists.

Existing configuration is scoped elsewhere:

- Company profile fields are tenant-scoped and guarded by company permissions
  in `modules/company-profile/`.
- JWT secrets and frontend API base URLs are deployment configuration.
- Access-token and refresh-token lifetimes are currently Auth implementation
  policy, not persisted or administrator-editable system settings.

No parallel settings store, endpoint, UI, or migration was added. Revisit this
decision only when product requirements define the setting owner, allowed
values, defaults, and expected effect on existing companies and sessions.
