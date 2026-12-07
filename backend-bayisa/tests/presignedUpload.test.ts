import request from "supertest";
import app from "../src/app";
import { createTestDriver, createTestCustomer } from "./test-helpers";

jest.mock("../src/services/storage/s3.service", () => ({
  generateUploadUrl: jest.fn().mockResolvedValue({
    uploadUrl: "https://proj.supabase.co/storage/v1/s3/bkt/key?X-Amz-Signature=deadbeef",
    publicUrl: "https://proj.supabase.co/storage/v1/object/public/bkt/key",
  }),
  uploadBuffer: jest.fn(),
  presignGetObject: jest.fn(),
}));

const { generateUploadUrl: signUpload } = jest.requireMock(
  "../src/services/storage/s3.service",
) as { generateUploadUrl: jest.Mock };

describe("Presigned photo upload URL hardening", () => {
  let driverToken: string;
  let customerToken: string;

  const mint = (body: unknown, token = driverToken) =>
    request(app)
      .post("/api/v1/trips/photos/upload-url")
      .set("Authorization", `Bearer ${token}`)
      .send(body as object);

  const keyFrom = (callIndex = 0) =>
    (signUpload.mock.calls[callIndex]?.[1] as string) ?? "";

  beforeAll(async () => {
    driverToken = (await createTestDriver()).token;
    customerToken = (await createTestCustomer()).token;
  });

  beforeEach(() => {
    signUpload.mockClear();
    signUpload.mockResolvedValue({
      uploadUrl: "https://proj.supabase.co/storage/v1/s3/bkt/key?X-Amz-Signature=deadbeef",
      publicUrl: "https://proj.supabase.co/storage/v1/object/public/bkt/key",
    });
  });

  it("requires authentication", async () => {
    await request(app)
      .post("/api/v1/trips/photos/upload-url")
      .send({ fileName: "a.jpg", contentType: "image/jpeg" })
      .expect(401);
  });

  it("rejects roles that are not driver or admin", async () => {
    await mint({ fileName: "a.jpg", contentType: "image/jpeg" }, customerToken).expect(403);
    expect(signUpload).not.toHaveBeenCalled();
  });

  it("scopes the object key to the authenticated uploader", async () => {
    const drv = await createTestDriver();
    await mint({ fileName: "photo.jpg", contentType: "image/jpeg" }, drv.token).expect(200);

    const key = keyFrom();
    expect(key).toContain(`trip-photos/${drv.user.id}/`);

    // A second account must not be able to land inside this key prefix.
    const other = await createTestDriver();
    expect(key).not.toContain(`trip-photos/${other.user.id}/`);
  });

  it("issues a different key for every upload to prevent overwrite", async () => {
    const body = { fileName: "photo.jpg", contentType: "image/jpeg" };

    await mint(body).expect(200);
    await mint(body).expect(200);

    expect(keyFrom(0)).not.toBe(keyFrom(1));
  });

  it("derives the extension from the declared content type, not the filename", async () => {
    await mint({ fileName: "evil.html", contentType: "image/png" }).expect(200);
    expect(keyFrom()).toMatch(/\.png$/);

    await mint({ fileName: "x.svg", contentType: "image/jpeg" }).expect(200);
    expect(keyFrom(1)).toMatch(/\.jpg$/);
  });

  it("strips path traversal and shell metacharacters from the filename", async () => {
    await mint({
      fileName: "../../etc/passwd/../../a b;c.png",
      contentType: "image/png",
    }).expect(200);

    const key = keyFrom();
    expect(key).not.toContain("..");
    expect(key).not.toContain(";");
    expect(key).not.toContain(" ");
    expect(key.split("/")).toHaveLength(3);
  });

  it("caps the upload with a signable content-length and short expiry", async () => {
    await mint({ fileName: "a.jpg", contentType: "image/jpeg" }).expect(200);

    const [, , contentType, expiresIn, maxBytes] = signUpload.mock.calls[0];
    expect(contentType).toBe("image/jpeg");
    expect(expiresIn).toBeLessThanOrEqual(900);
    expect(maxBytes).toBeGreaterThan(0);
    expect(maxBytes).toBeLessThanOrEqual(5 * 1024 * 1024);
  });

  it("normalizes content type case instead of rejecting valid input", async () => {
    await mint({ fileName: "a.JPG", contentType: "IMAGE/JPEG" }).expect(200);
    expect(signUpload.mock.calls[0][2]).toBe("image/jpeg");
  });

  it.each([
    ["image/svg+xml", "SVG can carry script"],
    ["text/html", "HTML is executable"],
    ["application/pdf", "not an image"],
    ["image/jpg", "non-standard alias"],
  ])("rejects %s (%s)", async (contentType) => {
    await mint({ fileName: "a.bin", contentType }).expect(400);
    expect(signUpload).not.toHaveBeenCalled();
  });

  it("throttles URL minting per account", async () => {
    const drv = await createTestDriver();

    let allowed = 0;
    let limited = 0;
    for (let i = 0; i < 40; i++) {
      const res = await request(app)
        .post("/api/v1/trips/photos/upload-url")
        .set("Authorization", `Bearer ${drv.token}`)
        .send({ fileName: `a${i}.jpg`, contentType: "image/jpeg" });
      if (res.status === 200) allowed++;
      else if (res.status === 429) limited++;
    }

    expect(allowed).toBeGreaterThan(0);
    expect(allowed).toBeLessThanOrEqual(30);
    expect(limited).toBeGreaterThan(0);
  });
});