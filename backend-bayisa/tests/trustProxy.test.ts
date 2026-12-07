import express from "express";
import request from "supertest";

// Mirrors src/app.ts: the deployment must declare how many proxies sit in front
// of it, because every IP-keyed rate limiter is keyed on req.ip.
const buildApp = (trustProxy: number | false) => {
  const app = express();
  app.set("trust proxy", trustProxy);
  app.get("/whoami", (req, res) => res.json({ ip: req.ip }));
  return app;
};

const call = (app: express.Express, xff?: string) => {
  const req = request(app).get("/whoami");
  if (xff !== undefined) req.set("X-Forwarded-For", xff);
  return req;
};

describe("IP-keyed rate limiting under forged headers", () => {
  const buildLimiterApp = (trustProxy: number | false) => {
    const app = express();
    app.set("trust proxy", trustProxy);

    // Count requests per key, matching the shipped fixedWindowLimiter, rather
    // than counting distinct keys.
    const counts = new Map<string, number>();
    const state = { limited: 0 };

    app.get(
      "/probe",
      (req, res, next) => {
        const key = String(req.ip);
        const seen = (counts.get(key) ?? 0) + 1;
        counts.set(key, seen);
        if (seen > 3) {
          state.limited++;
          return res.status(429).json({ message: "slow down" });
        }
        next();
      },
      (_req, res) => res.status(200).json({ ok: true }),
    );

    return { app, counts: () => ({ limited: state.limited, buckets: counts.size }) };
  };

  it("cannot be evaded by forging X-Forwarded-For when trust proxy is false", async () => {
    const { app, counts } = buildLimiterApp(false);

    let ok = 0;
    let throttled = 0;
    for (let i = 0; i < 10; i++) {
      const res = await request(app).get("/probe").set("X-Forwarded-For", `10.0.0.${i}`);
      res.status === 200 ? ok++ : throttled++;
    }

    // A new forged IP per request must NOT produce a new bucket, so the
    // limiter engages instead of handing out a fresh allowance each time.
    expect(counts().buckets).toBe(1);
    expect(ok).toBe(3);
    expect(throttled).toBe(7);
  });

  it("documents the risk of trusting a proxy that does not append its own IP", async () => {
    // If TRUST_PROXY is set to 1 but nothing appends to X-Forwarded-For, the
    // client-supplied value becomes req.ip and the limiter is trivially evaded.
    // This is why TRUST_PROXY defaults to false instead of being hard-coded to 1.
    const { app, counts } = buildLimiterApp(1);

    for (let i = 0; i < 10; i++) {
      await request(app).get("/probe").set("X-Forwarded-For", `10.0.0.${i}`);
    }

    // Every forged IP got its own bucket, so the limiter never engaged.
    expect(counts().buckets).toBe(10);
    expect(counts().limited).toBe(0);
  });
});

describe("trust proxy / req.ip (F4)", () => {
  it("ignores a spoofed X-Forwarded-For by default", async () => {
    const res = await call(buildApp(false), "1.2.3.4");
    expect(res.body.ip).not.toBe("1.2.3.4");
  });

  it("does not let a client rotate its IP to evade a limiter", async () => {
    const app = buildApp(false);

    const first = await call(app, "10.0.0.1");
    const second = await call(app, "10.0.0.2");

    // Same socket, different claimed client IP: req.ip must stay identical so an
    // IP-keyed rate limit bucket cannot be reset by forging the header.
    expect(first.body.ip).toBe(second.body.ip);
  });

  it("reads the proxy-appended client IP when exactly one proxy is declared", async () => {
    // One trusted hop => take the rightmost entry, which is the value the trusted
    // proxy appended. Entries further left were supplied by the client and are
    // therefore untrusted: an attacker prepending "1.2.3.4" must not win.
    const res = await call(buildApp(1), "1.2.3.4, 203.0.113.9");
    expect(res.body.ip).toBe("203.0.113.9");
  });

  it("reads only the trusted hop when two proxies are declared", async () => {
    const res = await call(buildApp(2), "1.1.1.1, 2.2.2.2, 3.3.3.3");
    expect(res.body.ip).toBe("2.2.2.2");
  });

  it("tolerates hop counts equal to the chain length", async () => {
    await expect(call(buildApp(3), "1.1.1.1, 2.2.2.2").expect(200)).resolves.toBeDefined();
  });
});