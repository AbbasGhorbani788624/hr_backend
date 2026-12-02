import "dotenv/config";
import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();
const c = await p.company.findFirst({ where: { description: { contains: "DEMO_SEED_V1" } } });
const rows = await p.employeePositionAssignment.findMany({
  where: { companyId: c.id, deletedAt: null },
  select: {
    id: true,
    status: true,
    assignmentType: true,
    startDate: true,
    employee: { select: { employeeCode: true } },
    position: { select: { positionCode: true } },
  },
  orderBy: { startDate: "asc" },
});
console.log(JSON.stringify(rows, null, 2));
await p.$disconnect();