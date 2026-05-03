import { PrismaClient } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';

const adapter = new PrismaLibSql({
  url: process.env.DATABASE_URL || 'file:../data/peh.db',
});

const prisma = new PrismaClient({ adapter });

export { prisma };