import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const migration = await prisma.$queryRaw`
  SELECT migration_name, started_at, finished_at, rolled_back_at, logs
  FROM _prisma_migrations
  WHERE migration_name = '20261212120000_evaluation_cycle_combined'
`;

const enums = await prisma.$queryRaw`
  SELECT enumlabel
  FROM pg_enum e
  JOIN pg_type t ON e.enumtypid = t.oid
  WHERE t.typname = 'EvaluationCategory'
  ORDER BY enumsortorder
`;

const cols = await prisma.$queryRaw`
  SELECT column_name, data_type, is_nullable, column_default
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'evaluation_cycles'
    AND column_name LIKE 'combined%'
`;

const cons = await prisma.$queryRaw`
  SELECT conname, pg_get_constraintdef(oid) AS def
  FROM pg_constraint
  WHERE conrelid = 'public.evaluation_cycles'::regclass
    AND conname LIKE 'evaluation_cycles_combined%'
`;

console.log(JSON.stringify({ migration, enums, cols, cons }, null, 2));

await prisma.$disconnect();