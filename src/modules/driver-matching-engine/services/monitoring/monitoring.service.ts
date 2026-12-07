import logger from "../../../../config/logger";
import { MATCHING_SLA_MILLISECONDS } from "../../config/scoring.config";
import type { MatchOutcome } from "../../types/events.types";

interface MatchTimer {
  startTime: number;
  shipmentId: string;
}

const activeTimers = new Map<string, MatchTimer>();
let matchCounter = 0;

export class MonitoringService {
  startMatchTimer(shipmentId: string): void {
    const timer: MatchTimer = { startTime: Date.now(), shipmentId };
    activeTimers.set(shipmentId, timer);
    matchCounter++;
    logger.info({ shipmentId, matchNumber: matchCounter }, "Match timer started");
  }

  getElapsedMilliseconds(shipmentId: string): number {
    const timer = activeTimers.get(shipmentId);
    if (!timer) return 0;
    return Date.now() - timer.startTime;
  }

  stopMatchTimer(shipmentId: string): void {
    activeTimers.delete(shipmentId);
  }

  recordMatchOutcome(
    shipmentId: string,
    outcome: MatchOutcome,
    metadata?: Record<string, unknown>,
  ): void {
    const elapsedMilliseconds = this.getElapsedMilliseconds(shipmentId);
    logger.info(
      { shipmentId, outcome, elapsedMilliseconds, slaBreach: elapsedMilliseconds > MATCHING_SLA_MILLISECONDS, ...metadata },
      "Match outcome",
    );

    if (elapsedMilliseconds > MATCHING_SLA_MILLISECONDS) {
      logger.warn({ shipmentId, elapsedMilliseconds }, "SLA breach — exceeded 3 minutes");
    }
    this.stopMatchTimer(shipmentId);
  }

  flagForReview(shipmentId: string, reason: string): void {
    logger.error({ shipmentId, reason, severity: "high" }, "Flagged for operations review");
  }

  trackMetric(name: string, value: number, tags?: Record<string, string>): void {
    logger.info({ metric: name, value, tags }, "Metric");
  }

  getActiveMatchCount(): number {
    return activeTimers.size;
  }

  getTotalMatchCount(): number {
    return matchCounter;
  }
}

export const monitoringService = new MonitoringService();
