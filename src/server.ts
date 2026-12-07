import app from "./app";
import http from "http";
import type { Application } from "express";
import config from "./config/config";
import prisma from "./config/prisma";
import logger from "./config/logger";
import {
  initSocket,
  startMatchingWorkers,
  matchingWorkerHandlers,
} from "./modules/driver-matching-engine";
import { stopPresenceSweep } from "./modules/driver-matching-engine/sockets/matching.socket";
import {
  ensureCandidateCleanupJob,
  ensureRefundReconciliationJob,
  enqueueInsuranceExpiryCheck,
  enqueueScheduleOverdueCheck,
  enqueueScheduledMatch,
  enqueueScheduledReminder,
  matchingQueue,
} from "./modules/driver-matching-engine/queue/matching.queue";

let server: http.Server | null = null;
let shuttingDown = false;

const isSkipDbEnabled = config.flags.skipDb;

function getPort(): number {
  return Number(config.port);
}

function getDatabaseUrl(): string {
  return config.databaseUrl;
}

async function connectDB(): Promise<void> {
  if (isSkipDbEnabled) {
    logger.warn(
      "SKIP_DB is set - skipping Prisma connection (useful for local docs/testing)",
    );
    return;
  }

  try {
    // Shared prisma instance from config/prisma.ts is used here.
    // Explicitly calling $connect ensures the database is reachable.
    await prisma.$connect();
    logger.info("Connected to PostgreSQL (via shared Prisma client)");
  } catch (error) {
    logger.error({ err: error }, "Failed to connect to the database");
    process.exit(1);
  }
}

function startHttpServer(appInstance: Application): http.Server {
  const port = getPort();
  const httpServer = http.createServer(appInstance);

  // Socket.IO must be attached to the HTTP server.
  initSocket(httpServer);

  // Start BullMQ workers in-process.
  // In production you typically run workers as separate processes,
  // but this keeps the module self-contained.
  startMatchingWorkers(matchingWorkerHandlers);
  void ensureCandidateCleanupJob();
  void ensureRefundReconciliationJob();
  void enqueueInsuranceExpiryCheck();
  void enqueueScheduleOverdueCheck();
  // Delay maintenance jobs to allow Neon compute to fully wake up after cold start
  setTimeout(() => {
    import("./modules/driver-matching-engine/queue/matching.queue").then((mod) => {
      try {
        void mod.enqueueSurgeDetection();
        void mod.enqueueCancelledRecentClear();
      } catch (err) {
        logger.warn("Failed to start maintenance jobs");
      }
    });
  }, 5_000);
  void recoverScheduledJobs();

  httpServer.listen(port, () => {
    logger.info({ port }, "Server is running");
  });

  return httpServer;
}

async function recoverScheduledJobs(): Promise<void> {
  try {
    const futureScheduled = await prisma.freightRequest.findMany({
      where: {
        status: "scheduled",
        pickupSchedule: { gt: new Date() },
      },
      select: { id: true, pickupSchedule: true },
    });

    let recovered = 0;
    for (const shipment of futureScheduled) {
      const pickupTime = shipment.pickupSchedule.getTime();
      const headroomMs = config.scheduledShipment.emergencyFallbackHeadroomMinutes * 60 * 1000;
      const emergencyFallbackAt = pickupTime - headroomMs;
      if (emergencyFallbackAt > Date.now()) {
        const existingJobs = await matchingQueue.getJobs(["delayed"]);
        const alreadyQueued = existingJobs.some(
          (j) => j.name === "matching.scheduled" && j.data?.shipmentId === shipment.id,
        );
        if (!alreadyQueued) {
          await enqueueScheduledMatch(shipment.id, emergencyFallbackAt);
          recovered++;
        }
      }
    }
    logger.info({ recovered }, "Recovered emergency fallback jobs");

    // Recover T-24h reminders
    const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
    let reminderRecovered = 0;
    for (const shipment of futureScheduled) {
      const pickupTime = shipment.pickupSchedule.getTime();
      const reminderAt = pickupTime - TWENTY_FOUR_HOURS_MS;
      if (reminderAt > Date.now()) {
        const existingJobs = await matchingQueue.getJobs(["delayed"]);
        const alreadyQueued = existingJobs.some(
          (j) => j.name === "matching.scheduled.reminder" && j.data?.shipmentId === shipment.id,
        );
        if (!alreadyQueued) {
          await enqueueScheduledReminder(shipment.id, reminderAt);
          reminderRecovered++;
        }
      }
    }
    logger.info({ recovered: reminderRecovered }, "Recovered T-24h reminders");
  } catch (err) {
    logger.error({ err }, "Failed to recover scheduled jobs");
  }
}

function closeHttpServer(httpServer: http.Server | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!httpServer || !httpServer.listening) return resolve();

    httpServer.close((err?: Error) => {
      if (err) return reject(err);
      return resolve();
    });
  });
}

async function disconnectPrisma(): Promise<void> {
  try {
    await prisma.$disconnect();
    logger.info("Prisma disconnected");
  } catch (error) {
    logger.warn({ err: error }, "Error while disconnecting Prisma");
  }
}

async function shutdown(exitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info("Shutting down gracefully");

  try {
    await closeHttpServer(server);
    logger.info("HTTP server closed");
  } catch (error) {
    logger.error({ err: error }, "Error while closing HTTP server");
    exitCode = 1;
  }

  stopPresenceSweep();
  await disconnectPrisma();
  process.exit(exitCode);
}

function registerProcessHandlers(): void {
  process.on("SIGTERM", async () => {
    logger.info("SIGTERM received");
    await shutdown(0);
  });

  process.on("SIGINT", async () => {
    logger.info("SIGINT received");
    await shutdown(0);
  });

  process.on("uncaughtException", async (error: Error) => {
    logger.error({ err: error }, "Uncaught Exception");
    await shutdown(1);
  });

  process.on("unhandledRejection", async (reason: unknown) => {
    const error = reason instanceof Error ? reason : new Error(String(reason));
    logger.error({ err: error }, "Unhandled Rejection");
    await shutdown(1);
  });
}

async function bootstrap(): Promise<void> {
  await connectDB();
  server = startHttpServer(app as Application);
  registerProcessHandlers();
}

bootstrap().catch(async (error) => {
  logger.error({ err: error }, "Failed to bootstrap server");
  await shutdown(1);
});
