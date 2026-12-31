import crypto from "crypto";

export const DEMO_MARKER = "[DEMO_SEED:demo-ratoor]";

export const date = (value) => new Date(`${value}T00:00:00.000Z`);

export const decimal = (value) => value?.toString();

export const COMPANY_ADMIN_USERNAME = "Alice.rhn";

/** پسورد پیش‌فرض همهٔ حساب‌های دمو (قابل بازنویسی با SEED_DEMO_PASSWORD). */
export const DEFAULT_DEMO_PASSWORD = "abbas7@";

function assertDemoPassword(password, label = "Demo") {
  if (!password || password.length < 5) {
    throw new Error(`${label} password must be at least 5 characters`);
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new Error(`${label} password must not exceed 72 bytes`);
  }
  return password;
}

export function getCompanyAdminPassword() {
  const password =
    process.env.SEED_DEMO_ADMIN_PASSWORD?.trim() ||
    process.env.SEED_DEMO_PASSWORD?.trim() ||
    DEFAULT_DEMO_PASSWORD;
  return assertDemoPassword(password, "Company admin demo");
}

export function getDemoPassword() {
  const password = process.env.SEED_DEMO_PASSWORD?.trim() || DEFAULT_DEMO_PASSWORD;
  return assertDemoPassword(password);
}

export function demoEmail(username) {
  return `${username}@demo.ratoor.local`;
}

export function fakeNationalCode(index) {
  return String(1000000000 + index).padStart(10, "0");
}

export function randomDemoKey() {
  return crypto.randomBytes(16).toString("hex");
}
