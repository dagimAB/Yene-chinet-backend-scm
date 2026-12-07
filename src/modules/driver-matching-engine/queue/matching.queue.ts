import { Queue, Worker, type JobsOptions, type Job } from "bullmq";
import config from "../../../config/config";
import logger from "../../../config/logger";
import { MATCHING_QUEUE_NAMES } from "../utils/constants";
import { DRIVER_OFFER_WAIT_SECONDS } from "../config/scoring.config";
import type { MatchAttemptState } from "../types/events.types";

export type MatchingAttemptJob = MatchAttemptState;
export type MatchingWaitResponseJob = MatchAttemptState & { notifiedAt?: number };
export type OfferExpireJob = { offerId: string };
export type CandidateCleanupJob = Record<string, never>;
export type InsuranceExpiryCheckJob = Record<string, never>;
export type ScheduledMatchJob = { shipmentId: string };
export type ScheduledReminderJob = { shipmentId: string };
export type ScheduleOverdueCheckJob = Record<string, never>;
export type SurgeDetectionJob = Record<string, never>;
export type RefundReconciliationJob = Record<string, never>;
export type CancelledRecentClearJob = Record<string, never>;

const connection = { url: config.redisUrl };
const queuePrefix = config.matchingQueuePrefix?.replace(/:/g, "-") ?? "yene-chinet";

const sharedOptions = { connection: connection as any, prefix: queuePrefix };

