/// <reference types="node" />

import "dotenv/config";
import { defineConfig } from "prisma/config";

const isPlaceholderLocalUrl = (value?: string): boolean => {
  if (!value) return true;

  try {
    const parsed = new URL(value);
    return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  } catch {
    return false;
  }
};

const directUrl = process.env.DIRECT_URL;
const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    // Prefer a real direct URL, but fall back to the pooled URL if DIRECT_URL is missing
    // or still set to a local placeholder such as localhost.
    url: isPlaceholderLocalUrl(directUrl) ? databaseUrl : directUrl,
  },
  migrations: {
    seed: 'ts-node prisma/seed.ts',
  },
});
