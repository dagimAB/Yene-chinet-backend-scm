import logger from "../../../../config/logger";
import type { EscrowStatus } from "../../types/matching.types";
import prisma from "../../../../config/prisma";

export class EscrowService {
  async verifyHold(shipmentId: string): Promise<EscrowStatus> {
    try {
      logger.info({ shipmentId }, "Verifying escrow hold");
      const payment = await prisma.payment.findFirst({
        where: { freightRequestId: shipmentId, status: "paid" },
      });
      if (payment) {
        return { active: true, requiresEscrow: false, amountInEthiopianBirr: payment.amount };
      }
      // No paid hold yet. Cash/COD shipments never record an up-front payment, so a
      // shipment without any payment is allowed to match. Only an agreed-but-unpaid
      // online payment is treated as a hard escrow requirement.
      const agreedPayment = await prisma.payment.findFirst({
        where: {
          freightRequestId: shipmentId,
          status: { not: "paid" },
          method: { not: "cash" },
        },
      });
      return {
        active: false,
        requiresEscrow: agreedPayment != null,
        amountInEthiopianBirr: agreedPayment?.amount ?? 0,
      };
    } catch (error) {
      logger.error({ error, shipmentId }, "Escrow verification failed");
      return { active: false, requiresEscrow: false, amountInEthiopianBirr: 0 };
    }
  }

  async releaseHold(shipmentId: string): Promise<void> {
    logger.info({ shipmentId }, "Releasing escrow hold");
  }

  async createHold(shipmentId: string, customerId: string, amountInEthiopianBirr: number): Promise<EscrowStatus> {
    logger.info({ shipmentId, customerId, amountInEthiopianBirr }, "Creating escrow hold");
    return { active: true, requiresEscrow: false, amountInEthiopianBirr };
  }
}

export const escrowService = new EscrowService();
