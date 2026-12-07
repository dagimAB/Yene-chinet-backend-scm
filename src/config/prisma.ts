import { Pool } from "pg";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import config from "./config";

/**
 * Configure the PostgreSQL connection pool.
 */
const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  keepAlive: true,
  ssl:
    config.nodeEnv === "production"
      ? { rejectUnauthorized: true }
      : false,
});

pool.on("error", (error: Error & { code?: string }) => {
  // Keep this non-fatal: transient pool errors should not crash the process.
  console.warn("PostgreSQL pool error:", error.code ?? "unknown");
});
const adapter = new PrismaPg(pool);

/**
 * Instantiate the Prisma Client with the driver adapter.
 */
// NOTE: Matching engine adds new Prisma models (MatchingRun, DriverOffer).
// Until you run `prisma migrate` + `prisma generate`, TypeScript types won't include them.
// We cast to `any` to keep runtime working while you apply migrations.
const prisma = new PrismaClient({ adapter });

export default prisma;
