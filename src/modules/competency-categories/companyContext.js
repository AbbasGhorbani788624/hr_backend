import resolveCompanyTenantContext from "../../middleware/resolveCompanyTenantContext.js";

/** @deprecated name — resolves tenant company for legacy `/api/company/*` (not admin-only). */
const resolveCompanyAdminContext = resolveCompanyTenantContext;

export default resolveCompanyAdminContext;