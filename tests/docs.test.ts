import request from "supertest";
import app from "../src/app";

describe("Scalar API Documentation Endpoints", () => {
  it("GET / should include documentation link", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("status", "ok");
    expect(res.body).toHaveProperty("docs", "/docs");
  });

  it("GET /docs/openapi.json should return valid OpenAPI 3.1.0 specification", async () => {
    const res = await request(app).get("/docs/openapi.json");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.body).toHaveProperty("openapi", "3.1.0");
    expect(res.body.info).toHaveProperty("title", "Yene-Chinet Freight & Logistics API");
    expect(res.body).toHaveProperty("paths");
    expect(res.body).toHaveProperty("components");
  });

  it("GET /api/docs/openapi.json should also return OpenAPI specification", async () => {
    const res = await request(app).get("/api/docs/openapi.json");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.body).toHaveProperty("openapi", "3.1.0");
  });

  it("GET /docs should render Scalar API Reference HTML", async () => {
    const res = await request(app).get("/docs");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.text).toContain("Scalar");
    expect(res.text).toContain("Yene-Chinet");
  });

  it("GET /reference should render Scalar API Reference HTML", async () => {
    const res = await request(app).get("/reference");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.text).toContain("Scalar");
  });

  it("GET /api/docs should render Scalar API Reference HTML", async () => {
    const res = await request(app).get("/api/docs");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.text).toContain("Scalar");
  });
});
