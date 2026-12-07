import prisma from "../src/config/prisma";
import { customerConfirmReceipt } from "../src/services/shipment.service";

jest.mock("../src/services/pdf.service", () => ({
  __esModule: true,
  generateShipmentContract: jest
    .fn()
    .mockResolvedValue("https://test.local/contract.pdf"),
  default: { generateShipmentContract: jest.fn() },
}));

jest.mock("../src/services/notification.service", () => ({
  __esModule: true,
  createNotification: jest.fn().mockResolvedValue(undefined),
}));

jest.setTimeout(60000);

const shipmentIds: string[] = [];
const vehicleIds: string[] = [];
const locationIds: string[] = [];

let sequence = 0;
const unique = () => `${Date.now()}_${sequence++}_${Math.floor(Math.random() * 10000)}`;

async function createDeliveredShipment() {
  const suffix = unique();

  const pickup = await prisma.location.create({
    data: {
      addressLine1: "Bole",
      city: "Addis Ababa",
      country: "Ethiopia",
      latitude: 9.0012,
      longitude: 38.7845,
    },
  });
  const dropoff = await prisma.location.create({
    data: {
      addressLine1: "Piassa",
      city: "Addis Ababa",
      country: "Ethiopia",
      latitude: 9.034,
      longitude: 38.746,
    },
  });
  locationIds.push(pickup.id, dropoff.id);

  const customer = await prisma.user.create({
    data: {
      role: "customer",
      fullName: `Confirm Test Customer ${suffix}`,
      email: `confirm_customer_${suffix}@yenechinet.com`,
      phone: `+2519${Math.floor(10000000 + Math.random() * 89999999)}`,
      passwordHash: "not-used-in-tests",
      status: "verified",
    },
  });

  const driver = await prisma.user.create({
    data: {
      role: "driver",
      fullName: `Confirm Test Driver ${suffix}`,
      email: `confirm_driver_${suffix}@yenechinet.com`,
      phone: `+2519${Math.floor(10000000 + Math.random() * 89999999)}`,
      passwordHash: "not-used-in-tests",
      status: "verified",
      driverProfile: {
        create: {
          nationalIdNumber: `NID_${suffix}`,
          licenseNumber: `DL_${suffix}`,
          approvalStatus: "verified",
          ratingAvg: 4.9,
        },
      },
    },
    include: { driverProfile: true },
  });

  const vehicle = await prisma.vehicle.create({
    data: {
      plateNumber: `AA_${suffix}`,
      vin: `VIN_${suffix}`,
      vehicleType: "MEDIUM_TRUCK",
      brand: "Isuzu",
      model: "NPR",
      year: 2022,
      capacityKg: 3500,
      capacityM3: 15,
      status: "active",
      ownerUserId: driver.id,
    },
  });
  vehicleIds.push(vehicle.id);

  const shipment = await prisma.freightRequest.create({
    data: {
      requestNo: `REQ_${suffix}`,
      customerUserId: customer.id,
      pickupLocationId: pickup.id,
      dropoffLocationId: dropoff.id,
      cargoType: "general",
      weightKg: 1000,
      volumeM3: 5,
      estimatedPrice: 0,
      totalPrice: 0,
      currency: "ETB",
      status: "delivered",
      scheduleType: "instant",
    },
  });
  shipmentIds.push(shipment.id);

  await prisma.trip.create({
    data: {
      freightRequestId: shipment.id,
      assignedDriverUserId: driver.id,
      assignedVehicleId: vehicle.id,
      status: "delivered",
      completedAt: new Date(),
      deliveryConfirmedAt: new Date(),
    },
  });

  return { customer, driver, shipment };
}

describe("Customer confirm receipt", () => {
  afterAll(async () => {
    await prisma.trip.deleteMany({
      where: { freightRequestId: { in: shipmentIds } },
    });
    await prisma.freightRequest.deleteMany({ where: { id: { in: shipmentIds } } });
    await prisma.vehicle.deleteMany({ where: { id: { in: vehicleIds } } });
    await prisma.location.deleteMany({ where: { id: { in: locationIds } } });
    await prisma.$disconnect();
  });

  it("confirms a delivered shipment without writing the invalid 'completed' DB status", async () => {
    const { customer, shipment } = await createDeliveredShipment();

    const view = await customerConfirmReceipt(customer.id, shipment.id);

    const stored = await prisma.freightRequest.findUnique({
      where: { id: shipment.id },
      select: { status: true, customerConfirmedAt: true, contractPdfUrl: true },
    });

    expect(view.status).toBe("completed");
    expect(view.customerConfirmedAt).not.toBeNull();
    expect(stored?.status).toBe("delivered");
    expect(stored?.customerConfirmedAt).not.toBeNull();
    expect(stored?.contractPdfUrl).toBe("https://test.local/contract.pdf");
  });

  it("is idempotent and rejects a second confirmation", async () => {
    const { customer, shipment } = await createDeliveredShipment();

    await customerConfirmReceipt(customer.id, shipment.id);

    await expect(
      customerConfirmReceipt(customer.id, shipment.id),
    ).rejects.toMatchObject({ statusCode: 400 });

    const stored = await prisma.freightRequest.findUnique({
      where: { id: shipment.id },
      select: { status: true, customerConfirmedAt: true },
    });

    expect(stored?.status).toBe("delivered");
    expect(stored?.customerConfirmedAt).not.toBeNull();
  });

  it("rejects confirmation before the shipment is delivered", async () => {
    const { customer, shipment } = await createDeliveredShipment();
    await prisma.freightRequest.update({
      where: { id: shipment.id },
      data: { status: "in_transit" },
    });

    await expect(
      customerConfirmReceipt(customer.id, shipment.id),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
