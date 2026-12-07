export class PricingEngineError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PricingEngineError";
    this.code = code;
    Object.setPrototypeOf(this, PricingEngineError.prototype);
  }
}
