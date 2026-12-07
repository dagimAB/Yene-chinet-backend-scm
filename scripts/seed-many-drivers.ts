import prisma from '../src/config/prisma';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { geolocationService } from '../src/modules/driver-matching-engine';

// Creates known-password test accounts — must never touch a production database.
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run seed script with NODE_ENV=production');
  process.exit(1);
}

export async function seedManyDrivers() {
  const passwordHash = await bcrypt.hash('password123', 10);

  const pickupLat = 8.9806;
  const pickupLng = 38.7578;

  for (let i = 1; i <= 20; i++) {
    const phone = `+2519120000${i.toString().padStart(2, '0')}`;
    const fullName = `Test Driver ${i}`;

    let user = await prisma.user.findUnique({
      where: { phone },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          role: 'driver',
          fullName,
          phone,
          passwordHash,
          status: 'verified',
        },
      });
    } else {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { status: 'verified', role: 'driver' },
      });
    }

    let vehicle = await prisma.vehicle.findFirst({
      where: { ownerUserId: user.id },
    });

    if (!vehicle) {
      vehicle = await prisma.vehicle.create({
        data: {
          ownerUserId: user.id,
          plateNumber: `PLAT-${i}-${Math.floor(Math.random() * 1000)}`,
          vehicleType: i % 2 === 0 ? 'TRUCK' : 'VAN',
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

    await prisma.driverProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        approvalStatus: 'verified',
        onlineStatus: true,
        activeVehicleId: vehicle.id,
        ratingAvg: 4.5,
        ratingCount: 10,
      },
      update: {
        approvalStatus: 'verified',
        onlineStatus: true,
        activeVehicleId: vehicle.id,
      },
    });

    const offsetLat = (Math.random() - 0.5) * 0.05;
    const offsetLng = (Math.random() - 0.5) * 0.05;

    await geolocationService.setLatestLocation(user.id, {
      latitude: pickupLat + offsetLat,
      longitude: pickupLng + offsetLng,
      timestamp: Date.now(),
    });
  }

  console.log('Successfully seeded 20 test drivers with nearby GPS.');
}

if (require.main === module) {
  seedManyDrivers()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
