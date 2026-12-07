/**
 * Verifies the shipped app applies the TRUST_PROXY-derived value to Express,
 * rather than a hard-coded hop count. Guards the wiring that the Express-level
 * tests in trustProxy.test.ts cannot see, since they build their own apps.
 */
describe("app trust proxy wiring", () => {
  const loadFreshApp = () => {
    jest.resetModules();
    return require("../src/app").default;
  };

  const originalEnv = { ...process.env };
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env = { ...originalEnv };
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    jest.resetModules();
  });

  const withTrustProxy = (value: string | undefined) => {
    if (value === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = value;
    const app = loadFreshApp();
    return app.get("trust proxy");
  };

  it("defaults to false when TRUST_PROXY is unset", () => {
    expect(withTrustProxy(undefined)).toBe(false);
  });

  it("honours an explicit hop count", () => {
    expect(withTrustProxy("1")).toBe(1);
    expect(withTrustProxy("2")).toBe(2);
  });

  it("fails closed on values that would weaken IP rate limiting", () => {
    // Out-of-range, fractional and non-numeric values must not silently
    // enable a trusted-proxy mode.
    expect(withTrustProxy("99")).toBe(false);
    expect(withTrustProxy("-1")).toBe(false);
    expect(withTrustProxy("1.5")).toBe(false);
    expect(withTrustProxy("abc")).toBe(false);
    expect(withTrustProxy("true")).toBe(false);
  });
});