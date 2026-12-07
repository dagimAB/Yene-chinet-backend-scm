import { Router } from "express";
import { getPricingCatalog, getPricingQuote } from "../controllers/pricing.controller";
import { validate } from "../../../middlewares/validation";
import {
  pricingCatalogRateLimiter,
  pricingQuoteRateLimiter,
} from "../../../middlewares/rateLimiter";
import { pricingQuoteSchema } from "../../../validations/pricing.validation";

const router = Router();

// Pricing is intentionally public: the customer app quotes before sign-in,
// exactly like the legacy /shipments/estimate-price endpoint.
router.get("/catalog", pricingCatalogRateLimiter, getPricingCatalog);
router.post(
  "/quote",
  pricingQuoteRateLimiter,
  validate(pricingQuoteSchema),
  getPricingQuote,
);

export default router;
