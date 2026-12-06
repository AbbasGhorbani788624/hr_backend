import crypto from "crypto";

export const DEMO_MARKER = "[DEMO_SEED:demo-ratoor]";

export const date = (value) => new Date(`${value}T00:00:00.000Z`);

export const decimal = (value) => value?.toString();

export function getDemoPassword() {
  const password = process.env.SEED_DEMO_PASSWORD || process.env.SUPER_ADMIN_PASSWORD;
  if (!password) {
    throw new Error(
      "SEED_DEMO_PASSWORD or SUPER_ADMIN_PASSWORD is required to create Demo accounts",
    );
  }
  if (password.length < 5) throw new Error("Demo password must be at least 5 characters");
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new Error("Demo password must not exceed 72 bytes");
  }
  return password;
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
