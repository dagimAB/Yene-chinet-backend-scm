import request from "supertest";
import app from "../src/app";
import { createTestDriver } from "./test-helpers";

jest.mock("../src/services/imgbb.service", () => ({
  uploadImage: jest.fn().mockResolvedValue({
    url: "https://i.ibb.co/test-image.jpg",
    display_url: "https://i.ibb.co/test-image.jpg",
  }),
}));

// Captured handle so tests can assert the image host is never reached on rejection.
const { uploadImage: imgbbUpload } = jest.requireMock("../src/services/imgbb.service") as {
  uploadImage: jest.Mock;
};

describe("Image upload proxy", () => {
  let token: string;

  const JPEG_BYTES = Buffer.from("ffd8ffe000104a4649460000", "hex");
  const PNG_BYTES = Buffer.from("89504e470d0a1a0a00000000", "hex");
  const WEBP_BYTES = Buffer.from("524946460000000057454250", "hex");
  const GIF_BYTES = Buffer.from("4749463839610100", "hex");
  const GIF87_BYTES = Buffer.from("4749463837610100", "hex");

  const attachImage = (
    bytes: Buffer,
    filename: string,
    contentType: string,
  ): request.Test =>
    request(app)
      .post("/api/v1/uploads/image")
      .set("Authorization", `Bearer ${token}`)
      .attach("image", bytes, { filename, contentType });

  beforeAll(async () => {
    const drv = await createTestDriver();
    token = drv.token;
  });

  beforeEach(() => {
    // The mock is module-scoped, so clear call history between tests to keep
    // "was the image host reached?" assertions meaningful.
    (imgbbUpload as jest.Mock).mockClear();
  });

  it("rejects requests without an Authorization header", async () => {
    const res = await request(app)
      .post("/api/v1/uploads/image")
      .attach("image", Buffer.from("fake-image-bytes"), "profile.jpg")
      .expect(401);
    expect(res.body).toHaveProperty("success", false);
  });

  it("rejects requests with a non-Bearer Authorization header", async () => {
    const res = await request(app)
      .post("/api/v1/uploads/image")
      .set("Authorization", "Basic dXNlcjpwYXNz")
      .attach("image", Buffer.from("fake-image-bytes"), "profile.jpg")
      .expect(401);
    expect(res.body.success).toBe(false);
  });

  it("rejects a non-image file type with 415", async () => {
    const res = await request(app)
      .post("/api/v1/uploads/image")
      .set("Authorization", `Bearer ${token}`)
      .attach("image", Buffer.from("plain text file"), "notes.txt")
      .expect(415);
    expect(res.body.success).toBe(false);
  });

  it("rejects an image whose bytes do not match the declared type with 415", async () => {
    const res = await request(app)
      .post("/api/v1/uploads/image")
      .set("Authorization", `Bearer ${token}`)
      .attach("image", Buffer.from("no real jpeg payload here"), "fake.jpg")
      .expect(415);
    expect(res.body.success).toBe(false);
  });

  it("accepts a valid JPEG image", async () => {
    const res = await attachImage(JPEG_BYTES, "photo.jpg", "image/jpeg").expect(200);
    expect(res.body.success).toBe(true);
  });

  it("accepts a valid PNG image", async () => {
    const res = await attachImage(PNG_BYTES, "photo.png", "image/png").expect(200);
    expect(res.body.success).toBe(true);
  });

  it("accepts a valid WebP image", async () => {
    const res = await attachImage(WEBP_BYTES, "photo.webp", "image/webp").expect(200);
    expect(res.body.success).toBe(true);
  });

  it("accepts a valid GIF image", async () => {
    const res = await attachImage(GIF_BYTES, "photo.gif", "image/gif").expect(200);
    expect(res.body.success).toBe(true);
  });

  it("accepts a valid GIF87a image", async () => {
    const res = await attachImage(GIF87_BYTES, "photo.gif", "image/gif").expect(200);
    expect(res.body.success).toBe(true);
  });

  // Regression: the signature check previously used `includes()` over the header,
  // so any signature planted at a non-zero offset passed validation and let
  // non-image payloads through as declared image types.
  it("rejects HTML/JS with a JPEG signature planted at a non-zero offset", async () => {
    const polyglot = Buffer.from("47494638ffd8ff3c68746d6c3c2f7363726970743e", "hex");
    const res = await attachImage(polyglot, "attack.jpg", "image/jpeg").expect(415);
    expect(res.body.success).toBe(false);
  });

  it("rejects an executable header with a PNG signature planted after it", async () => {
    const polyglot = Buffer.from("4d5a89504e470d0a1a0a", "hex");
    const res = await attachImage(polyglot, "attack.png", "image/png").expect(415);
    expect(res.body.success).toBe(false);
  });

  it("rejects a WebP whose WEBP chunk type is not at offset 8", async () => {
    const shifted = Buffer.from("52494646" + "11".repeat(5) + "57454250", "hex");
    const res = await attachImage(shifted, "attack.webp", "image/webp").expect(415);
    expect(res.body.success).toBe(false);
  });

  it("rejects an empty file declared as an image", async () => {
    const res = await attachImage(Buffer.alloc(0), "empty.png", "image/png");
    // A zero-byte part is discarded by the multipart parser, so this is caught
    // by the "no image provided" guard (400) rather than magic-byte validation
    // (415). Either way the upload must not succeed.
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(imgbbUpload).not.toHaveBeenCalled();
  });

  it("never forwards a planted-signature polyglot to the image host", async () => {
    const polyglot = Buffer.from("47494638ffd8ff3c68746d6c3c2f7363726970743e", "hex");
    const res = await attachImage(polyglot, "attack.jpg", "image/jpeg").expect(415);
    expect(res.body.success).toBe(false);
    expect(imgbbUpload).not.toHaveBeenCalled();
  });

  it("rejects a truncated signature that is shorter than the full signature", async () => {
    const res = await attachImage(PNG_BYTES.subarray(0, 4), "truncated.png", "image/png").expect(415);
    expect(res.body.success).toBe(false);
  });

  it("rejects PNG bytes declared as JPEG with 415", async () => {
    const res = await attachImage(PNG_BYTES, "spoof.jpg", "image/jpeg").expect(415);
    expect(res.body.success).toBe(false);
  });

  it("rejects a request with no image field with 400", async () => {
    const res = await request(app)
      .post("/api/v1/uploads/image")
      .set("Authorization", `Bearer ${token}`)
      .expect(400);
    expect(res.body.success).toBe(false);
  });
});