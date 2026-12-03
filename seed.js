import { PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";
import { PERMISSION_CATALOG, SYSTEM_ROLE_CODES } from "./src/modules/rbac/permissions.catalog.js";

const prisma = new PrismaClient();

const systemRoles = [
  {
    name: "Super Admin",
    code: "SUPER_ADMIN",
    description: "Global system administrator",
  },
  {
    name: "Company Admin",
    code: "COMPANY_ADMIN",
    description: "Administrator of a company",
  },
  {
    name: "Employee",
    code: "EMPLOYEE",
    description: "Regular company employee",
  },
];

const ensureSystemRole = async (tx, roleData) => {
  let role = await tx.role.findFirst({
    where: {
      companyId: null,
      code: roleData.code,
    },
  });

  if (!role) {
    role = await tx.role.create({
      data: {
        ...roleData,
        companyId: null,
        isSystem: true,
      },
    });
  } else {
    role = await tx.role.update({
      where: {
        id: role.id,
      },
      data: {
        name: roleData.name,
        description: roleData.description,
        isSystem: true,
      },
    });
  }

  return role;
};

const ensurePermissions = async (tx) => {
  const permissionsByCode = {};

  for (const entry of PERMISSION_CATALOG) {
    const row = await tx.permission.upsert({
      where: { code: entry.code },
      create: {
        code: entry.code,
        module: entry.module,
        action: entry.action,
        description: entry.description,
      },
      update: {
        module: entry.module,
        action: entry.action,
        description: entry.description,
      },
    });
    permissionsByCode[entry.code] = row;
  }

  return permissionsByCode;
};

const syncCompanyAdminPermissions = async (tx, companyAdminRoleId, permissionsByCode) => {
  for (const entry of PERMISSION_CATALOG) {
    if (!entry.assignable) {
      continue;
    }
    const permission = permissionsByCode[entry.code];
    await tx.rolePermission.upsert({
      where: {
        roleId_permissionId_scope: {
          roleId: companyAdminRoleId,
          permissionId: permission.id,
          scope: "COMPANY",
        },
      },
      create: {
        roleId: companyAdminRoleId,
        permissionId: permission.id,
        scope: "COMPANY",
      },
      update: {},
    });
  }
};

const seed = async () => {
  const firstName = process.env.SUPER_ADMIN_FIRST_NAME?.trim();
  const lastName = process.env.SUPER_ADMIN_LAST_NAME?.trim();
  const username = process.env.SUPER_ADMIN_USERNAME?.trim();
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD;

  if (!firstName || !lastName || !username || !email || !password) {
    throw new Error("Super Admin environment variables are missing");
  }

  if (password.length < 5) {
    throw new Error("Super Admin password must be at least 5 characters");
  }

  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new Error("Super Admin password must not exceed 72 bytes");
  }

  await prisma.$transaction(async (tx) => {
    // 1. Create or update system roles
    const roles = {};

    for (const roleData of systemRoles) {
      roles[roleData.code] = await ensureSystemRole(tx, roleData);
    }

    const permissionsByCode = await ensurePermissions(tx);
    await syncCompanyAdminPermissions(
      tx,
      roles[SYSTEM_ROLE_CODES.COMPANY_ADMIN].id,
      permissionsByCode,
    );

    // 2. Find Super Admin user
    const users = await tx.user.findMany({
      where: {
        OR: [{ username }, { email }],
      },
      include: {
        person: true,
      },
    });

    if (users.length > 1) {
      throw new Error("Username and email belong to different users");
    }

    let user = users[0];

    // 3. Validate or create Super Admin user
    if (user) {
      if (user.username !== username || user.email !== email) {
        throw new Error("Username or email conflicts with an existing user");
      }
    } else {
      const person = await tx.person.create({
        data: {
          firstName,
          lastName,
        },
      });

      const passwordHash = await bcrypt.hash(password, 12);

      user = await tx.user.create({
        data: {
          personId: person.id,
          username,
          email,
          passwordHash,
          isActive: true,
        },
      });
    }

    // 4. Assign SUPER_ADMIN role globally
    const existingAssignment = await tx.userCompanyRole.findFirst({
      where: {
        userId: user.id,
        companyId: null,
        roleId: roles.SUPER_ADMIN.id,
      },
    });

    if (!existingAssignment) {
      await tx.userCompanyRole.create({
        data: {
          userId: user.id,
          companyId: null,
          roleId: roles.SUPER_ADMIN.id,
        },
      });
    }

    console.log("Seed completed successfully");

    console.log({
      userId: user.id,
      username: user.username,
      email: user.email,
      roles: systemRoles.map((role) => role.code),
    });
  });
};

seed()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
