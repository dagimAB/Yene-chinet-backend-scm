import prisma from '../src/config/prisma';

async function seed() {
  const driverUserId = '238cc70f-cd87-4141-923c-e665366a1134';

  await prisma.driverProfile.upsert({
    where: { userId: driverUserId },
    create: {
      userId: driverUserId,
      onlineStatus: true,
      approvalStatus: 'verified',
    },
    update: {
      onlineStatus: true,
      approvalStatus: 'verified',
    },
  });

  let vehicle = await prisma.vehicle.findFirst({
    where: { ownerUserId: driverUserId },
  });

  if (!vehicle) {
    vehicle = await prisma.vehicle.create({
      data: {
        ownerUserId: driverUserId,
        plateNumber: 'TEST-123',
        vehicleType: 'TRUCK',
        capacityKg: 5000,
        status: 'active',
      },
    });
  } else {
    vehicle = await prisma.vehicle.update({
      where: { id: vehicle.id },
      data: { status: 'active', capacityKg: 5000 },
    });
  }

  await prisma.driverProfile.update({
    where: { userId: driverUserId },
    data: { activeVehicleId: vehicle.id },
  });

  console.log('Main test driver is now verified and online.');
}

seed()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
