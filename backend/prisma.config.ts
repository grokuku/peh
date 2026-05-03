import path from 'node:path';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  earlyAccess: true,
  schema: path.join(__dirname, 'prisma', 'schema.prisma'),
  datasource: {
    // Au build (prisma generate), DATABASE_URL n'existe pas — fallback sur une URL bidon
    // Au runtime (prisma db push), DATABASE_URL est fournie par docker-compose
    url: process.env.DATABASE_URL || 'file:/tmp/peh-build.db',
  },
});