import prisma from "../src/config/prisma";

type RepairMode = "forward-fix" | "reset";

const args = process.argv.slice(2);
const shipmentId = args.find((arg) => !arg.startsWith("--"));
const modeArg = args.find((arg) => arg.startsWith("--mode="))?.split("=")[1];
const mode: RepairMode = modeArg === "reset" ? "reset" : "forward-fix";

if (!shipmentId) {
  console.error(
    "Usage: npx ts-node scripts/repair-stuck-assignment.ts <shipmentId> [--mode=forward-fix|reset]",
  );
  process.exit(1);
}

if (process.env.NODE_ENV === "production" && !args.includes("--allow-production")) {
  console.error("Refusing to run against production unless --allow-production is passed.");
  process.exit(1);
}

function money(value: number | null | undefined): string {
  return typeof value === "number" ? value.toFixed(2) : "null";
}

async function main() {
  const fr = await prisma.freightRequest.findUnique({
    where: { id: shipmentId! },
    select: {
      id: true,
      status: true,
      lockedPrice: true,
      lockedAt: true,
      totalPrice: true,
      estimatedPrice: true,
      scheduleType: true,
    },
  });

  if (!fr) {
    console.error(`Shipment not found: ${shipmentId}`);
    process.exit(1);
  }

  const trip = await prisma.trip.findUnique({
    where: { freightRequestId: shipmentId! },
    select: {
      id: true,
      status: true,
      assignedDriverUserId: true,
      assignedVehicleId: true,
    },
  });

  const offers: Array<{
    id: string;
    driverUserId: string;
    status: string;
    offeredPrice: number | null;
    expiresAt: Date | null;
  }> = await prisma.driverOffer.findMany({
    where: { freightRequestId: shipmentId! },
    select: {
      id: true,
      driverUserId: true,
      status: true,
      offeredPrice: true,
      expiresAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  console.log(JSON.stringify({ mode, shipment: fr, trip, offers }, null, 2));

  if (mode === "forward-fix") {
    if (!trip) {
      console.log("No trip found; nothing to forward-fix.");
      return;
    }

    const driverOffer = offers.find(
      (offer) => offer.driverUserId === trip.assignedDriverUserId,
    );
    const price = driverOffer?.offeredPrice ?? fr.totalPrice ?? fr.estimatedPrice ?? 0;

    await prisma.$transaction(async (tx: any) => {
      if (fr.lockedPrice === null) {
        await tx.freightRequest.update({
          where: { id: fr.id },
          data: {
            lockedPrice: price,
            lockedAt: new Date(),
            totalPrice: price,
          },
        });
      }

      if (driverOffer && driverOffer.status !== "accepted") {
        await tx.driverOffer.update({
          where: { id: driverOffer.id },
          data: { status: "accepted", respondedAt: new Date() },
        });
        await tx.driverProfile.update({
          where: { userId: trip.assignedDriverUserId },
          data: { acceptedJobs: { increment: 1 } },
        });
      }
    });

    console.log(`Forward-fix complete. lockedPrice=${money(price)}`);
    return;
  }

  if (!trip && fr.status === "matching") {
    console.log("Shipment is already unassigned; nothing to reset.");
    return;
  }

  if (trip && ["in_transit", "delivered"].includes(trip.status)) {
    throw new Error(
      `Trip ${trip.id} is ${trip.status}; refusing to reset an in-progress or completed delivery.`,
    );
  }

  await prisma.$transaction(async (tx: any) => {
    if (trip) {
      const payment = await tx.payment.findFirst({
        where: { tripId: trip.id },
        select: { id: true },
      });
      if (payment) {
        throw new Error(
          `Trip ${trip.id} has payment ${payment.id}; reconcile the payment manually before resetting.`,
        );
      }
      await tx.trip.delete({ where: { id: trip.id } });
    }

    await tx.freightRequest.update({
      where: { id: fr.id },
      data: { status: "matching", lockedPrice: null, lockedAt: null },
    });

    if (trip) {
      const driverOffer = offers.find(
        (offer) => offer.driverUserId === trip.assignedDriverUserId,
      );
      if (driverOffer) {
        await tx.driverOffer.update({
          where: { id: driverOffer.id },
          data: {
            status: "sent",
            respondedAt: null,
            expiresAt: new Date(Date.now() + 10 * 60 * 1000),
          },
        });
      }
    }
  });

  console.log(
    "Reset complete: shipment is matching again and the driver's offer was reopened for 10 minutes.",
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
