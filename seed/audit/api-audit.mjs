import "dotenv/config";

const BASE = process.env.AUDIT_API_BASE ?? "http://127.0.0.1:4000";
const PASSWORD = "Demo@1404";

const results = [];

const record = (method, path, status, outcome, detail = "") => {
  results.push({ method, path, status, outcome, detail });
};

const unwrap = (json) => (json && typeof json === "object" && "data" in json ? json.data : json);

async function login(username) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: username, password: PASSWORD }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`login ${username}: ${res.status}`);
  const cookies = res.headers.getSetCookie?.() ?? [];
  const cookieHeader = cookies.map((c) => c.split(";")[0]).join("; ");
  return { cookieHeader, user: unwrap(json)?.user };
}

async function api(method, path, { cookie, body, expectStatuses = [200, 201] } = {}) {
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { _raw: text };
  }

  const ok = expectStatuses.includes(res.status);
  record(method, path, res.status, ok ? "PASS" : "FAIL", ok ? "" : JSON.stringify(json)?.slice(0, 300));
  return { res, json, data: unwrap(json), ok };
}

async function main() {
  await api("GET", "/health");

  const admin = await login("demo.admin");
  const sara = await login("demo.sara");
  const ali = await login("demo.ali");

  const meAdmin = await api("GET", "/api/auth/me", { cookie: admin.cookieHeader });
  if (!meAdmin.data?.user?.username) {
    record("ASSERT", "auth/me", 0, "FAIL", "user.username missing");
  } else {
    record("ASSERT", "auth/me", 200, "PASS", meAdmin.data.user.username);
  }

  const companyId = meAdmin.data?.user?.companyRoles?.[0]?.companyId;
  if (!companyId) record("META", "companyId", 0, "FAIL", "missing");
  else record("META", "companyId", 200, "PASS", companyId);

  await api("POST", "/api/auth/refresh", { cookie: admin.cookieHeader });
  await api("POST", "/api/auth/logout", { cookie: ali.cookieHeader });

  const ali2 = await login("demo.ali");

  await api("GET", "/api/company/profile", { cookie: admin.cookieHeader });

  const employees = await api("GET", `/api/companies/${companyId}/employees?limit=20`, {
    cookie: admin.cookieHeader,
  });
  const employeeRows = Array.isArray(employees.data) ? employees.data : employees.data?.data;
  if (Array.isArray(employeeRows) && employeeRows.length >= 3) {
    record("ASSERT", "employees>=3", 200, "PASS", String(employeeRows.length));
  } else record("ASSERT", "employees>=3", 0, "FAIL", JSON.stringify(employees.json)?.slice(0, 120));

  await api("GET", `/api/companies/${companyId}/employees`, {
    cookie: sara.cookieHeader,
    expectStatuses: [403],
  });

  await api("GET", `/api/companies/${companyId}/employees`, {
    cookie: admin.cookieHeader,
    body: undefined,
  });

  const fakeCompany = "00000000-0000-4000-8000-000000000099";
  await api("GET", `/api/companies/${fakeCompany}/employees`, {
    cookie: admin.cookieHeader,
    expectStatuses: [403, 404],
  });

  await api("GET", "/api/company/competency-categories", { cookie: admin.cookieHeader });

  const comps = await api("GET", `/api/companies/${companyId}/competencies`, {
    cookie: admin.cookieHeader,
  });
  const compList = comps.data?.data ?? comps.data;
  const firstCompId = compList?.[0]?.id;
  if (firstCompId) {
    await api("GET", `/api/company/competencies/${firstCompId}/levels`, {
      cookie: admin.cookieHeader,
    });
  }

  const jobs = await api("GET", "/api/company/jobs?limit=10", { cookie: admin.cookieHeader });
  const jobList = jobs.data?.data ?? jobs.data;
  const jobId = jobList?.[0]?.id;
  if (jobId) {
    await api("GET", `/api/company/jobs/${jobId}/competencies`, { cookie: admin.cookieHeader });
  }

  const positions = await api("GET", "/api/company/positions?limit=10", { cookie: admin.cookieHeader });
  const posList = positions.data?.data ?? positions.data;
  const positionId = posList?.[0]?.id;
  if (positionId) {
    await api("GET", `/api/company/positions/${positionId}/competencies`, { cookie: admin.cookieHeader });
  }

  for (const account of [{ who: "sara", session: sara }, { who: "ali", session: ali2 }, { who: "admin", session: admin }]) {
    const c = account.session.cookieHeader;
    await api("GET", "/api/me/profile/person/basic", { cookie: c });
    await api("GET", "/api/me/profile/person/performance", { cookie: c });
    const pc = await api("GET", "/api/me/profile/person/competencies", { cookie: c });
    const available = pc.data?.availableCompetencies ?? pc.data?.competencies ?? [];
    if (account.who === "sara" && Array.isArray(available) && available.length >= 2) {
      record("ASSERT", "sara competencies catalog", 200, "PASS", "");
    }
    const jobsP = await api("GET", "/api/me/profile/person/jobs", { cookie: c });
    const assigns = jobsP.data?.assignments;
    if (!Array.isArray(assigns)) record("ASSERT", `${account.who} jobs shape`, 0, "FAIL", "");
    else record("ASSERT", `${account.who} jobs shape`, 200, "PASS", String(assigns.length));

    const posP = await api("GET", "/api/me/profile/person/positions", { cookie: c });
    const pAssigns = posP.data?.assignments;
    if (!Array.isArray(pAssigns)) record("ASSERT", `${account.who} positions shape`, 0, "FAIL", "");
    else record("ASSERT", `${account.who} positions shape`, 200, "PASS", String(pAssigns.length));
  }

  const saraPos = await api("GET", "/api/me/profile/person/positions", { cookie: sara.cookieHeader });
  const primary = saraPos.data?.assignments?.find((a) => a.isPrimary && a.status === "ACTIVE");
  if (primary?.id) {
    await api("DELETE", `/api/company/position-assignments/${primary.id}`, {
      cookie: admin.cookieHeader,
      body: { reason: "audit expect block" },
      expectStatuses: [409],
    });
  }

  const hrPosition = posList?.find((p) => p.positionCode === "POS-HR-01");
  const devPosition = posList?.find((p) => p.positionCode === "POS-DEV-01");

  const keys = {
    adminDeletable: "af53eb4b-ab91-4af5-893c-4ae61d2af15d",
    adminFuture: "0e7d2f43-327c-40b6-b8e9-960aeb59aa95",
    aliSuspended: "7363f95a-fb15-4221-9eee-b03d1622d4fe",
    saraEnded: "e1b10e2c-4230-4a53-9cc8-4fa1b370e7b8",
  };

  await api("DELETE", `/api/company/position-assignments/${keys.saraEnded}`, {
    cookie: admin.cookieHeader,
    body: { reason: "audit expect block ended" },
    expectStatuses: [409],
  });

  if (hrPosition?.id && devPosition?.id) {
    await api("POST", `/api/company/position-assignments/${keys.aliSuspended}/correct`, {
      cookie: admin.cookieHeader,
      body: { positionId: hrPosition.id, reason: "audit correct project to HR post" },
      expectStatuses: [200],
    });
  }

  await api("POST", `/api/company/position-assignments/${keys.adminFuture}/cancel`, {
    cookie: admin.cookieHeader,
    body: { reason: "audit cancel future" },
    expectStatuses: [200],
  });

  await api("DELETE", `/api/company/position-assignments/${keys.adminDeletable}`, {
    cookie: admin.cookieHeader,
    body: { reason: "audit delete empty ended" },
    expectStatuses: [200],
  });

  record("NOTE", "POST login", 200, "PASS", "3 users");
  record("NOTE", "PATCH endpoints", 0, "NOT TESTED", "mutating audit skipped except admin ops");
  record("NOTE", "POST employees", 0, "NOT TESTED", "create not run in audit");
  record("NOTE", "POST admin/companies", 0, "NOT TESTED", "super admin only");

  const summary = {
    pass: results.filter((r) => r.outcome === "PASS").length,
    fail: results.filter((r) => r.outcome === "FAIL").length,
    notTested: results.filter((r) => r.outcome === "NOT TESTED").length,
    results,
  };
  console.log(JSON.stringify(summary, null, 2));
  process.exitCode = summary.fail > 0 ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});