import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import bcrypt from "bcrypt";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const loadDemoData = async () => {
  const path = join(__dirname, "..", "data", "demo.json");
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw);
};

export const parseDate = (value) =>
  value ? new Date(`${value}T00:00:00.000Z`) : null;

export const hashPassword = async (password) => bcrypt.hash(password, 12);

export const logStep = (message) => {
  console.log(`[seed:demo] ${message}`);
};

export const ensureSystemRole = async (tx, code) => {
  const role = await tx.role.findFirst({
    where: { companyId: null, code },
    select: { id: true, code: true },
  });
  if (!role) {
    throw new Error(
      `نقش سیستمی ${code} پیدا نشد. ابتدا node seed.js را اجرا کنید.`,
    );
  }
  return role;
};

export const assignCompanyRole = async (tx, { userId, companyId, roleId }) => {
  const exists = await tx.userCompanyRole.findFirst({
    where: { userId, companyId, roleId },
  });
  if (!exists) {
    await tx.userCompanyRole.create({
      data: { userId, companyId, roleId },
    });
  }
};

export const upsertUserAccount = async (
  tx,
  {
    username,
    email,
    passwordHash,
    firstName,
    lastName,
    phone,
    fatherName,
    nationalCode,
    birthDate,
  },
) => {
  const existing = await tx.user.findFirst({
    where: { username },
    include: { person: { include: { employee: true } } },
  });

  if (existing) {
    await tx.user.update({
      where: { id: existing.id },
      data: { email, passwordHash, isActive: true },
    });
    await tx.person.update({
      where: { id: existing.personId },
      data: {
        firstName,
        lastName,
        phone: phone ?? null,
        fatherName: fatherName ?? undefined,
        nationalCode: nationalCode ?? undefined,
        birthDate: birthDate ? parseDate(birthDate) : undefined,
      },
    });
    return existing;
  }

  const person = await tx.person.create({
    data: {
      firstName,
      lastName,
      fatherName: fatherName ?? null,
      nationalCode: nationalCode ?? null,
      birthDate: birthDate ? parseDate(birthDate) : null,
      phone: phone ?? null,
    },
  });

  const user = await tx.user.create({
    data: {
      personId: person.id,
      username,
      email,
      passwordHash,
      isActive: true,
    },
    include: { person: true },
  });

  return user;
};