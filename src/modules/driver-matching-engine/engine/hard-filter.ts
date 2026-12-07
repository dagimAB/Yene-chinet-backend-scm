import prisma from "../../../config/prisma";
import logger from "../../../config/logger";
import { geolocationService } from "../services/geo";
import { calculateDistanceKilometers } from "../utils/geo";
import type { HardFilterParameters, FilteredDriver } from "../types/matching.types";
import { LOCATION_STALE_THRESHOLD_MILLISECONDS } from "../config/scoring.config";
import type { VehicleType } from "@prisma/client";

export class HardFilterEngine {
  private async _fetchEligibleDrivers(
    eligibleDriverIds: string[],
    cargoWeightKilograms: number,
    cargoVolumeM3: number,
    requiredVehicleType: VehicleType | undefined,
    requiredVehicleCategoryId: string | undefined,
    shipmentId?: string,
  ): Promise<any[]> {
    const activeTrips = await prisma.trip.findMany({
      where: {
        assignedDriverUserId: { in: eligibleDriverIds },
        status: { in: ["assigned", "driver_arriving", "cargo_picked", "in_transit"] },
      },
      select: { assignedDriverUserId: true },
    });

    const busyDriverIds = new Set(activeTrips.map((t: { assignedDriverUserId: string }) => t.assignedDriverUserId));
    const nonBusyDriverIds = eligibleDriverIds.filter(id => !busyDriverIds.has(id));

    if (nonBusyDriverIds.length === 0) return [];

    const activeVehicleFilter: any = { status: "active" };
    const vehicleConditions: any[] = [];
    if (cargoWeightKilograms > 0) {
      vehicleConditions.push({ capacityKg: { gte: cargoWeightKilograms } });
    }
    if (cargoVolumeM3 > 0) {
      // Vehicles that have not declared a volumetric capacity are not excluded;
      // legacy registrations only captured weight.
      vehicleConditions.push({
        OR: [{ capacityM3: { gte: cargoVolumeM3 } }, { capacityM3: null }],
      });
    }
    if (requiredVehicleType) {
      vehicleConditions.push({ vehicleType: requiredVehicleType });
    }
    if (requiredVehicleCategoryId) {
      // Legacy vehicles registered before the pricing catalog have no category
      // id. Their legacy vehicleType is still authoritative, so do not drop
      // them from auto-matching when the type already matches.
      vehicleConditions.push({
        OR: [
          { vehicleCategoryId: requiredVehicleCategoryId },
          { vehicleCategoryId: null },
        ],
      });
    }
    if (vehicleConditions.length > 0) {
      activeVehicleFilter.AND = vehicleConditions;
    }

    const drivers = await prisma.driverProfile.findMany({
      where: {
        userId: { in: nonBusyDriverIds },
        onlineStatus: true,
        approvalStatus: "verified",
        isEligibleForMatching: true,
        activeDispute: false,
        OR: [
          { insuranceExpiry: null },
          { insuranceExpiry: { gte: new Date() } },
        ],
        activeVehicle: { is: activeVehicleFilter },
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            fcmTokens: {
              select: { token: true },
              orderBy: { updatedAt: "desc" },
              take: 1,
            },
          },
        },
        activeVehicle: {
          select: {
            id: true,
            plateNumber: true,
            model: true,
            year: true,
            vehicleType: true,
            vehicleCategoryId: true,
            capacityKg: true,
            capacityM3: true,
          },
        },
        routeHistory: { select: { originZone: true, destinationZone: true } },
      },
    });

    logger.info(
      {
        shipmentId,
        eligibleDriverIds: eligibleDriverIds.length,
        nonBusyDriverIds: nonBusyDriverIds.length,
        matchedDriverCount: drivers.length,
        legacyCategoryFallback: Boolean(requiredVehicleCategoryId),
        legacyCategoryMatchCount: requiredVehicleCategoryId
          ? drivers.filter((driver: any) => !driver.activeVehicle?.vehicleCategoryId).length
          : 0,
        cargoWeightKilograms,
        cargoVolumeM3,
        requiredVehicleType,
        requiredVehicleCategoryId,
      },
      "Auto-match hard filter candidate counts",
    );

    return drivers;
  }

  async execute(parameters: HardFilterParameters): Promise<FilteredDriver[]> {
    const { shipmentId, pickupLatitude, pickupLongitude, searchRadiusKilometers, cargoWeightKilograms, cargoVolumeM3 = 0, excludeDriverIds, isLastResort } = parameters;
    const requiredVehicleType = parameters.requiredVehicleType;
    const requiredVehicleCategoryId = parameters.requiredVehicleCategoryId;

    let nearbyDrivers: any[] = [];
    let drivers: any[] = [];
    const excludeIds = [...excludeDriverIds, ...(parameters.excludeShipmentDriverIds ?? [])];

    if (isLastResort) {
      const allEligible = await prisma.driverProfile.findMany({
        where: {
          onlineStatus: true,
          approvalStatus: "verified",
          isEligibleForMatching: true,
          activeDispute: false,
          activeVehicleId: { not: null },
          OR: [
            { insuranceExpiry: null },
            { insuranceExpiry: { gte: new Date() } },
          ],
          activeVehicle: { is: { status: "active" } },
        },
        select: { userId: true },
      });

      const eligibleDriverIds = (allEligible as Array<{ userId: string }>)
        .map((d: { userId: string }) => d.userId)
        .filter((id: string) => !excludeIds.includes(id));

      if (eligibleDriverIds.length > 0) {
        drivers = await this._fetchEligibleDrivers(
          eligibleDriverIds,
          cargoWeightKilograms,
          cargoVolumeM3,
          requiredVehicleType,
          requiredVehicleCategoryId,
          shipmentId,
        );
      }
    } else {
      // 1. Query Redis GEO index to get nearby driver user IDs first
      nearbyDrivers = await geolocationService.getDriversInRadius(
        pickupLatitude,
        pickupLongitude,
        searchRadiusKilometers,
      );

      if (nearbyDrivers.length > 0) {
        const driverIds = nearbyDrivers.map(d => d.member);
        const eligibleDriverIds = driverIds.filter(id => !excludeIds.includes(id));

        if (eligibleDriverIds.length > 0) {
          drivers = await this._fetchEligibleDrivers(
            eligibleDriverIds,
            cargoWeightKilograms,
            cargoVolumeM3,
            requiredVehicleType,
            requiredVehicleCategoryId,
            shipmentId,
          );
        }
      }
    }

    logger.info(
      {
        shipmentId,
        isLastResort: Boolean(isLastResort),
        nearbyDriverCount: nearbyDrivers.length,
        driverCount: drivers.length,
        searchRadiusKilometers,
      },
      "Auto-match hard filter search source",
    );

    if (drivers.length === 0) {
      return [];
    }

    const filteredCandidates: FilteredDriver[] = [];
    const nearbyDriverMap = new Map(
      nearbyDrivers.map(d => [d.member, { distance: d.distance, coordinates: d.coordinates }])
    );

    for (const driverRecord of drivers as any[]) {
      // TODO: Restore strict GPS staleness check once driver app sends location data
      const freshLocationSnapshot = await geolocationService.getFreshLocation(driverRecord.userId);

      const locationData = nearbyDriverMap.get(driverRecord.userId);
      const distanceKilometers = locationData
        ? locationData.distance
        : freshLocationSnapshot
          ? calculateDistanceKilometers(
              pickupLatitude, pickupLongitude,
              freshLocationSnapshot.latitude, freshLocationSnapshot.longitude,
            )
          : 0;

      const vehicle = driverRecord.activeVehicle;
      const vehicleAge = vehicle?.year ? new Date().getFullYear() - vehicle.year : 5;

      const routeKeys = driverRecord.routeHistory?.map(
        (rh: any) => `${rh.originZone}:${rh.destinationZone}`
      ) ?? [];

      filteredCandidates.push({
        driverId: driverRecord.userId,
        userId: driverRecord.userId,
        distanceKilometers,
        averageRating: driverRecord.ratingAvg ?? 0,
        totalTripsCompleted: driverRecord.completedTrips,
        successfulTrips: driverRecord.completedTrips,
        cancelledTripsByDriver: driverRecord.cancelledTrips,
        jobsAccepted: driverRecord.acceptedJobs,
        jobsOffered: driverRecord.totalOfferedJobs,
        cancelledRecently: driverRecord.cancelledRecently,
        vehicleAgeYears: vehicleAge,
        routeHistory: routeKeys,
        currentRouteKey: undefined,
        phoneNumber: driverRecord.user?.phone ?? "",
        firebaseCloudMessagingToken: (driverRecord.user?.fcmTokens?.[0] as any)?.token ?? "",
        vehicleLicensePlate: vehicle?.plateNumber ?? "",
        vehicleModelName: vehicle?.model ?? "",
        driverDisplayName: driverRecord.user?.fullName ?? "",
        vehicleType: vehicle?.vehicleType ?? "PICKUP",
        vehicleCapacityKilograms: vehicle?.capacityKg ?? 0,
        isOnline: driverRecord.onlineStatus ?? false,
        isNewDriver: driverRecord.completedTrips < 10,
        latitude: freshLocationSnapshot?.latitude ?? 0,
        longitude: freshLocationSnapshot?.longitude ?? 0,
        hourlyJobCount: 0,
        lastJobAcceptedAt: driverRecord.cancelledRecentlyAt ? driverRecord.cancelledRecentlyAt.getTime() : null,
      });
    }

    return filteredCandidates;
  }
}

export const hardFilterEngine = new HardFilterEngine();
