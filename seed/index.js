import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { loadDemoData, logStep } from "./lib/helpers.js";
import { seedCompany } from "./steps/company.js";
import { seedCatalog } from "./steps/catalog.js";
import { seedWorkforce } from "./steps/workforce.js";
import { seedProfiles } from "./steps/profiles.js";

const prisma = new PrismaClient();

async function main() {
  logStep("شروع seed دمو (مکمل seed.js)");
  const data = await loadDemoData();
  const ctx = {};

  await prisma.$transaction(
    async (tx) => {
      await seedCompany(tx, data, ctx);
      await seedCatalog(tx, data, ctx);
      await seedWorkforce(tx, data, ctx);
      await seedProfiles(tx, data, ctx);
    },
    { timeout: 120_000 },
  );

  logStep("پایان موفق seed دمو");
  console.log(
    JSON.stringify(
      {
        companyId: ctx.companyId,
        adminUserId: ctx.adminUserId,
        demoAccounts: [
          { username: data.accounts.admin.username, password: data.accounts.defaultPassword },
          ...data.accounts.employees.map((item) => ({
            username: item.username,
            password: data.accounts.defaultPassword,
          })),
        ],
        assignmentSeedKeys: ctx.seedAssignments,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error("[seed:demo] خطا:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });