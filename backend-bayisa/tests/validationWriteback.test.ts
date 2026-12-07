import express from "express";
import { z } from "zod";
import request from "supertest";
import { validate } from "../src/middlewares/validation";

/**
 * `setRequestPart` must survive Express 5's getter-only `req.query`.
 *
 * Before the fix, validation "succeeded" but the parsed output never reached the
 * handler: plain assignment threw and in-place mutation was discarded when the
 * getter re-parsed. These tests assert the handler observes validated data, and
 * would pass vacuously under the old implementation.
 */
describe("validate() write-back across Express 5 request parts", () => {
  const buildApp = (schema: any, seen: (req: express.Request) => unknown) => {
    const app = express();
    // Mirrors src/app.ts, which registers json/urlencoded body parsers.
    app.use(express.json());
    app.get("/x", validate(schema), (req, res) => {
      res.json({ seen: seen(req) });
    });
    return app;
  };

  const BODY_PARSED = express.json();

  it("hands the coerced number to the handler, not the raw string", async () => {
    const seen = jest.fn();
    const app = buildApp(
      { query: z.object({ limit: z.coerce.number().min(1).max(100) }) },
      (req) => {
        seen(req.query.limit);
        return { type: typeof req.query.limit };
      },
    );

    const res = await request(app).get("/x?limit=7").expect(200);

    expect(res.body.seen.type).toBe("number");
    expect(seen).toHaveBeenCalledWith(7);
  });

  it("applies schema defaults to query", async () => {
    const app = buildApp(
      { query: z.object({ page: z.coerce.number().default(1) }) },
      (req) => req.query.page,
    );

    const res = await request(app).get("/x").expect(200);
    expect(res.body.seen).toBe(1);
  });

  it("applies schema transformations to query", async () => {
    const app = buildApp(
      {
        query: z.object({
          status: z
            .string()
            .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
        }),
      },
      (req) => req.query.status,
    );

    const res = await request(app).get("/x?status=a, b ,c").expect(200);
    expect(res.body.seen).toEqual(["a", "b", "c"]);
  });

  it("still coerces body and params", async () => {
    const app = express();
    app.use(BODY_PARSED);
    app.post(
      "/x/:id",
      validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ n: z.coerce.number() }) }),
      (req, res) => res.json({ id: req.params.id, n: req.body.n }),
    );

    const res = await request(app)
      .post(`/x/8d2f5a1e-5b6c-4d3e-9f8a-7b6c5d4e3f20`)
      .send({ n: "42" })
      .expect(200);

    expect(res.body.n).toBe(42);
    expect(res.body.id).toBe("8d2f5a1e-5b6c-4d3e-9f8a-7b6c5d4e3f20");
  });

  it("still rejects invalid input before the handler runs", async () => {
    const seen = jest.fn();
    const app = buildApp({ query: z.object({ limit: z.coerce.number().max(10) }) }, (req) => {
      seen();
      return {};
    });

    await request(app).get("/x?limit=999").expect(400);
    expect(seen).not.toHaveBeenCalled();
  });

  it("does not break repeated reads of req.query", async () => {
    const app = buildApp({ query: z.object({ q: z.string() }) }, (req) => {
      const first = req.query.q;
      const second = req.query.q;
      return { first, second, same: first === second };
    });

    const res = await request(app).get("/x?q=hello").expect(200);
    expect(res.body.seen.same).toBe(true);
    expect(res.body.seen.second).toBe("hello");
  });
});