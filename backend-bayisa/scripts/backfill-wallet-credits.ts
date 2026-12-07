import prisma from "../src/config/prisma";

type TransactionClient = typeof prisma;

/**
 * Reconciliation helper: credits drivers for delivered trips that have a
 * `paid` Payment but no existing trip_earning credit transaction.
 *
 * Mirrors the payout logic in `processDeliveryPayment`
 * (amount = freight `estimatedPrice`; reference = payment.chapaTxRef ?? `DEL-${tripId}`).
 * Trips that have no paid Payment are intentionally NOT credited (payouts come
 * from captured funds, not from delivery alone).
 *
 * Idempotent: re-running only processes trips that have not yet been credited.
 */
async function backfill() {
  const drivers = await prisma.user.findMany({
    where: { role: "driver" },
    select: { id: true, fullName: true },
  });

  let totalCredited = 0;
  let totalSkipped = 0;

  for (const driver of drivers) {
    const trips = await prisma.trip.findMany({
      where: {
        assignedDriverUserId: driver.id,
        status: "delivered",
        freightRequest: {
          payments: { some: { status: "paid" } },
        },
      },
      select: {
        id: true,
        freightRequest: {
          select: {
            estimatedPrice: true,
            payments: {
              where: { status: "paid" },
              select: { chapaTxRef: true },
            },
          },
        },
      },
    });

    let driverCredited = 0;

    for (const trip of trips) {
      const amount = trip.freightRequest?.estimatedPrice ?? 0;

      if (amount <= 0) {
        totalSkipped += 1;
        continue;
      }

      const existingCredit = await prisma.transaction.findFirst({
        where: {
          tripId: trip.id,
          type: "credit",
          category: "trip_earning",
        },
      });

      if (existingCredit) {
        totalSkipped += 1;
        continue;
      }

      const txRef = trip.freightRequest?.payments?.[0]?.chapaTxRef ?? `DEL-${trip.id}`;

      const wallet = await prisma.$transaction(async (tx: TransactionClient) => {
        const existingWallet = await tx.walletAccount.findUnique({
          where: { userId: driver.id },
        });

        let wallet;
        if (!existingWallet) {
          wallet = await tx.walletAccount.create({
            data: {
              userId: driver.id,
              balance: amount,
              currency: "ETB",
            },
          });
        } else {
          wallet = await tx.walletAccount.update({
            where: { userId: driver.id },
            data: { balance: { increment: amount } },
          });
        }

        await tx.transaction.create({
          data: {
            walletId: wallet.id,
            tripId: trip.id,
            amount,
            type: "credit",
            category: "trip_earning",
            description: "Payment received for shipment (freight amount)",
            reference: txRef,
          },
        });

        return wallet;
      });

      driverCredited += amount;
      console.log(`Credited ${amount} ETB for trip ${trip.id}`);
    }

    if (driverCredited > 0) {
      console.log(`${driver.fullName}: credited ${driverCredited} ETB`);
    }
    totalCredited += driverCredited;
  }

  console.log(`\nBackfill complete. Credited ${totalCredited} ETB total, skipped ${totalSkipped} trips.`);
}

backfill()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
