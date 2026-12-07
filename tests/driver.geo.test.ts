import request from "supertest";
import app from "../src/app";
import { createTestDriver } from "./test-helpers";

describe("GET /api/v1/drivers/nearby (anonymous discovery markers)", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const res = await request(app)
      .get("/api/v1/drivers/nearby")
      .query({ lat: 9.03, lng: 38.74 })
      .expect(401);
    expect(res.body.success).toBe(false);
  });

  it("allows an authenticated driver to query nearby drivers", async () => {
    const drv = await createTestDriver();

    const res = await request(app)
      .get("/api/v1/drivers/nearby")
      .set("Authorization", `Bearer ${drv.token}`)
      .query({ lat: 9.03, lng: 38.74 })
      .expect(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});