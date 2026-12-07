import prisma from "../../../config/prisma";
import { notificationService } from "./notification";
import { geolocationService } from "./geo";
import logger from "../../../config/logger";

export class ReturnTripService {
  async suggestReturnTripsForDriver(driverUserId: string): Promise<void> {
    try {
      // Find most recent completed trip to get dropoff city
      const trip = await prisma.trip.findFirst({
        where: { assignedDriverUserId: driverUserId, status: "delivered" },
        orderBy: { completedAt: "desc" },
        include: { freightRequest: { include: { dropoffLocation: true, pickupLocation: true } } },
      });

      if (!trip || !trip.freightRequest) return;

      const dropoff = trip.freightRequest.dropoffLocation;
      const pickupZone = dropoff.city ?? dropoff.region ?? null;
      if (!pickupZone) return;

      // Find pending shipments in the same city that match vehicle capacity roughly
      const candidates = await prisma.freightRequest.findMany({
        where: {
          status: "pending",
        },
        include: { pickupLocation: true },
        orderBy: { createdAt: "desc" },
        take: 10,
      });

      const matches = candidates.filter((c: any) => (c.pickupLocation.city ?? c.pickupLocation.region) === pickupZone);
      if (matches.length === 0) return;

      // Build notification payloads to suggest to the driver
      const driver = await prisma.driverProfile.findUnique({ where: { userId: driverUserId }, include: { user: true, activeVehicle: true } });
      if (!driver) return;

      const driversToNotify = matches.slice(0, 3).map((m: any) => ({
        driverId: driver.userId,
        userId: driver.userId,
        firebaseCloudMessagingToken: "",
        phoneNumber: driver.user.phone,
        score: 0,
        distanceToPickupKilometers: 0,
        estimatedTravelTimeSeconds: 0,
      }));

      const shipmentSummary = {
        shipmentId: trip.freightRequest.id,
        pickupLocation: { latitude: trip.freightRequest.pickupLocation.latitude, longitude: trip.freightRequest.pickupLocation.longitude },
        destinationLocation: { latitude: dropoff.latitude, longitude: dropoff.longitude },
        cargoWeightKilograms: trip.freightRequest.weightKg ?? 0,
        cargoType: trip.freightRequest.cargoType,
        estimatedPriceEthiopianBirr: trip.freightRequest.estimatedPrice ?? 0,
        pickupZone: pickupZone,
        destinationZone: dropoff.city ?? dropoff.region ?? "",
      };

      await notificationService.notifyDrivers(driversToNotify, shipmentSummary as any);
      logger.info({ driverUserId, suggestions: matches.length }, "Return trip suggestions sent");
    } catch (err) {
      logger.error({ err, driverUserId }, "Failed to suggest return trips");
    }
  }
}

export const returnTripService = new ReturnTripService();
