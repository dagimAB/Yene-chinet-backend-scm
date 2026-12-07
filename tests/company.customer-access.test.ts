jest.mock("../src/middlewares/auth", () => {
  const actual = jest.requireActual("../src/middlewares/auth");
  return {
    __esModule: true,
    ...actual,
    authenticate: (req: any, _res: any, next: any) => {
      req.user = { id: "company-user-id", role: "company" };
      next();
    },
  };
});

import request from "supertest";
import app from "../src/app";

describe("Company customer-side access", () => {
  it("passes authorization for payment and shipment creation before validation", async () => {
    const payment = await request(app)
      .post("/api/v1/payments/init")
      .send({});
    expect(payment.status).toBe(400);

    const shipment = await request(app)
      .post("/api/v1/shipments")
      .send({});
    expect(shipment.status).toBe(400);
  });

  it("keeps driver-only routes blocked for company", async () => {
    const trips = await request(app).get("/api/v1/trips/my");
    expect(trips.status).toBe(403);

    const driver = await request(app).get("/api/v1/drivers/me");
    expect(driver.status).toBe(403);
  });
});
