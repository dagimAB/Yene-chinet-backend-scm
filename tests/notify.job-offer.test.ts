jest.mock("../src/config/prisma", () => ({
  __esModule: true,
  default: {
    user: {
      findMany: jest.fn(),
    },
  },
}));

jest.mock("../src/services/fcm.service", () => ({
  __esModule: true,
  sendToDevice: jest.fn(),
  sendToUser: jest.fn(),
}));

jest.mock("../src/modules/driver-matching-engine/sockets/matching.socket", () => ({
  __esModule: true,
  socketEmitters: {
    offerNew: jest.fn(),
  },
}));

jest.mock("../src/modules/driver-matching-engine/queue/redis", () => ({
  __esModule: true,
  getRedisClient: jest.fn(() => ({})),
}));

import prisma from "../src/config/prisma";
import * as fcmService from "../src/services/fcm.service";
import { notificationService } from "../src/modules/driver-matching-engine/services/notification/notification.service";
import type {
  DriverNotificationPayload,
  ShipmentNotificationSummary,
} from "../src/modules/driver-matching-engine/types";

const userId = "11111111-1111-4111-8111-111111111111";
const driverId = "11111111-1111-4111-8111-111111111111";

const driver: DriverNotificationPayload = {
  driverId,
  userId,
  firebaseCloudMessagingToken: "stale-token",
  phoneNumber: "+251911111111",
  score: 0.9,
  distanceToPickupKilometers: 2.4,
  estimatedTravelTimeSeconds: 300,
};

const shipment: ShipmentNotificationSummary = {
  shipmentId: "22222222-2222-4222-8222-222222222222",
  pickupLocation: { latitude: 9.0, longitude: 38.7 },
  destinationLocation: { latitude: 9.1, longitude: 38.8 },
  cargoWeightKilograms: 1000,
  cargoType: "Sand",
  estimatedPriceEthiopianBirr: 5000,
  pickupZone: "Bole",
  destinationZone: "Piassa",
};

const findManyMock = prisma.user.findMany as unknown as jest.Mock;
const sendToUserMock = fcmService.sendToUser as unknown as jest.Mock;
const sendToDeviceMock = fcmService.sendToDevice as unknown as jest.Mock;

describe("New job offer notification delivery", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    findManyMock.mockResolvedValue([{ id: userId }]);
    sendToUserMock.mockResolvedValue(1);
  });

  it("sends to all user tokens instead of the pre-fetched single token", async () => {
    const results = await notificationService.notifyDrivers([driver], shipment);

    expect(sendToUserMock).toHaveBeenCalledWith(
      userId,
      "New Job Offer",
      "Sand from Bole to Piassa",
      expect.objectContaining({
        shipmentId: shipment.shipmentId,
        type: "new_offer",
      }),
      { highPriority: true },
    );
    expect(sendToDeviceMock).not.toHaveBeenCalled();
    expect(results[0].firebaseCloudMessagingDelivered).toBe(true);
  });

  it("uses the SMS fallback only when no device is reached", async () => {
    sendToUserMock.mockResolvedValue(0);
    const smsSpy = jest
      .spyOn(notificationService, "shortMessageServiceFallback")
      .mockResolvedValue(undefined);

    const results = await notificationService.notifyDrivers([driver], shipment);

    expect(smsSpy).toHaveBeenCalledWith(driver.phoneNumber, shipment);
    expect(results[0].shortMessageServiceFallbackUsed).toBe(true);
    smsSpy.mockRestore();
  });

  it("skips push for drivers who disabled notifications", async () => {
    findManyMock.mockResolvedValue([]);

    const results = await notificationService.notifyDrivers([driver], shipment);

    expect(sendToUserMock).not.toHaveBeenCalled();
    expect(results[0].error).toBe("notifications_disabled");
  });
});
