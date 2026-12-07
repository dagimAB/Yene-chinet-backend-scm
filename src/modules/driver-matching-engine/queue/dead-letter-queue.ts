import { Queue } from "bullmq";
import config from "../../../config/config";
import logger from "../../../config/logger";
import { MATCHING_QUEUE_NAMES } from "../utils/constants";

const connection = { url: config.redisUrl };
const prefix = config.matchingQueuePrefix?.replace(/:/g, "-") ?? "yene-chinet";

const sharedOptions = { connection: connection as any, prefix };

export const matchingAttemptDeadLetterQueue = new Queue(MATCHING_QUEUE_NAMES.MATCHING_ATTEMPT_DLQ, {
  ...sharedOptions,
  defaultJobOptions: { removeOnComplete: 100, removeOnFail: 1000 },
});

export const notificationDeadLetterQueue = new Queue(MATCHING_QUEUE_NAMES.NOTIFICATION_DLQ, {
  ...sharedOptions,
  defaultJobOptions: { removeOnComplete: 100, removeOnFail: 1000 },
});

export async function sendToDeadLetterQueue(
  deadLetterQueue: Queue,
  originalJobName: string,
  originalData: unknown,
  error: Error,
  attempt: number,
): Promise<void> {
  try {
    await deadLetterQueue.add(`${originalJobName}.dlq`, {
      originalJobName,
      originalData,
      error: { message: error.message, stack: error.stack },
      failedAt: new Date().toISOString(),
      attempt,
    });
    logger.info({ originalJobName, deadLetterQueue: deadLetterQueue.name }, "Job sent to dead-letter queue");
  } catch (error) {
    logger.error({ error, originalJobName }, "Failed to send job to dead-letter queue");
  }
}