export const matchingQueue = new Queue("matching", {
  ...sharedOptions,
  defaultJobOptions: {
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

export function enqueueMatchingAttempt(data: MatchAttemptState, options: JobsOptions = {}) {
  return matchingQueue.add(MATCHING_QUEUE_NAMES.MATCHING_ATTEMPT, data, {
    attempts: 3,
    backoff: { type: "exponential", delay: 1000 },
    ...options,
  });
}

export function enqueueWaitForResponse(data: MatchAttemptState) {
  return matchingQueue.add(
    MATCHING_QUEUE_NAMES.MATCHING_WAIT_RESPONSE,
    { ...data, notifiedAt: Date.now() },
    { delay: DRIVER_OFFER_WAIT_SECONDS * 1000, attempts: 2, backoff: { type: "fixed", delay: 2000 } },
  );
}

export function enqueueOfferExpire(data: OfferExpireJob, delayMilliseconds: number) {
  return matchingQueue.add(MATCHING_QUEUE_NAMES.OFFER_EXPIRE, data, {
    delay: delayMilliseconds,
    attempts: 2,
    backoff: { type: "fixed", delay: 1000 },
  });
}

export function ensureCandidateCleanupJob() {
  return matchingQueue.add(MATCHING_QUEUE_NAMES.CANDIDATE_CLEANUP, {}, {
    repeat: { every: 5 * 60 * 1000 },
    jobId: "candidate-cleanup",
  });
}

export function enqueueInsuranceExpiryCheck() {
  return matchingQueue.add(MATCHING_QUEUE_NAMES.INSURANCE_EXPIRY_CHECK, {}, {
    repeat: { every: 24 * 60 * 60 * 1000 },
    jobId: "insurance-expiry-check",
  });
}

export function enqueueScheduledMatch(shipmentId: string, runAt: number) {
  const delay = Math.max(0, runAt - Date.now());
  return matchingQueue.add(MATCHING_QUEUE_NAMES.SCHEDULED_MATCH, { shipmentId }, {
    delay,
    attempts: 3,
    backoff: { type: "fixed", delay: 10 * 60 * 1000 },
    jobId: `emergency-${shipmentId}`,
  });
}

export function enqueueScheduledReminder(shipmentId: string, runAt: number) {
  const delay = Math.max(0, runAt - Date.now());
  return matchingQueue.add(MATCHING_QUEUE_NAMES.SCHEDULED_REMINDER, { shipmentId }, {
    delay,
    jobId: `reminder-24h-${shipmentId}`,
  });
}

export function enqueueScheduleOverdueCheck() {
  return matchingQueue.add(MATCHING_QUEUE_NAMES.SCHEDULE_OVERDUE_CHECK, {}, {
    repeat: { every: 5 * 60 * 1000 },
    jobId: "schedule-overdue-check",
  });
}

export function enqueueSurgeDetection() {
  return matchingQueue.add(MATCHING_QUEUE_NAMES.SURGE_DETECTION, {}, { repeat: { every: 60 * 1000 }, jobId: "surge-detection" });
}

export function ensureRefundReconciliationJob() {
  return matchingQueue.add(MATCHING_QUEUE_NAMES.REFUND_RECONCILIATION, {}, {
    repeat: { every: 5 * 60 * 1000 },
    jobId: "refund-reconciliation",
  });
}

export function enqueueCancelledRecentClear() {
  return matchingQueue.add(MATCHING_QUEUE_NAMES.CANCELLED_RECENT_CLEAR, {}, { repeat: { every: 24 * 60 * 60 * 1000 }, jobId: "cancelled-recent-clear" });
}

export function startMatchingWorkers(handlers: {
  processMatchingAttempt: (data: MatchingAttemptJob) => Promise<void>;
  processWaitResponse: (data: MatchingWaitResponseJob) => Promise<void>;
  expireOffer: (data: OfferExpireJob) => Promise<void>;
  cleanupCandidates: (data: CandidateCleanupJob) => Promise<void>;
  insuranceExpiryCheck: (data: InsuranceExpiryCheckJob) => Promise<void>;
  processScheduledMatch?: (data: ScheduledMatchJob) => Promise<void>;
  processScheduledReminder?: (data: ScheduledReminderJob) => Promise<void>;
  processScheduleOverdueCheck?: (data: ScheduleOverdueCheckJob) => Promise<void>;
  processSurgeDetection?: (data: SurgeDetectionJob) => Promise<void>;
  processRefundReconciliation?: (data: RefundReconciliationJob) => Promise<void>;
  processCancelledRecentClear?: (data: CancelledRecentClearJob) => Promise<void>;
}) {
  const worker = new Worker(
    "matching",
    async (job: Job) => {
      switch (job.name) {
        case MATCHING_QUEUE_NAMES.MATCHING_ATTEMPT:
          await handlers.processMatchingAttempt(job.data as MatchingAttemptJob);
          return;
        case MATCHING_QUEUE_NAMES.MATCHING_WAIT_RESPONSE:
          await handlers.processWaitResponse(job.data as MatchingWaitResponseJob);
          return;
        case MATCHING_QUEUE_NAMES.OFFER_EXPIRE:
          await handlers.expireOffer(job.data as OfferExpireJob);
          return;
        case MATCHING_QUEUE_NAMES.CANDIDATE_CLEANUP:
          await handlers.cleanupCandidates(job.data as CandidateCleanupJob);
          return;
        case MATCHING_QUEUE_NAMES.INSURANCE_EXPIRY_CHECK:
          await handlers.insuranceExpiryCheck(job.data as InsuranceExpiryCheckJob);
          return;
        case MATCHING_QUEUE_NAMES.SCHEDULED_MATCH:
          if (handlers.processScheduledMatch) await handlers.processScheduledMatch(job.data as ScheduledMatchJob);
          return;
        case MATCHING_QUEUE_NAMES.SCHEDULE_OVERDUE_CHECK:
          if (handlers.processScheduleOverdueCheck) await handlers.processScheduleOverdueCheck(job.data as ScheduleOverdueCheckJob);
          return;
        case MATCHING_QUEUE_NAMES.SCHEDULED_REMINDER:
          if (handlers.processScheduledReminder) await handlers.processScheduledReminder(job.data as ScheduledReminderJob);
          return;
        case MATCHING_QUEUE_NAMES.SURGE_DETECTION:
          if (handlers.processSurgeDetection) await handlers.processSurgeDetection(job.data as SurgeDetectionJob);
          return;
        case MATCHING_QUEUE_NAMES.REFUND_RECONCILIATION:
          if (handlers.processRefundReconciliation) await handlers.processRefundReconciliation(job.data as RefundReconciliationJob);
          return;
        case MATCHING_QUEUE_NAMES.CANCELLED_RECENT_CLEAR:
          if (handlers.processCancelledRecentClear) await handlers.processCancelledRecentClear(job.data as CancelledRecentClearJob);
          return;
        default:
          logger.warn({ name: job.name }, "Unknown matching job");
      }
    },
    { ...sharedOptions, concurrency: 10 },
  );

  worker.on("failed", (job: Job | undefined, error: Error, previousState: string) => {
    logger.error({ error, jobId: job?.id, name: job?.name, attemptsMade: job?.attemptsMade }, "Job failed");
  });

  worker.on("error", (error: Error) => {
    logger.error({ error }, "BullMQ worker error");
  });

  logger.info({ queueName: "matching" }, "Matching workers started");
  return worker;
}
